/*
Medição de leitura do módulo (Plano de Rastreabilidade, refeita na migration 032).

Um relógio só, de 1 s, que mede o tempo REAL desde a volta anterior e decide de quem ele é:
  - passo Conteúdo: leitura, dividida entre as seções que estão na tela;
  - Atividades e Quiz: tempo do próprio passo (antes entrava como leitura);
  - vídeo tocando: tempo do vídeo, não da leitura.
Só conta com a aba à vista e o aluno ativo nos últimos 3 minutos.

O "% lido" são as faixas de 1% do texto que ficaram na tela, com o aluno ativo, por um tempo
mínimo (medidorLeitura.ts). Antes era o ponto mais baixo da rolagem: apertar End marcava 100%
e liberava o quiz.

As seções são medidas pela posição na tela a cada volta. O IntersectionObserver de antes
era recriado a cada redesenho (a cada 1% de rolagem!) e zerava a contagem da seção.
*/
import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { envia } from "../services/envios";
import { track } from "../services/events";
import { FAIXAS, contaPalavras, marcaFaixas, repartePorSecao } from "../services/medidorLeitura";
import { OvaContent, textoDaSecao } from "../services/ovaContent";
import { SAINDO, guarda, guardado, idDaSessao, soma, temAudioTocando, temVideoTocando, total } from "../services/sessaoRastreio";

const CONCLUI_PERC = 90;
const ENVIA_A_CADA_MS = 15_000;
const OCIOSO_S = 180;
/** Volta mais longa que isto é a máquina que dormiu, não leitura. */
const VOLTA_MAX_S = 5;
/** Voltar à seção depois deste tempo fora dela é releitura; antes, é só rolagem. */
const FORA_MIN_MS = 5_000;

export type Passo = "conteudo" | "atividades" | "quiz";
const ALVO: Record<Passo, string> = { conteudo: "leitura", atividades: "atividades", quiz: "quiz" };

interface Secao {
  el: HTMLElement | null;
  desde: number | null;   // entrou na tela (performance.now)
  saiu: number | null;    // última vez que saiu
  ativos: number;         // nesta passagem
  rolagem: number;
  mudou: boolean;
}

interface Opcoes {
  ovaId: number;
  ligado: boolean;
  passo: Passo;
  conteudo: OvaContent | null;
  /** % já registrado no servidor quando o módulo abriu. */
  inicial: number;
  textoRef: RefObject<HTMLElement>;
  aoSalvar: () => void;
  /** Outra tela por cima do módulo (a sala do professor): ali ninguém está lendo o texto. */
  coberto?: boolean;
}

export function useLeitura({ ovaId, ligado, passo, conteudo, inicial, textoRef, aoSalvar, coberto = false }: Opcoes) {
  const [perc, setPerc] = useState(0);
  // Passo cujo tempo anterior já chegou ao servidor: o quiz só pergunta se está liberado
  // depois que a leitura foi salva (senão aparecia travado para quem acabou de ler).
  const [passoSalvo, setPassoSalvo] = useState<Passo>(passo);
  const secoes = useRef(new Map<string, Secao>());
  const refs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const palavras = useMemo(() => {
    const m = new Map<string, number>();
    conteudo?.sections.forEach((s) => m.set(s.id, contaPalavras(textoDaSecao(s))));
    return m;
  }, [conteudo]);

  const vivo = useRef({ passo, conteudo, palavras, aoSalvar, inicial, coberto });
  vivo.current = { passo, conteudo, palavras, aoSalvar, inicial, coberto };
  const salvaRef = useRef<(saindo?: boolean) => Promise<void>>(() => Promise.resolve());

  /** Ref estável por seção: a mesma função em todo redesenho. */
  const secaoRef = useCallback((id: string) => {
    const pronta = refs.current.get(id);
    if (pronta) return pronta;
    const nova = (el: HTMLElement | null) => {
      const s = secoes.current.get(id);
      if (s) s.el = el;
      else secoes.current.set(id, { el, desde: null, saiu: null, ativos: 0, rolagem: 0, mudou: false });
    };
    refs.current.set(id, nova);
    return nova;
  }, []);

  useEffect(() => {
    if (!ligado) return;
    const alvo = (p: Passo) => `${ALVO[p]}:${ovaId}`;
    const alvoSecao = (id: string) => `secao:${ovaId}:${id}`;
    // O que já apareceu na tela desde que a página abriu: reabrir o módulo sem rede continua daqui.
    const vistas = `faixas:${ovaId}`;
    const antesDaqui = guardado<{ faixas: boolean[]; tempos: number[] }>(vistas);
    const faixas = antesDaqui?.faixas ?? new Array<boolean>(FAIXAS).fill(false);
    const tempos = antesDaqui?.tempos ?? new Array<number>(FAIXAS).fill(0); // segundos de cada faixa na tela
    let antes = performance.now();
    let ultimaAcao = Date.now();
    let ocioso = false;
    let mudou = false;
    let emVoo: Promise<void> = Promise.resolve();
    let doServidor = vivo.current.inicial;
    setPerc(0);

    const ativo = () => {
      // Voltou depois de muito tempo (notebook fechado): entrega o que faltava da sessão antiga
      // antes que o tempo novo comece outra.
      if (!ocioso && (Date.now() - ultimaAcao) / 1000 > OCIOSO_S) void salva();
      if (ocioso) {
        ocioso = false;
        track("idle_end", "session", null, { ova_id: ovaId, idle_seconds: Math.round((Date.now() - ultimaAcao) / 1000) });
      }
      ultimaAcao = Date.now();
    };

    const palavrasDoModulo = () => [...vivo.current.palavras.values()].reduce((n, p) => n + p, 0);

    const mostra = () => {
      const daVisita = faixas.filter(Boolean).length;
      setPerc((p) => Math.max(p, daVisita, doServidor));
    };

    const saiDaSecao = (id: string, s: Secao) => {
      if (s.desde === null) return;
      if (s.ativos >= 1) {
        track("section_exit", "ova_section", ovaId, {
          section_id: id, section_index: indice(id), active_seconds: Math.round(s.ativos), max_scroll_perc: s.rolagem
        });
      }
      s.desde = null;
      s.saiu = performance.now();
      s.ativos = 0;
    };
    const indice = (id: string) => Math.max(0, vivo.current.conteudo?.sections.findIndex((s) => s.id === id) ?? 0);

    const leTela = (dt: number) => {
      const texto = textoRef.current;
      if (!texto || !vivo.current.conteudo) return;
      const tela = window.innerHeight;
      const caixa = texto.getBoundingClientRect();
      if (caixa.height <= 0) return;
      marcaFaixas(faixas, tempos, -caixa.top / caixa.height, (tela - caixa.top) / caixa.height, dt);
      mostra();

      const naTela = [...secoes.current].flatMap(([id, s]) => {
        const r = s.el?.getBoundingClientRect();
        return r && r.height > 0
          ? [{ id, altura: r.height, visivel: Math.max(0, Math.min(tela, r.bottom) - Math.max(0, r.top)), topo: r.top }]
          : [];
      });
      const partes = new Map(repartePorSecao(naTela, tela).map((p) => [p.id, p.parte]));
      const agora = performance.now();
      secoes.current.forEach((s, id) => {
        const parte = partes.get(id);
        if (parte === undefined) return saiDaSecao(id, s);
        const r = naTela.find((n) => n.id === id)!;
        s.rolagem = Math.max(s.rolagem, Math.min(100, Math.max(0, Math.round((100 * (tela - r.topo)) / r.altura))));
        if (s.desde === null) {
          // Primeira volta em que aparece: só marca. Atravessar a tela rolando não é visita.
          s.desde = agora;
          return;
        }
        if (s.ativos === 0 && (s.saiu === null || agora - s.saiu >= FORA_MIN_MS)) {
          soma(alvoSecao(id), { visitas: 1 });
          track("section_enter", "ova_section", ovaId, { section_id: id, section_index: indice(id) });
        }
        s.ativos += dt * parte;
        soma(alvoSecao(id), { ativos: dt * parte });
        s.mudou = true;
      });
    };

    const volta = () => {
      const agora = performance.now();
      const dt = Math.min(VOLTA_MAX_S, (agora - antes) / 1000);
      antes = agora;
      if (document.visibilityState === "hidden") return;
      const video = temVideoTocando();
      if (video) ativo(); // assistir sem mexer no mouse não é ausência
      if ((Date.now() - ultimaAcao) / 1000 > OCIOSO_S) {
        if (!ocioso) {
          ocioso = true;
          track("idle_start", "session", null, { ova_id: ovaId });
        }
        return;
      }
      const { passo: p, conteudo: c } = vivo.current;
      if (p !== "conteudo" || vivo.current.coberto) secoes.current.forEach((s, id) => saiDaSecao(id, s));
      if (vivo.current.coberto) return;
      if (video || (p === "conteudo" && !c)) return; // texto ainda carregando (ou falhou): nada a ler
      soma(alvo(p), { ativos: dt, fundo: p === "conteudo" && temAudioTocando() ? dt : 0 });
      mudou = true;
      if (p !== "conteudo") return;
      leTela(dt);
      guarda(vistas, { faixas, tempos });
    };

    const salva = (saindo = false): Promise<void> => {
      if (!mudou) return emVoo;
      mudou = false;
      const sessao = idDaSessao();
      const pedido = envia(
        `${sessao}|ova:${ovaId}`,
        "/progress/ova",
        {
          ova_id: ovaId,
          session_id: sessao,
          read_total: total(alvo("conteudo")).ativos,
          read_with_audio_total: total(alvo("conteudo")).fundo || undefined,
          activities_total: total(alvo("atividades")).ativos,
          quiz_total: total(alvo("quiz")).ativos,
          words: palavrasDoModulo() || undefined,
          scroll_bitmap: faixas.map((f) => (f ? "1" : "0")).join("")
        },
        saindo
      );
      const lista = [...secoes.current].filter(([, s]) => s.mudou).map(([id, s]) => {
        s.mudou = false;
        const t = total(alvoSecao(id));
        return {
          section_id: id, section_index: indice(id), seconds_total: t.ativos, visits_total: t.visitas,
          max_scroll_perc: s.rolagem, words: vivo.current.palavras.get(id) ?? 0
        };
      });
      // Por seção, cada uma no seu alvo da caixa de saída não compensa: vai a lista toda, e a
      // chave leva as seções para uma lista nova não apagar outra ainda não entregue.
      if (lista.length) {
        envia(`${sessao}|secoes:${ovaId}:${lista.map((l) => l.section_id).join(",")}`, "/progress/ova-section",
          { ova_id: ovaId, session_id: sessao, sections: lista }, saindo).catch(() => undefined);
      }
      emVoo = pedido.then(
        (resposta) => {
          const p = (resposta as { perc_scrolled?: number } | null)?.perc_scrolled;
          if (typeof p === "number" && p > doServidor) {
            doServidor = p;
            mostra();
          }
        },
        () => {
          mudou = true;
        }
      );
      return emVoo;
    };
    salvaRef.current = salva;

    const relogio = window.setInterval(volta, 1000);
    const envio = window.setInterval(() => void salva(), ENVIA_A_CADA_MS);
    const aoTrocarDeAba = () => {
      if (document.visibilityState === "visible") {
        antes = performance.now(); // o tempo escondido não é de ninguém
        // Voltar a esta aba não é reler: a seção segue a mesma visita.
        secoes.current.forEach((s) => {
          if (s.saiu !== null) s.saiu = antes;
        });
        ativo();
      } else {
        secoes.current.forEach((s, id) => saiDaSecao(id, s));
        void salva(true);
      }
    };
    const aoSair = () => {
      volta();
      void salva(true);
    };
    const acoes = ["scroll", "mousemove", "keydown", "pointerdown", "touchmove", "wheel"] as const;
    acoes.forEach((a) => window.addEventListener(a, ativo, { passive: true }));
    // O clique que troca de passo tira o texto da tela: mede antes de ele chegar ao botão.
    window.addEventListener("click", volta, true);
    document.addEventListener("visibilitychange", aoTrocarDeAba);
    window.addEventListener("pagehide", aoSair);
    window.addEventListener(SAINDO, aoSair);

    return () => {
      volta();
      window.clearInterval(relogio);
      window.clearInterval(envio);
      acoes.forEach((a) => window.removeEventListener(a, ativo));
      window.removeEventListener("click", volta, true);
      document.removeEventListener("visibilitychange", aoTrocarDeAba);
      window.removeEventListener("pagehide", aoSair);
      window.removeEventListener(SAINDO, aoSair);
      secoes.current.forEach((s, id) => saiDaSecao(id, s));
      void salva(true).then(() => vivo.current.aoSalvar());
      secoes.current.forEach((s) => Object.assign(s, { saiu: null, rolagem: 0, mudou: false }));
    };
  }, [ligado, ovaId, textoRef]);

  // Troca de passo: o que foi lido vai ANTES de o próximo passo perguntar ao servidor.
  useEffect(() => {
    let atual = true;
    const limite = new Promise<void>((ok) => window.setTimeout(ok, 4000)); // rede ruim não trava a tela
    void Promise.race([salvaRef.current(), limite]).then(() => atual && setPassoSalvo(passo));
    return () => {
      atual = false;
    };
  }, [passo]);

  return { perc, concluida: perc >= CONCLUI_PERC, secaoRef, passoSalvo };
}

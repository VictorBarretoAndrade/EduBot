/*
O guia em si: aponta para o alvo do passo, explica e anda junto com a pessoa.

A página continua viva por baixo (o balão não é modal): nos passos de fazer, o clique é no
botão de verdade. A cada batida o guia olha onde a pessoa está:
  aponta    o alvo está à vista;
  procura   a tela ainda está carregando, ou o guia está indo até ela;
  solto     o alvo não apareceu: explica assim mesmo, sem apontar;
  fora      a pessoa foi para outro lugar: o guia encolhe, espera e oferece a volta.
Com uma janela do app aberta (a conversa do tutor no celular), ele some até ela fechar.
*/
import { MousePointerClick, X } from "lucide-react";
import { CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMedia } from "../../hooks/useMedia";
import { useT } from "../../i18n";
import { Guardado, desmarcaAberto, marcaAberto } from "./estado";
import { ondeFica, quantoRolar } from "./posicao";
import { BOTAO_MENU, LUGARES, MENU, PassoNaLista, ROTEIROS, Tela, Txt, Visao, passosDe, telaDe } from "./roteiro";
import "./tutorial.css";

const BATIDA = 120;
const FOLGA = 6;

const visivel = (el: Element) => el.getClientRects().length > 0;
const acha = (seletores: string[]): HTMLElement | null => {
  for (const s of seletores) {
    const el = [...document.querySelectorAll<HTMLElement>(s)].find(visivel);
    if (el) return el;
  }
  return null;
};
/** Janela do app na frente. O menu do celular não conta: ele é parte do caminho. */
const janelaAberta = () => [...document.querySelectorAll('[aria-modal="true"]:not(#mobile-nav)')].some(visivel);
const popoverDoTopo = () => document.querySelector('[data-guia="topo"] [aria-expanded="true"]:not([data-guia="menu"])') !== null;
const carregando = () => [...document.querySelectorAll("#conteudo .ripple")].some(visivel);
const preso = (el: HTMLElement) => {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) if (getComputedStyle(e).position === "fixed") return true;
  return false;
};
const cumprido = (p: PassoNaLista, tela: Tela | null) =>
  p.feito !== undefined && ("tela" in p.feito ? tela === p.feito.tela : acha([p.feito.seletor]) !== null);

type Fase = "aponta" | "procura" | "solto" | "fora";

interface GuiaProps {
  visao: Visao;
  conta: number;
  guardado: Guardado;
  muda: (novo: Partial<Guardado>) => void;
  onSair: () => void;
  /** `trocou`: terminou indo para a outra visão, onde outro convite já aparece. */
  onFim: (trocou?: boolean) => void;
}

export const Guia = ({ visao, conta, guardado, muda, onSair, onFim }: GuiaProps) => {
  const t = useT();
  const movel = useMedia("(max-width: 639px)");
  const toque = useMedia("(pointer: coarse)");
  const partes = ROTEIROS[visao];
  const passos = useMemo(() => passosDe(partes), [partes]);
  const i = Math.max(0, passos.findIndex((p) => p.id === guardado.passo));
  const passo = passos[i];
  const parte = partes.findIndex((p) => p.id === passo.parte);

  const vistos = useRef(new Set<string>());
  /** Desde quando a tela está pronta: um passo opcional só é pulado com ela carregada. */
  const pronta = useRef({ hash: "", desde: 0 });
  // A fase vale só para o passo em que foi medida: passo novo começa procurando. `menuFechado`:
  // no celular, o alvo pode ser o botão que abre o menu, e não o item dentro dele.
  const [medida, setMedida] = useState<{ passo: string; fase: Fase; menuFechado: boolean; ausentes: string } | null>(null);
  const fase = medida?.passo === passo.id ? medida.fase : "procura";
  const menuFechado = medida?.passo === passo.id && medida.menuFechado;
  const poeFase = useCallback((nova: Fase, fechado = false) => {
    // Passos opcionais que esta tela não tem agora ficam fora da contagem ("2 de 5").
    const carregou = performance.now() - pronta.current.desde > 2500;
    const ausentes = passos
      .filter((p) => p.parte === passo.parte && p.id !== passo.id && p.opcional && !vistos.current.has(p.id) && (p.raro || carregou))
      .filter((p) => !acha(p.alvo) && !(p.abre && acha([p.abre])))
      .map((p) => p.id).join();
    setMedida((a) => (a?.passo === passo.id && a.fase === nova && a.menuFechado === fechado && a.ausentes === ausentes
      ? a : { passo: passo.id, fase: nova, menuFechado: fechado, ausentes }));
  }, [passos, passo.id, passo.parte]);
  const alvo = useRef<HTMLElement | null>(null);
  const balao = useRef<HTMLDivElement>(null);
  const anel = useRef<HTMLDivElement>(null);
  const lugares = useRef(guardado.lugares);
  const sentido = useRef<1 | -1>(1);
  /** Memória do passo atual; zera a cada passo e a cada "Voltar ao passo". */
  const zero = () => ({ desde: performance.now(), voltando: true, tentouLugar: false, conduziu: 0, abriu: false, achou: false, sumiu: 0, rolou: 0, mexeu: false, focou: false });
  const m = useRef(zero());

  const anda = useCallback((para: number, dir: 1 | -1) => {
    sentido.current = dir;
    const tela = telaDe(window.location.hash);
    let j = para;
    // Para a frente, pula o que já está feito; para trás, pula os passos de fazer (o guia refaz sozinho).
    while (passos[j]?.feito && (dir === -1 ? j > 0 : cumprido(passos[j], tela))) j += dir;
    const vistas = new Set(guardado.partes);
    if (dir === 1) for (const p of passos.slice(i, j)) if (p.k === p.total) vistas.add(p.parte);
    if (j >= passos.length) return onFim();
    muda({ passo: passos[Math.max(0, j)].id, partes: [...vistas], lugares: lugares.current });
  }, [passos, i, guardado.partes, muda, onFim]);

  // Novo passo: começa a procurar do zero.
  useLayoutEffect(() => {
    m.current = zero();
    alvo.current = null;
  }, [passo.id]);

  /** Leva a pessoa até a tela do passo: pelo endereço ou clicando no caminho. */
  const conduz = useCallback((tela: Tela, atual: Tela | null) => {
    const lugar = LUGARES[tela];
    const conhecido = lugares.current[tela];
    if ("hash" in lugar) window.location.hash = lugar.hash;
    else if (conhecido && !m.current.tentouLugar) {
      m.current.tentouLugar = true;
      window.location.hash = conhecido;
    } else if (atual === lugar.de) acha([lugar.link])?.click();
    else conduz(lugar.de, atual);
  }, []);

  const rola = useCallback((el: HTMLElement, suave: boolean) => {
    const b = balao.current;
    if (!b || preso(el)) return;
    // Aba cortada na lateral (celular estreito): a fileira de abas rola até ela.
    if (el.getBoundingClientRect().right > document.documentElement.clientWidth) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const janela = { w: document.documentElement.clientWidth, h: window.innerHeight };
    const dy = quantoRolar({ x: r.x, y: r.y, w: r.width, h: r.height }, { w: b.offsetWidth, h: b.offsetHeight }, janela, movel, window.scrollY);
    if (!dy) return;
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollBy({ top: dy, behavior: suave && !calmo ? "smooth" : "auto" });
  }, [movel]);

  const batida = useRef(() => {});
  batida.current = () => {
    const e = m.current;
    const agora = performance.now();
    const atual = telaDe(window.location.hash);
    if (atual && !("hash" in LUGARES[atual])) lugares.current = { ...lugares.current, [atual]: window.location.hash };
    if (pronta.current.hash !== window.location.hash || carregando()) pronta.current = { hash: window.location.hash, desde: agora };
    if (cumprido(passo, atual)) return anda(i + 1, 1);
    anel.current?.classList.toggle("sem-veu", popoverDoTopo());
    if (janelaAberta()) {
      e.desde = agora;
      e.sumiu = 0;
      return poeFase("procura");
    }

    if (passo.tela && atual !== passo.tela) {
      alvo.current = null;
      if (e.voltando && agora - e.desde < 12000) {
        if (agora - e.conduziu > 900) {
          e.conduziu = agora;
          conduz(passo.tela, atual);
        }
        return poeFase("procura");
      }
      e.voltando = false;
      return poeFase("fora");
    }
    if (e.voltando) {
      e.voltando = false;
      e.desde = agora;
    }

    const el = passo.precisa && !acha([passo.precisa]) ? null : acha(passo.alvo);
    if (el) {
      if (el !== alvo.current) {
        alvo.current = el;
        e.rolou = 0;
      }
      e.achou = true;
      vistos.current.add(passo.id);
      e.sumiu = 0;
      // Rola ao achar e confere duas vezes: a tela ainda pode crescer (imagens, listas).
      if (!e.mexeu && e.rolou < 3 && (e.rolou === 0 || agora - e.desde > e.rolou * 700)) {
        rola(el, e.rolou === 0);
        if (e.rolou === 0) e.desde = agora;
        e.rolou += 1;
      }
      return poeFase("aponta", passo.menu !== undefined && el.matches(BOTAO_MENU));
    }

    alvo.current = null;
    if (carregando()) {
      e.desde = agora;
      return poeFase("procura");
    }
    const abre = passo.abre && !e.abriu && !e.achou ? acha([passo.abre]) : null;
    if (abre) {
      e.abriu = true;
      e.desde = agora;
      return abre.click();
    }
    if (e.achou) {
      e.sumiu ||= agora;
      if (agora - e.sumiu < 800) return;
      // Sumiu porque a pessoa resolveu (o último alerta tratado): segue. Senão, ela foi ver outra coisa.
      if (passo.opcional && !(passo.abre && acha([passo.abre]))) return anda(i + 1, 1);
      return poeFase("fora");
    }
    if (passo.opcional && (passo.raro || agora - pronta.current.desde > 2500) && agora - e.desde > 200) return anda(i + sentido.current, sentido.current);
    if (passo.opcional || agora - e.desde < 6000) return poeFase("procura");
    poeFase("solto");
  };
  useEffect(() => {
    const id = window.setInterval(() => batida.current(), BATIDA);
    // Quem rola a página por conta própria não é puxado de volta.
    const mexeu = () => { m.current.mexeu = true; };
    // Girou o celular ou mudou a largura: o alvo foi parar em outro lugar, rola de novo.
    let largura = window.innerWidth;
    const girou = () => {
      if (window.innerWidth === largura) return;
      largura = window.innerWidth;
      m.current.mexeu = false;
      m.current.rolou = 0;
    };
    window.addEventListener("resize", girou);
    window.addEventListener("wheel", mexeu, { passive: true });
    window.addEventListener("touchmove", mexeu, { passive: true });
    return () => {
      window.clearInterval(id);
      window.removeEventListener("resize", girou);
      window.removeEventListener("wheel", mexeu);
      window.removeEventListener("touchmove", mexeu);
    };
  }, []);

  // F5 continua daqui; o CSS dá folga no pé da página para o balão do celular.
  useEffect(() => {
    marcaAberto(conta);
    document.documentElement.dataset.guia = "";
    return () => {
      desmarcaAberto(conta);
      delete document.documentElement.dataset.guia;
    };
  }, [conta]);

  // O último passo aponta para "Ver como…": clicar nele também encerra.
  useEffect(() => {
    if (!passo.fim) return;
    const clique = (ev: MouseEvent) => {
      if (alvo.current?.contains(ev.target as Node)) onFim(true);
    };
    document.addEventListener("click", clique, true);
    return () => document.removeEventListener("click", clique, true);
  }, [passo.fim, onFim]);

  // Contorno e balão acompanham o alvo quadro a quadro (rolagem, animação, janela).
  useLayoutEffect(() => {
    let quadro = 0;
    let antes = "";
    const desenha = () => {
      quadro = requestAnimationFrame(desenha);
      const b = balao.current, a = anel.current;
      if (!b || !a) return;
      const el = fase === "aponta" ? alvo.current : null;
      const r = el?.isConnected ? el.getBoundingClientRect() : null;
      const janela = { w: document.documentElement.clientWidth, h: window.innerHeight };
      const tam = { w: b.offsetWidth, h: b.offsetHeight };
      const agora = [r?.x, r?.y, r?.width, r?.height, janela.w, janela.h, tam.w, tam.h].join();
      if (agora === antes) return;
      antes = agora;
      const lugar = ondeFica(r && { x: r.x, y: r.y, w: r.width, h: r.height }, tam, janela, movel, passo.lado);
      b.style.transform = `translate(${Math.round(lugar.x)}px, ${Math.round(lugar.y)}px)`;
      b.style.setProperty("--seta", `${Math.round(lugar.seta)}px`);
      b.dataset.lado = lugar.lado;
      a.hidden = !r;
      if (r) {
        a.style.transform = `translate(${r.x - FOLGA}px, ${r.y - FOLGA}px)`;
        a.style.width = `${r.width + FOLGA * 2}px`;
        a.style.height = `${r.height + FOLGA * 2}px`;
      }
    };
    desenha();
    return () => cancelAnimationFrame(quadro);
  }, [fase, movel, passo.id, passo.lado]);

  // O foco vai para o balão a cada passo (é assim que o leitor de tela lê o passo novo).
  // Fica onde está se a pessoa digita ou está dentro do menu do celular.
  useEffect(() => {
    if (fase === "procura") return;
    const onde = document.activeElement;
    // Quem saiu do caminho está usando a página: o foco fica com ela, e volta com o guia.
    if (fase === "fora") {
      m.current.focou = false;
      if (onde && onde !== document.body) return;
    } else if (m.current.focou) return;
    else m.current.focou = true;
    if (onde?.matches("input, textarea, select") || onde?.closest("#mobile-nav")) return;
    balao.current?.focus({ preventScroll: true });
  }, [fase, passo.id]);

  const texto = (x: Txt) =>
    t(x[0], x[1])
      .replace("{Clique}", toque ? t("Toque", "Tap") : t("Clique", "Click"))
      .replace("{clique}", toque ? t("toque", "tap") : t("clique", "click"));

  const instrucaoDoMenu = () => {
    const rotulo = MENU[passo.menu!]!;
    const nome = t(rotulo[0], rotulo[1]);
    if (menuFechado) return t(`Abra o menu destacado e escolha “${nome}”.`, `Open the highlighted menu and choose “${nome}”.`);
    return texto([`{Clique} em “${nome}”, no menu.`, `{Clique} “${nome}” in the menu.`]);
  };

  const fazPorMim = () => {
    const destino = passo.feito && "tela" in passo.feito ? LUGARES[passo.feito.tela] : null;
    if (alvo.current && !alvo.current.matches(BOTAO_MENU)) alvo.current.click();
    else if (destino && "hash" in destino) window.location.hash = destino.hash;
  };
  const voltaAoPasso = () => {
    m.current = zero();
    poeFase("procura");
  };

  const fora = fase === "fora";
  const fazer = passo.feito !== undefined;
  const ausentes = medida?.passo === passo.id ? medida.ausentes.split(",") : [];
  const daParte = passos.filter((p) => p.parte === passo.parte && !ausentes.includes(p.id));
  const k = daParte.findIndex((p) => p.id === passo.id) + 1;
  const temAntes = passos.slice(0, i).some((p) => !p.feito);

  return createPortal(
    <>
      <div ref={anel} hidden className={`guia-anel${fazer ? " fazer" : ""}`} aria-hidden="true" />
      <div
        ref={balao}
        role="dialog"
        aria-modal="false"
        aria-labelledby="guia-titulo"
        aria-describedby={fora ? undefined : "guia-texto"}
        tabIndex={-1}
        className={`guia-balao${fora ? " fora" : ""}`}
        data-fase={fase}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onSair();
        }}
      >
        <div key={`${passo.id}${fora}`} className="guia-dentro">
          <div className="flex items-start justify-between gap-3">
            {fora
              ? <h2 id="guia-titulo" className="min-w-0 font-semibold">{t("Explore à vontade. O tutorial espera.", "Look around. The tutorial will wait.")}</h2>
              : (
                <p className="k min-w-0 pt-0.5">
                  {t(`Parte ${parte + 1} de ${partes.length}: `, `Part ${parte + 1} of ${partes.length}: `)}
                  {t(partes[parte].nome[0], partes[parte].nome[1])}
                </p>
              )}
            <button type="button" onClick={onSair} className="btn-icone -mr-2.5 -mt-2.5 shrink-0" aria-label={t("Sair do tutorial", "Exit tutorial")} title={t("Sair do tutorial", "Exit tutorial")}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {fora ? (
            <div className="guia-pe !mt-2.5">
              {!passo.fim && <button type="button" onClick={() => anda(i + 1, 1)} className="btn btn-gh btn-sm">{t("Pular passo", "Skip step")}</button>}
              <button type="button" onClick={voltaAoPasso} className="btn btn-pri btn-sm">{t("Voltar ao tutorial", "Back to tutorial")}</button>
            </div>
          ) : (
            <>
              <h2 id="guia-titulo" className="guia-titulo">{texto(passo.titulo)}</h2>
              <div id="guia-texto" className="mt-1.5">
                {(!fazer || passo.menu) && <p>{texto(passo.texto)}</p>}
                {fazer && (
                  <p className={`guia-faca${passo.menu ? " mt-2" : ""}`}>
                    <MousePointerClick size={20} aria-hidden="true" />
                    <span>{passo.menu ? instrucaoDoMenu() : texto(passo.texto)}</span>
                  </p>
                )}
              </div>
              <div className="guia-pe">
                <span className="mr-auto text-sm text-muted">
                  <span className="sr-only">{t("Passo ", "Step ")}</span>
                  {t(`${k} de ${daParte.length}`, `${k} of ${daParte.length}`)}
                </span>
                {temAntes && <button type="button" onClick={() => anda(i - 1, -1)} className="btn btn-gh btn-sm">{t("Voltar", "Back")}</button>}
                {fazer && fase !== "solto"
                  ? <button type="button" onClick={fazPorMim} className="btn btn-gh btn-sm">{t("Fazer por mim", "Do it for me")}</button>
                  : (
                    <button type="button" onClick={() => (passo.fim ? onFim() : anda(i + 1, 1))} className="btn btn-pri btn-sm">
                      {passo.fim ? t("Concluir", "Finish") : t("Próximo", "Next")}
                    </button>
                  )}
              </div>
            </>
          )}
          {!fora && <div className="guia-partes" style={{ "--n": partes.length } as CSSProperties} aria-hidden="true">
            {partes.map((p, k) => (
              <i key={p.id} style={{ "--p": k < parte ? 1 : k > parte ? 0 : passo.k / passo.total } as CSSProperties} />
            ))}
          </div>}
        </div>
      </div>
    </>,
    document.body
  );
};

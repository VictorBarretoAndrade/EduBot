/*
Acompanha um player (YouTube, <video> ou <audio>) enquanto ele está na tela: tira amostras
para o medidor, avisa os eventos (play, pausa, pulo, velocidade, fim) e envia o progresso.
Os players só dizem onde estão e se tocam; toda a regra de contagem fica aqui e no medidor.
*/
import type { OvaResource } from "./api";
import { envia } from "./envios";
import { track } from "./events";
import { BALDES, MedidorMidia, type Trecho, baldesDos } from "./medidorMidia";
import { SAINDO, guarda, guardado, idDaSessao, marcaMidia, soma, total } from "./sessaoRastreio";

/** De quanto em quanto o player é consultado. Meio segundo separa pulo de reprodução a 2x. */
const AMOSTRA_MS = 500;
const ENVIA_A_CADA_S = 10;
export const CONCLUI_PERC = 90;

export interface Fonte {
  posicao(): number;
  duracao(): number;
  velocidade(): number;
  tocando(): boolean;
  /** Janela flutuante: o vídeo continua à vista com a aba escondida. */
  flutuando?(): boolean;
}

export interface EstadoMidia {
  perc: number;
  /** Tocou com a aba escondida nesta visita (segundos). */
  fundo: number;
  /** Já tocou algum trecho, mesmo que ainda não some 1%. */
  comecou: boolean;
}

interface Opcoes {
  recursoId: number;
  tipo: "video" | "audio";
  /** Qual mídia é esta: os trechos só valem para ela. */
  midia: string;
  trechosSalvos?: Trecho[] | null;
  baldesSalvos?: string | null;
  aoMudar(estado: EstadoMidia): void;
  /** Depois de um envio aceito. `concluiu`: passou de 90% agora. */
  aoSalvar(novo: Partial<OvaResource>, concluiu: boolean): void;
}

/** O que esta página já viu da mídia, entregue ao servidor ou não. */
export interface Visto {
  trechos: Trecho[];
  baldes: string;
  posicao: number;
  duracao: number;
}
const chaveDoVisto = (recursoId: number, midia: string) => `visto:${recursoId}|${midia}`;
export const vistoNestaPagina = (recursoId: number, midia: string) => guardado<Visto>(chaveDoVisto(recursoId, midia));

const somaBaldes = (a: string, b?: string | null) =>
  Array.from({ length: BALDES }, (_, i) => (a[i] === "1" || b?.[i] === "1" ? "1" : "0")).join("");

export function acompanhaMidia(fonte: Fonte, op: Opcoes) {
  const alvo = `recurso:${op.recursoId}`;
  const medidor = new MedidorMidia(op.trechosSalvos ?? []);
  const dono = {};
  let tocava = false;
  let jaTocou = false;
  let velocidade = 1;
  let visivel = document.visibilityState !== "hidden";
  let porEnviar = 0;
  let fundo = 0;
  let mexeu = false;
  let emVoo = 0; // envios comuns sem resposta: o navegador os cancela se a página morrer
  let envios = 0;
  let salvo = 0; // número do último envio que chegou à tela
  let contouConclusao = false;
  let parado = false;
  let baldes = somaBaldes("", op.baldesSalvos);

  const conta = (s: string) => s.split("1").length - 1;
  let perc = conta(baldes);
  const jaConcluida = perc >= CONCLUI_PERC;
  let avisouConclusao = jaConcluida;

  const evento = (verbo: string, extra: Record<string, unknown> = {}) =>
    track(verbo, "resource", op.recursoId, { position_s: Math.round(fonte.posicao() || 0), ...extra });

  const lembra = () =>
    guarda(chaveDoVisto(op.recursoId, op.midia), {
      trechos: medidor.trechos, baldes, posicao: fonte.posicao(), duracao: fonte.duracao()
    } satisfies Visto);

  const envio = (keepalive = false) => {
    if (!mexeu && !(keepalive && emVoo)) return;
    mexeu = false;
    porEnviar = 0;
    const t = total(alvo);
    const numero = ++envios;
    const completo = perc >= CONCLUI_PERC && !jaConcluida;
    const duracao = Math.round(fonte.duracao() * 10) / 10 || undefined;
    const trechos = medidor.trechos.map(([a, b]): Trecho => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]);
    const posicao = Math.floor(fonte.posicao() || 0); // para baixo: retomar não pula um pedaço
    const novo: Partial<OvaResource> = {
      segments: trechos, media_ref: op.midia, coverage_bitmap: baldes, coverage_perc: perc, last_position_seconds: posicao,
      ...(duracao ? { duration_seconds: Math.round(duracao) } : {}),
      ...(perc >= CONCLUI_PERC ? { completed: true } : {})
    };
    if (!keepalive) emVoo += 1;
    envia(
      `${idDaSessao()}|${alvo}|${op.midia}`,
      "/progress/resource",
      {
        resource_id: op.recursoId,
        session_id: idDaSessao(),
        watched_total: t.ativos,
        background_total: t.fundo,
        segments: trechos,
        media_ref: op.midia,
        duration_s: duracao,
        last_position_s: posicao,
        playback_rate: velocidade
      },
      keepalive
    ).then(
      () => {
        if (!keepalive) emVoo -= 1;
        if (numero < salvo) return; // resposta atrasada: a tela já tem um estado mais novo
        salvo = numero;
        const concluiu = completo && !contouConclusao;
        if (concluiu) contouConclusao = true;
        op.aoSalvar(novo, concluiu);
      },
      () => {
        if (!keepalive) emVoo -= 1;
        mexeu = true; // o próximo ciclo leva o total de novo; a caixa de saída guarda até lá
      }
    );
  };

  const amostra = () => {
    const toca = fonte.tocando();
    const v = fonte.velocidade() || 1;
    const naFrente = op.tipo === "audio" || visivel || !!fonte.flutuando?.();
    const g = medidor.amostra({ agora: performance.now(), posicao: fonte.posicao(), tocando: toca, naFrente, velocidade: v });
    if (g.ativos || g.fundo) {
      soma(alvo, g);
      porEnviar += g.ativos + g.fundo;
      fundo += g.fundo;
      mexeu = true;
      baldes = somaBaldes(baldesDos(medidor.trechos, fonte.duracao()), baldes);
      perc = conta(baldes);
      lembra();
      op.aoMudar({ perc, fundo, comecou: medidor.trechos.length > 0 });
    }
    // Antes do primeiro play, quem mexe na posição é a retomada ("de onde parou"), não o aluno.
    if (g.salto && jaTocou) {
      mexeu = true;
      lembra(); // pular com o vídeo pausado também muda de onde retomar
      evento("seeked", { from_s: Math.round(g.salto.de), to_s: Math.round(g.salto.para) });
    }
    if (v !== velocidade) {
      velocidade = v;
      evento("rate_changed", { rate: v });
    }
    marcaMidia(dono, op.tipo, toca && naFrente);
    if (toca) jaTocou = true;
    if (toca !== tocava) {
      tocava = toca;
      evento(toca ? "played" : "paused", { perc });
      if (!toca) envio();
    }
    if (!avisouConclusao && perc >= CONCLUI_PERC) {
      avisouConclusao = true;
      evento("completed", { perc });
      envio();
    }
    if (porEnviar >= ENVIA_A_CADA_S) envio();
  };

  const relogio = window.setInterval(amostra, AMOSTRA_MS);
  const aoTrocarDeAba = () => {
    amostra(); // fecha o intervalo com a visibilidade de antes da troca
    visivel = document.visibilityState !== "hidden";
    if (!visivel) envio(true);
  };
  const aoSair = () => {
    amostra();
    envio(true);
  };
  document.addEventListener("visibilitychange", aoTrocarDeAba);
  window.addEventListener("pagehide", aoSair);
  window.addEventListener(SAINDO, aoSair);

  return {
    /** Fora do ritmo: o player avisou que parou, voltou ou acabou. */
    agora: amostra,
    para() {
      if (parado) return;
      parado = true;
      amostra();
      if (tocava) evento("paused", { perc, saiu: true });
      marcaMidia(dono, op.tipo, false);
      window.clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoTrocarDeAba);
      window.removeEventListener("pagehide", aoSair);
      window.removeEventListener(SAINDO, aoSair);
      envio(true);
    }
  };
}

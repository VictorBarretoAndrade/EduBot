/*
Medidor de vídeo e áudio: diz que TRECHOS da mídia tocaram e por quanto tempo.

Não conta tiques de relógio. Cada amostra compara quanto a POSIÇÃO andou com quanto podia
ter andado no tempo real que passou; se combina, aquele trecho tocou. Daí:
  - timer atrasado (aba escondida, celular lento) não perde tempo;
  - buffering e anúncio não contam: a posição não anda;
  - pulo não conta: a posição anda mais do que o tempo permite, ou volta;
  - a 2x, 10 min de vídeo valem 5 min de tempo e 10 min de cobertura.
É a regra do plugin de vídeo do Moodle (mod_supervideo, progress_batcher.js), com os
trechos no formato do perfil de vídeo do xAPI (played-segments).

Módulo puro, sem DOM nem relógio próprio: testado em tests/medidorMidia.test.ts.
*/
export type Trecho = [number, number];

/** Buraco menor que isto entre dois trechos é arredondamento, não pulo (segundos). */
const EMENDA = 0.3;
/** Folga entre o relógio e a posição informada pelo player (segundos). */
const FOLGA = 0.6;
/** Até quanto de espera parada (buffering) vira tempo possível de avanço. */
const PARADA_MAX = 2;
export const BALDES = 100;

export function juntaTrechos(trechos: Trecho[]): Trecho[] {
  const unidos: Trecho[] = [];
  for (const [ini, fim] of [...trechos].sort((a, b) => a[0] - b[0])) {
    if (!(fim > ini) || ini < 0) continue;
    const ultimo = unidos[unidos.length - 1];
    if (ultimo && ini <= ultimo[1] + EMENDA) ultimo[1] = Math.max(ultimo[1], fim);
    else unidos.push([ini, fim]);
  }
  return unidos;
}

export const duracaoDos = (trechos: Trecho[]) => trechos.reduce((s, [ini, fim]) => s + fim - ini, 0);

/** Baldes de 1% com pelo menos metade assistida (mesma regra de services/media.py). */
export function baldesDos(trechos: Trecho[], duracao: number): string {
  const visto = new Array<number>(BALDES).fill(0);
  const balde = duracao / BALDES;
  if (!(balde > 0)) return "0".repeat(BALDES);
  for (const [ini, fimBruto] of trechos) {
    const fim = Math.min(fimBruto, duracao);
    for (let b = Math.floor(ini / balde); b < BALDES && b * balde < fim; b += 1) {
      visto[b] += Math.min(fim, (b + 1) * balde) - Math.max(ini, b * balde);
    }
  }
  return visto.map((v) => (v >= balde / 2 - 1e-6 ? "1" : "0")).join("");
}

export interface Amostra {
  /** Relógio monotônico, em ms (performance.now). */
  agora: number;
  posicao: number;
  tocando: boolean;
  /** O aluno podia estar vendo (aba visível)? Vale para o intervalo ANTES desta amostra. */
  naFrente: boolean;
  velocidade: number;
}

export interface Ganho {
  /** Segundos de relógio com a mídia tocando na frente do aluno / escondida. */
  ativos: number;
  fundo: number;
  salto: { de: number; para: number } | null;
}

export class MedidorMidia {
  trechos: Trecho[];
  private ant: Amostra | null = null;
  /** Última amostra em que a posição mudou: o player do YouTube repete valores. */
  private paradaDesde = 0;

  constructor(iniciais: Trecho[] = []) {
    this.trechos = juntaTrechos(iniciais.map(([a, b]) => [a, b]));
  }

  amostra(a: Amostra): Ganho {
    const nada: Ganho = { ativos: 0, fundo: 0, salto: null };
    if (!Number.isFinite(a.posicao) || a.posicao < 0) return nada;
    const ant = this.ant;
    this.ant = a;
    if (!ant) return nada;

    const andou = a.posicao - ant.posicao;
    const passou = Math.max(0, (a.agora - ant.agora) / 1000);
    if (!ant.tocando) {
      // Parado e a posição mudou: arrastou a barra com o vídeo pausado.
      this.paradaDesde = 0;
      return Math.abs(andou) > 1 ? { ...nada, salto: { de: ant.posicao, para: a.posicao } } : nada;
    }
    if (Math.abs(andou) < 0.01) {
      this.paradaDesde += passou;
      return nada;
    }
    const velocidade = Math.max(ant.velocidade, a.velocidade, 0.25);
    const possivel = (passou + Math.min(PARADA_MAX, this.paradaDesde)) * velocidade + FOLGA;
    this.paradaDesde = 0;
    if (andou < 0 || andou > possivel) {
      // Recuo de fração de segundo é ajuste do player, não pulo.
      return andou < 0 && andou > -FOLGA ? nada : { ...nada, salto: { de: ant.posicao, para: a.posicao } };
    }
    const segundos = andou / velocidade;
    if (!a.naFrente) return { ...nada, fundo: segundos };
    this.trechos = juntaTrechos([...this.trechos, [ant.posicao, a.posicao]]);
    return { ...nada, ativos: segundos };
  }

  /** O player avisou que pulou: o próximo intervalo começa da posição nova. */
  quebra() {
    this.ant = null;
    this.paradaDesde = 0;
  }
}

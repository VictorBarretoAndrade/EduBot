/*
Geometria da montanha: transforma uma Trilha (modelo.ts) em pontos na tela. Puro, sem DOM.

A trilha é uma linha quebrada com índice fracionário `u`: 0 é a base, e cada passo
(leitura, atividades, quiz) ocupa um intervalo [a, b]. O número de pontos de cada passo é
fixo, então `u` não muda com o tamanho da tela e serve para guardar onde o boneco estava.
*/
import { clamp, lerp, paletaDa, sorteio, type TipoEtapa, type Trilha } from "./modelo";

export type Ponto = [number, number];

/** Largura e altura de cada passo: leitura é encosta, quiz é paredão. */
const TRECHO: Record<TipoEtapa, readonly [number, number, number]> = {
  leitura: [1, 0.42, 7],
  atividades: [0.75, 0.5, 7],
  quiz: [0.17, 1, 5]
};
/* Platô da bandeira. No caminho ela fica na chegada, com lugar para o boneco depois dela; no
   topo fica no fim, com lugar antes. */
const PLATO = 0.8;
const BANDEIRA = 0.22;
const BANDEIRA_TOPO = 0.88;

export interface Caixa {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Onde a encosta de trás encontra o chão. */
  xr: number;
}

export interface Linha {
  pontos: Ponto[];
  /** [módulo][etapa] → intervalo de `u`. */
  trechos: Ponto[][];
  /** `u` de cada bandeira. */
  bandeiras: number[];
}

export const montaLinha = (trilha: Trilha, c: Caixa): Linha => {
  const r = sorteio(trilha.id * 977 + 13);
  const P: Ponto[] = [[0, 0]];
  const trechos: Ponto[][] = [];
  const bandeiras: number[] = [];
  let x = 0;
  let y = 0;
  trilha.modulos.forEach((m, i) => {
    trechos.push(
      m.etapas.map(({ tipo }) => {
        const [dx, dy, n] = TRECHO[tipo];
        const a = P.length - 1;
        for (let j = 1; j <= n; j++) {
          const f = j / n;
          const z = j < n ? r() - 0.5 : 0;
          P.push(tipo === "quiz" ? [x + dx * f + z * 0.09, y + dy * f] : [x + dx * f, y + dy * f + z * 0.11]);
        }
        x += dx;
        y += dy;
        return [a, P.length - 1] as Ponto;
      })
    );
    P.push([x + PLATO * (i === trilha.modulos.length - 1 ? BANDEIRA_TOPO : BANDEIRA), y + 0.01]);
    bandeiras.push(P.length - 1);
    P.push([x + PLATO, y]);
    x += PLATO;
  });
  return {
    pontos: P.map(([a, b]) => [lerp(c.x0, c.x1, a / x), lerp(c.y0, c.y1, b / y)]),
    trechos,
    bandeiras
  };
};

export const pontoEm = (P: Ponto[], u: number): Ponto => {
  const i = clamp(Math.floor(u), 0, P.length - 2);
  const f = clamp(u - i, 0, 1);
  return [lerp(P[i][0], P[i + 1][0], f), lerp(P[i][1], P[i + 1][1], f)];
};

/** Onde o boneco fica: no meio do passo aberto; no platô, depois da bandeira conquistada; no topo, antes dela. */
export const lugarDo = (trilha: Trilha, l: Linha): number => {
  const { mod, etapa, p } = trilha.posicao;
  if (etapa === null) return l.bandeiras[mod] + (mod === l.bandeiras.length - 1 ? -0.55 : 1);
  const [a, b] = l.trechos[mod][etapa];
  return lerp(a, b, p);
};

/**
 * O boneco não pisa no mastro: fica pelo menos `folga` px depois das bandeiras do caminho e
 * antes da do topo (sem sair do platô). O desvio cresce aos poucos, para não pular ao andar.
 */
export const pontoDoBoneco = (l: Linha, u: number, folga: number): Ponto => {
  const P = l.pontos;
  const topo = l.bandeiras[l.bandeiras.length - 1];
  let perto = l.bandeiras[0];
  for (const b of l.bandeiras) if (Math.abs(b - u) < Math.abs(perto - u)) perto = b;
  const passo = perto === topo ? -1 : 1;
  const alvo = P[perto][0] + folga * passo;
  const limite = perto === topo ? topo - 1 : P.length - 1;
  let v = perto;
  while ((limite - v) * passo > 0.05 && (alvo - pontoEm(P, v)[0]) * passo > 0) v += 0.05 * passo;
  // Já passou da bandeira (ou está no platô do topo): só a distância conta.
  if ((u - perto) * passo >= 0) return pontoEm(P, passo > 0 ? Math.max(u, v) : Math.min(u, v));
  return pontoEm(P, lerp(u, v, clamp(1 - Math.abs(perto - u), 0, 1)));
};

export const traco = (p: Ponto[]): string => p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

const recorte = (P: Ponto[], a: number, b: number): string => {
  if (b - a < 0.01) return "";
  const meio = P.slice(Math.floor(a) + 1, Math.ceil(b));
  return traco([pontoEm(P, a), ...meio, pontoEm(P, b)]);
};

/**
 * Linha laranja: só o que foi feito, até onde o boneco está. Um passo pulado lá atrás
 * continua pontilhado, para não dizer que a pessoa fez o que não fez.
 */
export const feitoAte = (trilha: Trilha, l: Linha, u: number): string => {
  let d = "";
  trilha.modulos.forEach((m, i) => {
    m.etapas.forEach((e, j) => {
      const [a, b] = l.trechos[i][j];
      d += recorte(l.pontos, a, Math.min(u, lerp(a, b, e.p)));
    });
    const ini = l.trechos[i][m.etapas.length - 1][1];
    const chegou = u > l.bandeiras[i] - 0.6;
    const fim = i === trilha.modulos.length - 1 ? l.bandeiras[i] : ini + 2;
    if (chegou && m.etapas[m.etapas.length - 1].p >= 1) d += recorte(l.pontos, ini, u > l.bandeiras[i] ? Math.min(u, fim) : l.bandeiras[i]);
  });
  return d;
};

export interface Paisagem {
  silhueta: string;
  sombra: string;
  /** Uma por módulo, do segundo ao último: cada uma começa na altura da bandeira anterior. */
  faixas: string[];
  serra1: string;
  serra2: string;
  chao: string;
  pinheiros: string[];
  escala: number;
}

const pinheiro = (x: number, y: number, h: number) =>
  `M${x} ${y - h}L${x + h * 0.2} ${y - h * 0.6}L${x + h * 0.12} ${y - h * 0.6}L${x + h * 0.27} ${y - h * 0.28}L${x + h * 0.15} ${y - h * 0.28}L${x + h * 0.32} ${y}H${x - h * 0.32}L${x - h * 0.15} ${y - h * 0.28}L${x - h * 0.27} ${y - h * 0.28}L${x - h * 0.12} ${y - h * 0.6}L${x - h * 0.2} ${y - h * 0.6}Z`;

/** `lugar` desloca as serras do fundo: quadros vizinhos mostram a mesma cordilheira. */
export const montaPaisagem = (trilha: Trilha, l: Linha, c: Caixa, W: number, H: number, lugar: number, grande: boolean): Paisagem => {
  const r = sorteio(trilha.id * 331 + 7);
  const e = clamp((c.y0 - c.y1) / 520, 0.35, 1.1);
  const topo = l.pontos[l.pontos.length - 1];
  // Encosta de trás: os pontos da paleta, com quinas de rocha entre eles.
  const desce: Ponto[] = [];
  let antes: readonly [number, number] = [0, 0];
  [...paletaDa(trilha.id).encosta, [1, 1] as const].forEach((q, k, todos) => {
    for (let j = 1; j <= 2; j++) {
      const quina = j === 2 ? 0.35 : 1;
      const fim = k === todos.length - 1 && j === 2 ? 0 : quina;
      desce.push([
        lerp(topo[0], c.xr, lerp(antes[0], q[0], j / 2)) + fim * (r() - 0.5) * 16 * e,
        lerp(topo[1], H + 10, lerp(antes[1], q[1], j / 2)) + fim * (r() - 0.5) * 16 * e
      ]);
    }
    antes = q;
  });
  const silhueta = `${traco([[-20, H + 20], [-20, c.y0 + 22 * e], [c.x0 * 0.5, c.y0 + 5 * e], ...l.pontos, ...desce, [c.xr + 20, H + 20]])}Z`;

  // Cada módulo ocupa a sua fatia da montanha, de uma bandeira à outra.
  const faixas = l.bandeiras.slice(0, -1).map((b, k) => {
    const y = l.pontos[b][1];
    const onda: Ponto[] = [];
    for (let x = -20; x <= W + 90; x += 14) {
      onda.push([x, y + Math.sin(x / (66 * e) + k * 2.1) * 6 * e + Math.sin(x / (21 * e) + k * 1.3) * 2.4 * e]);
    }
    return `${traco([[-20, -60], ...onda, [W + 90, -60]])}Z`;
  });

  const quina: Ponto[] = [topo];
  for (let j = 1; j <= 8; j++) quina.push([topo[0] + (j % 2 ? 24 : -8) * e + j * 6 * e, lerp(topo[1], H + 20, j / 8)]);

  const serra = (y: number, a: number, p: number, n: number) => {
    const q: Ponto[] = [];
    for (let x = -10; x <= W + 10; x += 9) {
      const g = x + lugar * (W + 24);
      q.push([x, y - a * Math.abs(Math.sin(g / p + n)) - a * 0.32 * Math.abs(Math.sin(g / (p * 0.37) + n * 2))]);
    }
    return `${traco([[-10, H], ...q, [W + 10, H]])}Z`;
  };
  const chao: Ponto[] = [];
  for (let x = -10; x <= W + 10; x += 14) {
    chao.push([x, H - (grande && W > 600 ? 40 : 20) * (0.75 + 0.35 * Math.sin((x + lugar * (W + 24)) / (grande ? 210 : 120) + 1))]);
  }
  return {
    silhueta,
    sombra: `${traco([...quina, [W + 90, H + 20], [c.xr + 20, H + 20], ...desce.slice().reverse()])}Z`,
    faixas,
    serra1: serra(H * 0.66, H * 0.2, W * 0.21, 0.7),
    serra2: serra(H * 0.78, H * 0.13, W * 0.14, 2),
    chao: `${traco([[-10, H + 10], ...chao, [W + 10, H + 10]])}Z`,
    pinheiros: (grande ? [0.03, 0.07, 0.11, 0.5, 0.9, 0.94, 0.98] : [0.07, 0.13, 0.9]).map((f, k) =>
      pinheiro(W * f, H - (grande && W > 600 ? 18 : 10), (grande && W > 600 ? 84 : 42) * (0.72 + (0.4 * ((k * 7) % 5)) / 4))
    ),
    escala: e
  };
};

/*
A superfície do rosto e a boca, em conta pura (sem React), para testar no Node.

A cabeça é uma esfera deformada (mais alta que larga, com mandíbula). Como a deformação tem inversa exata,
dá para "pousar" boca, bigode e cavanhaque na pele em qualquer ponto (x, y).
*/
export const CABECA = { x: 0.87, y: 1.08, z: 0.9 };

const afina = (v: number) => (v < 0 ? 1 + 0.08 * v * v : 1 - 0.03 * v * v);
const recua = (v: number) => (v < 0 ? 1 - 0.07 * v * v : 1);

/** Esfera unitária → pele. */
export const naPele = (u: number, v: number, w: number): [number, number, number] => [
  u * CABECA.x * afina(v), v * CABECA.y, w * CABECA.z * recua(v)
];

/** Profundidade da pele em (x, y), na frente do rosto. */
export function zDaPele(x: number, y: number): number {
  const v = Math.max(-1, Math.min(1, y / CABECA.y));
  const u = x / (CABECA.x * afina(v));
  return Math.sqrt(Math.max(0, 1 - u * u - v * v)) * CABECA.z * recua(v);
}

export interface FormaDaBoca {
  /** 0 fechada, 1 aberta. */
  abre: number;
  /** Meia largura relativa: 1 é o repouso. */
  larga: number;
}

/** Tabela de bocas pelos nomes de visema da Amazon Polly. */
export const BOCAS: Record<string, FormaDaBoca> = {
  sil: { abre: 0, larga: 1 }, p: { abre: 0, larga: 0.94 }, f: { abre: 0.12, larga: 0.98 },
  t: { abre: 0.22, larga: 1.02 }, T: { abre: 0.24, larga: 1 }, s: { abre: 0.14, larga: 1.12 },
  S: { abre: 0.24, larga: 0.72 }, k: { abre: 0.28, larga: 1 }, r: { abre: 0.28, larga: 0.92 },
  J: { abre: 0.2, larga: 1.06 }, a: { abre: 0.95, larga: 1.04 }, "@": { abre: 0.48, larga: 1 },
  e: { abre: 0.5, larga: 1.12 }, E: { abre: 0.68, larga: 1.1 }, i: { abre: 0.28, larga: 1.2 },
  o: { abre: 0.62, larga: 0.7 }, O: { abre: 0.8, larga: 0.78 }, u: { abre: 0.34, larga: 0.56 }
};
export const bocaDe = (visema: string): FormaDaBoca => BOCAS[visema] ?? BOCAS["@"];

export const CENTRO_DA_BOCA = -0.44;
const MEIA_LARGURA = 0.25;

/** Linhas de cima e de baixo da abertura em `u` (-1 a 1, de um canto ao outro). */
export function linhasDaBoca(u: number, { abre, larga }: FormaDaBoca, sorriso: number) {
  const curva = 1 - u * u;
  const canto = CENTRO_DA_BOCA + sorriso * 0.085 * u * u - sorriso * 0.02;
  return {
    x: u * MEIA_LARGURA * larga,
    cima: canto + abre * 0.06 * curva,
    baixo: canto - abre * 0.27 * Math.pow(curva, 0.75)
  };
}

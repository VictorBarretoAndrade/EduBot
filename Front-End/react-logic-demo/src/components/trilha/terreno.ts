/* Terreno em corte (Rota e trilha do módulo): serra ao fundo e uma sombra na base. A cor é a
   do módulo (corDoModulo), a mesma da montanha. Puro, sem DOM. */
import { traco, type Ponto } from "./paisagem";

/** Sombra da base, para o chão não ficar chapado. Usar com um clipPath do chão. */
export const sombraDaBase = (W: number, H: number, y: number): string => {
  const onda: Ponto[] = [];
  for (let x = -20; x <= W + 20; x += 14) onda.push([x, y + Math.sin(x / 61) * 5 + Math.sin(x / 19) * 2]);
  return `${traco([[-20, H + 10], ...onda, [W + 20, H + 10]])}Z`;
};

const crista = (W: number, H: number, y: number, a: number, p: number, n: number) => {
  const q: Ponto[] = [];
  for (let x = -10; x <= W + 10; x += 9) q.push([x, y - a * Math.abs(Math.sin(x / p + n)) - a * 0.32 * Math.abs(Math.sin(x / (p * 0.37) + n * 2))]);
  return `${traco([[-10, H], ...q, [W + 10, H]])}Z`;
};
/** Duas serras ao fundo: a de trás, mais clara, e a da frente. */
export const serraDeFundo = (W: number, H: number): [string, string] => [crista(W, H, H * 0.72, H * 0.3, 170, 0.7), crista(W, H, H * 0.82, H * 0.2, 120, 2)];

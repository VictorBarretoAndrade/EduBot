import assert from "node:assert/strict";
import { test } from "node:test";
import { FAIXAS, contaPalavras, marcaFaixas, repartePorSecao } from "../src/services/medidorLeitura.ts";

const lidas = (f: boolean[]) => f.filter(Boolean).length;
/** Um leitor de mentira: fica `segundos` em cada posição, com o relógio de 1 s da tela. */
const leitor = () => {
  const f = new Array<boolean>(FAIXAS).fill(false);
  const tempos = new Array<number>(FAIXAS).fill(0);
  return { f, fica: (topo: number, base: number, segundos: number) => {
    for (let s = 0; s < segundos; s += 1) marcaFaixas(f, tempos, topo, base, 1);
    return lidas(f);
  } };
};

test("ler do começo ao fim cobre tudo", () => {
  const l = leitor();
  for (let t = 0; t <= 0.8001; t += 0.1) l.fica(t, t + 0.2, 10);
  assert.equal(lidas(l.f), 100);
});
test("atravessar o texto rolando não conta", () => {
  const l = leitor();
  for (let t = 0; t <= 0.8001; t += 0.1) l.fica(t, t + 0.2, 1);
  assert.ok(lidas(l.f) < 90, `${lidas(l.f)}%`);
});
test("apertar End só conta o começo e o fim", () => {
  const l = leitor();
  l.fica(0, 0.1, 5);
  assert.equal(l.fica(0.9, 1, 5), 20);
});
test("página que cabe na tela: 20 s, de cima para baixo", () => {
  const l = leitor();
  assert.equal(l.fica(-0.2, 1.2, 1), 0);
  const meio = l.fica(-0.2, 1.2, 9);
  assert.ok(meio > 30 && meio < 70, `${meio}%`);
  assert.equal(l.fica(-0.2, 1.2, 10), 100);
});
test("página pouco maior que a tela não conclui em 2 s", () => {
  const l = leitor();
  assert.ok(l.fica(0, 0.95, 2) < 15);
  l.fica(0, 0.95, 18);
  assert.equal(l.fica(0.05, 1, 20), 100);
});
test("texto fora da tela não conta", () => {
  assert.equal(leitor().fica(1.1, 1.9, 60), 0);
  assert.equal(leitor().fica(-0.9, -0.1, 60), 0);
});
test("seção de 5 telas de altura conta (antes dava zero)", () => {
  assert.deepEqual(repartePorSecao([{ id: "a", visivel: 800, altura: 4000 }], 800), [{ id: "a", parte: 1 }]);
});
test("duas seções dividem o tempo pela área e somam 1", () => {
  const p = repartePorSecao([{ id: "a", visivel: 600, altura: 2000 }, { id: "b", visivel: 200, altura: 2000 }], 800);
  assert.deepEqual(p, [{ id: "a", parte: 0.75 }, { id: "b", parte: 0.25 }]);
});
test("ponta de seção na borda não conta; seção curta inteira conta", () => {
  const p = repartePorSecao([{ id: "ponta", visivel: 30, altura: 900 }, { id: "curta", visivel: 60, altura: 60 }], 800);
  assert.deepEqual(p.map((x) => x.id), ["curta"]);
});
test("contagem de palavras", () => {
  assert.equal(contaPalavras("O qubit |0⟩ — e o bit, 2 estados."), 8);
});

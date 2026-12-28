// node --test tests/   (o Node 22.6+ lê TypeScript sem compilar; não há dependência nova)
import assert from "node:assert/strict";
import { test } from "node:test";
import { MedidorMidia, baldesDos, juntaTrechos, duracaoDos, type Trecho } from "../src/services/medidorMidia.ts";

/** Simula um player: `passos` = [ms de relógio, posição, tocando?, naFrente?, velocidade?]. */
function roda(passos: [number, number, boolean?, boolean?, number?][], iniciais: Trecho[] = []) {
  const m = new MedidorMidia(iniciais);
  let ativos = 0, fundo = 0;
  const saltos: [number, number][] = [];
  for (const [agora, posicao, tocando = true, naFrente = true, velocidade = 1] of passos) {
    const g = m.amostra({ agora, posicao, tocando, naFrente, velocidade });
    ativos += g.ativos; fundo += g.fundo;
    if (g.salto) saltos.push([g.salto.de, g.salto.para]);
  }
  return { m, ativos, fundo, saltos };
}
const continuo = (de: number, ate: number, v = 1, inicioMs = 0, passo = 500) => {
  const p: [number, number, boolean, boolean, number][] = [];
  for (let t = 0; de + (t / 1000) * v <= ate + 1e-9; t += passo) p.push([inicioMs + t, de + (t / 1000) * v, true, true, v]);
  return p;
};
const cheios = (s: string) => s.split("1").length - 1;
const perto = (a: number, b: number, tol = 0.6) => assert.ok(Math.abs(a - b) <= tol, `${a} longe de ${b}`);

test("vídeo de 20 s inteiro: 100% e 20 s", () => {
  const r = roda(continuo(0, 20));
  perto(r.ativos, 20);
  assert.equal(cheios(baldesDos(r.m.trechos, 20)), 100);
  assert.equal(r.saltos.length, 0);
});

test("a 2x: metade do tempo, cobertura inteira, nenhum pulo falso", () => {
  const r = roda(continuo(0, 600, 2));
  perto(r.ativos, 300);
  assert.equal(cheios(baldesDos(r.m.trechos, 600)), 100);
  assert.equal(r.saltos.length, 0);
});

test("arrastar para o fim não conta", () => {
  const r = roda([[0, 0], [500, 0.5], [1000, 1], [1500, 598], [2000, 598.5], [2500, 599], [3000, 600, false]]);
  assert.equal(r.saltos.length, 1);
  assert.ok(cheios(baldesDos(r.m.trechos, 600)) <= 1);
});

test("avançar 5 s pela seta é pulo, e o meio fica de fora", () => {
  const r = roda([[0, 10], [500, 10.5], [1000, 16], [1500, 16.5]]);
  assert.deepEqual(r.saltos, [[10.5, 16]]);
  assert.deepEqual(r.m.trechos, [[10, 10.5], [16, 16.5]]);
});

test("buffering não conta tempo", () => {
  const parado: [number, number][] = Array.from({ length: 20 }, (_, i) => [1000 + i * 500, 1]);
  const r = roda([[0, 0], [500, 0.5], [1000, 1], ...parado, [11000, 1.5], [11500, 2]]);
  perto(r.ativos, 2, 0.01);
  assert.equal(r.saltos.length, 0);
});

test("posição que o YouTube repete e depois alcança, a 2x, não vira pulo", () => {
  const r = roda([[0, 0, true, true, 2], [500, 1, true, true, 2], [1000, 1, true, true, 2], [1500, 3, true, true, 2]]);
  assert.equal(r.saltos.length, 0);
  assert.equal(duracaoDos(r.m.trechos), 3);
});

test("timer atrasado para 1 vez por minuto não perde nem inventa", () => {
  const r = roda([[0, 0], [60_000, 60], [120_000, 119.8]]);
  perto(r.ativos, 119.8, 0.01);
});

test("aba escondida vai para o tempo de fundo e não cobre a linha do tempo", () => {
  const r = roda([[0, 0], [500, 0.5], [60_500, 60.5, true, false], [61_000, 61]]);
  perto(r.fundo, 60, 0.01); perto(r.ativos, 1, 0.01);
  assert.deepEqual(r.m.trechos, [[0, 0.5], [60.5, 61]]);
});

test("rever conta tempo, não cobertura; e o recuo é pulo", () => {
  const r = roda([...continuo(0, 10), ...continuo(0, 10, 1, 10_500)]);
  perto(r.ativos, 20); assert.equal(r.saltos.length, 1);
  perto(duracaoDos(r.m.trechos), 10);
});

test("pausado e parado não conta; arrastar pausado é pulo", () => {
  const r = roda([[0, 5, false], [60_000, 5, false], [61_000, 40, false], [61_500, 40, true], [62_000, 40.5, true]]);
  perto(r.ativos, 0.5, 0.01); assert.deepEqual(r.saltos, [[5, 40]]);
});

test("um toque curto num vídeo longo não acende o balde", () => {
  const r = roda([[0, 100], [500, 100.5], [1000, 101]]);
  assert.equal(cheios(baldesDos(r.m.trechos, 1200)), 0);
});

test("continua dos trechos salvos e emenda vizinhos", () => {
  const r = roda(continuo(10, 20), [[0, 10]]);
  assert.equal(r.m.trechos.length, 1);
  assert.deepEqual(juntaTrechos([[5, 6], [0, 5.2], [9, 8]]), [[0, 6]]);
});

test("posição inválida (player ainda carregando) é ignorada", () => {
  const r = roda([[0, NaN], [500, 0], [1000, 0.5]]);
  perto(r.ativos, 0.5, 0.01);
});

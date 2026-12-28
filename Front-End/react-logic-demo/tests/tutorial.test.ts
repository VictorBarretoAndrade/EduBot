import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const { MENU, ROTEIROS, passosDe, telaDe } = await import("../src/components/tutorial/roteiro.ts");
const { MARGEM, TOPO, ondeFica, quantoRolar } = await import("../src/components/tutorial/posicao.ts");

const SRC = join(import.meta.dirname, "../src");
const codigo = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f) && !/tutorial[\\/]/.test(f))
  .map((f) => readFileSync(join(SRC, f), "utf8"))
  .join("\n");
const todos = Object.values(ROTEIROS).flatMap((r) => passosDe(r));

test("cada passo tem identificador próprio e texto nos dois idiomas", () => {
  for (const roteiro of Object.values(ROTEIROS)) {
    const ids = passosDe(roteiro).map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
  }
  for (const p of todos) for (const [pt, en] of [p.titulo, p.texto]) {
    assert.ok(pt.trim() && en.trim(), p.id);
    assert.equal(/\{[Cc]lique\}/.test(pt), /\{[Cc]lique\}/.test(en), `${p.id}: o verbo muda com o toque nos dois idiomas`);
    assert.doesNotMatch(`${pt} ${en}`.replace(/\{[Cc]lique\}/g, ""), /[{}]|—/, p.id);
  }
});

test("todo lugar que o tutorial aponta existe na tela", () => {
  const citados = new Set<string>();
  for (const p of todos) {
    const seletores = [...p.alvo, p.abre, p.precisa, p.feito && "seletor" in p.feito ? p.feito.seletor : undefined].filter((s) => s !== undefined);
    for (const s of seletores) {
      for (const [, nome] of s.matchAll(/\[data-guia="([^"]+)"\]/g)) citados.add(nome);
      for (const [, id] of s.matchAll(/#([a-z][\w-]*)/g)) {
        if (!s.includes("href=")) assert.ok(codigo.includes(`"${id}"`) || codigo.includes(`\`${id.replace(/-[a-z0-9]+$/, "-")}\${`), `${p.id}: #${id}`);
      }
    }
  }
  for (const nome of citados) {
    const dinamico = nome.startsWith("passo-") && codigo.includes("data-guia={`passo-${");
    assert.ok(dinamico || codigo.includes(`data-guia="${nome}"`) || codigo.includes(`guia="${nome}"`) || new RegExp(`data-guia=\\{[^}]*"${nome}"`).test(codigo), nome);
  }
});

test("os nomes que o tutorial cita são os do menu", () => {
  const menu = readFileSync(join(SRC, "components/Sidebar.tsx"), "utf8");
  for (const [pt, en] of Object.values(MENU)) assert.ok(menu.includes(`"${pt}", "${en}"`) || menu.includes(`"${pt}"`) && menu.includes(`"${en}"`), pt);
});

test("a tela é reconhecida pelo endereço", () => {
  assert.equal(telaDe("#/tutor"), "turmas");
  assert.equal(telaDe("#/turma/15/1"), "turma");
  assert.equal(telaDe("#/modulo/3"), "leitura");
  assert.equal(telaDe("#/modulo/3/quiz"), "quiz");
  assert.equal(telaDe("#/privacidade"), null);
});

test("o balão cabe na janela e não tapa o alvo quando há espaço", () => {
  const v = { w: 1366, h: 768 }, b = { w: 360, h: 240 };
  for (let x = 0; x < v.w; x += 90) for (let y = 0; y < v.h; y += 60) {
    const alvo = { x, y, w: 120, h: 40 };
    const l = ondeFica(alvo, b, v, false);
    assert.ok(l.x >= MARGEM && l.x + b.w <= v.w - MARGEM && l.y >= MARGEM && l.y + b.h <= v.h - MARGEM, `${x},${y}`);
    assert.notEqual(l.lado, "solto");
    const fora = l.x >= x + 120 || l.x + b.w <= x || l.y >= y + 40 || l.y + b.h <= y;
    assert.ok(fora, `${x},${y}`);
  }
});

test("no celular, o alvo termina livre do balão; o alto demais mostra o começo", () => {
  const v = { w: 390, h: 844 }, b = { w: 366, h: 260 };
  for (const h of [40, 200, 400]) {
    const alvo = { x: 12, y: 1500, w: 366, h };
    const y = alvo.y - quantoRolar(alvo, b, v, true, 0);
    const l = ondeFica({ ...alvo, y }, b, v, true);
    assert.ok(y >= TOPO && y + h <= l.y, `altura ${h}`);
  }
  const alto = { x: 12, y: 1500, w: 366, h: 1800 };
  const y = alto.y - quantoRolar(alto, b, v, true, 0);
  const l = ondeFica({ ...alto, y }, b, v, true);
  assert.ok(y >= TOPO && l.y > y + 80);
});

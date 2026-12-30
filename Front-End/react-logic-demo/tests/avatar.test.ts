// Avatar do aluno: o catálogo do front e o do servidor não podem divergir, e o sorteio respeita a pessoa.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CAMPOS, CATALOGO, PADRAO, escolher, mesmoAvatar, mistura, sanear, sortear, visualDe, type Avatar, type Campo } from "../src/services/avatar.ts";

const ids = (c: Campo) => CATALOGO[c].map((o) => o.id);

test("front e servidor têm as mesmas opções", () => {
  const py = readFileSync(new URL("../../../Back-End/edubot/services/avatar.py", import.meta.url), "utf8").replace(/\r/g, "");
  const lista = (texto: string) => [...texto.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const tecidos = lista(py.match(/_TECIDOS = \(([^)]*)\)/)![1]);
  const catalogo = py.match(/CATALOGO = \{([\s\S]*?)\n\}/)![1];
  const servidor = Object.fromEntries([...catalogo.matchAll(/"(\w+)": (_TECIDOS|\([^)]*\))/g)]
    .map((m) => [m[1], m[2] === "_TECIDOS" ? tecidos : lista(m[2])]));
  assert.deepEqual(servidor, Object.fromEntries(CAMPOS.map((c) => [c, ids(c)])));
});

test("o padrão só usa opções que existem, e toda opção tem nome nos dois idiomas", () => {
  assert.deepEqual(sanear(PADRAO), PADRAO);
  for (const c of CAMPOS) {
    assert.ok(ids(c).includes(PADRAO[c]), c);
    assert.equal(new Set(ids(c)).size, ids(c).length, c);
    for (const o of CATALOGO[c]) assert.ok(o.pt && o.en, `${c}.${o.id}`);
  }
});

test("dado estragado ou de outra versão vira o padrão, sem perder o resto", () => {
  for (const ruim of [null, undefined, "x", 3, []]) assert.deepEqual(sanear(ruim), PADRAO);
  assert.deepEqual(sanear({ cabelo: "peruca", olhos: "azul", extra: 1 }), { ...PADRAO, olhos: "azul" });
});

test("trocar o corpo leva junto o jeito de começo, mas não o que a pessoa escolheu", () => {
  const f = escolher(PADRAO, "corpo", "feminino");
  assert.equal(f.cabelo, "liso");
  assert.equal(f.cilios, "marcados");
  assert.deepEqual(escolher(f, "corpo", "masculino"), PADRAO);
  const meu = { ...PADRAO, cabelo: "afro", barba: "cheia", roupa: "vestido" };
  const troca = escolher(meu, "corpo", "feminino");
  assert.deepEqual([troca.cabelo, troca.barba, troca.roupa], ["afro", "cheia", "vestido"]);
  assert.deepEqual(escolher(meu, "corpo", "masculino"), meu);
});

test("sortear nunca mexe no corpo nem no tom de pele, e só dá opções que existem", () => {
  const eu: Avatar = { ...PADRAO, corpo: "feminino", pele: "p7" };
  for (const s of [0, 0.5, 0.999999, 1]) {
    const a = sortear(eu, () => s);
    assert.deepEqual([a.corpo, a.pele], ["feminino", "p7"]);
    assert.deepEqual(sanear(a), a);
  }
  assert.ok(!mesmoAvatar(sortear(eu, () => 0.999), eu));
});

test("cores do personagem", () => {
  assert.equal(mistura("#000000", "#ffffff", 0.5), "#808080");
  // Cabelo pintado não pinta a sobrancelha nem a barba.
  const v = visualDe({ ...PADRAO, corCabelo: "azul" });
  assert.notEqual(v.pelo, v.corCabelo);
  for (const c of CAMPOS) for (const id of ids(c)) {
    const vis = visualDe({ ...PADRAO, [c]: id });
    for (const k of ["pele", "labio", "pelo", "corCabelo", "olho", "corLenco", "corRoupa", "camiseta"] as const) assert.match(vis[k], /^#[0-9a-f]{6}$/i, `${c}.${id}.${k}`);
  }
});

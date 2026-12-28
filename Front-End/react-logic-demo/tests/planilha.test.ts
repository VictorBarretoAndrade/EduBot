import assert from "node:assert/strict";
import { test } from "node:test";
import { csvCell, nomeDeArquivo, textoDaPlanilha } from "../src/services/planilha.ts";

test("nome que começaria uma fórmula vira texto; número negativo continua número", () => {
  assert.equal(csvCell("=1+1"), `"'=1+1"`);
  assert.equal(csvCell("@cmd"), `"'@cmd"`);
  assert.equal(csvCell(-5), `"-5"`);
  assert.equal(csvCell('Ana "Bia"'), `"Ana ""Bia"""`);
});

test("lê UTF-8 e o Windows-1252 do Excel", () => {
  assert.equal(textoDaPlanilha(new TextEncoder().encode("João;1").buffer as ArrayBuffer), "João;1");
  assert.equal(textoDaPlanilha(new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]).buffer), "João");
});

test("nome de arquivo sem acento nem espaço", () => {
  assert.equal(nomeDeArquivo("Computação Quântica 2024.2"), "computacao-quantica-2024-2");
  assert.equal(nomeDeArquivo("///"), "turma");
});

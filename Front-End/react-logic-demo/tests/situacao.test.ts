import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// O professor lê sobre o aluno; as frases das regras foram escritas PARA o aluno.
test("todo título das regras do agente tem versão para o professor", () => {
  const agente = readFileSync(new URL("../../../Back-End/edubot/agent/agent.py", import.meta.url), "utf8");
  const situacao = readFileSync(new URL("../src/components/professor/situacao.ts", import.meta.url), "utf8");
  const titulos = [...agente.matchAll(/"titulo": T\(\s*"([^"]+)",\s*"([^"]+)"\)/g)].flatMap((m) => [m[1], m[2]]);
  assert.ok(titulos.length >= 12, `achei só ${titulos.length}`);
  for (const titulo of titulos) assert.ok(situacao.includes(`"${titulo}":`), `sem versão para o professor: ${titulo}`);
});

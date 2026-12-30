import assert from "node:assert/strict";
import { test } from "node:test";
import { estimarFala, instanteDaLetra, letraEm, limparParaVoz, separarFrases, visemaEm } from "../src/services/visemas.ts";
import { leitorSse } from "../src/services/sse.ts";
import { escolherVoz } from "../src/services/voz.ts";
import { BOCAS, linhasDaBoca, naPele, zDaPele } from "../src/components/sala/rosto.ts";

test("frases: só fecham quando a próxima começa", () => {
  assert.deepEqual(separarFrases("Oi! Um qubit vale 3.5 e o Prof. Sanval explic"), { frases: ["Oi!"], resto: "Um qubit vale 3.5 e o Prof. Sanval explic" });
  assert.deepEqual(separarFrases("Acabou."), { frases: [], resto: "Acabou." });
  assert.deepEqual(separarFrases("Acabou.", true), { frases: ["Acabou."], resto: "" });
  assert.deepEqual(separarFrases("Um. Dois? “Três”. É quatro", true).frases, ["Um.", "Dois?", "“Três”.", "É quatro"]);
});
test("frases: chegar em pedaços dá o mesmo que chegar inteiro", () => {
  const texto = "Boa pergunta! O qubit combina 0 e 1… Isso é a superposição. Quer ver o Dr. Bohr?\nVamos lá. Fim";
  for (let n = 1; n < 9; n++) {
    const saiu: string[] = [];
    let resto = "";
    for (let i = 0; i < texto.length; i += n) {
      const r = separarFrases(resto + texto.slice(i, i + n));
      saiu.push(...r.frases);
      resto = r.resto;
    }
    saiu.push(...separarFrases(resto, true).frases);
    assert.deepEqual(saiu, separarFrases(texto, true).frases, `pedaços de ${n}`);
  }
});
test("frases: o número do passo fica com o passo", () => {
  assert.deepEqual(separarFrases("Veja:\n1. Preparar o qubit\n2. Medir. Vale 1. Fim.", true).frases, ["Veja:", "1. Preparar o qubit", "2. Medir.", "Vale 1.", "Fim."]);
});
test("legenda: a letra acompanha o tempo", () => {
  const { boca, duracao } = estimarFala("Olá, turma. Vamos lá.", "pt");
  assert.equal(letraEm(boca, 0), 0);
  assert.ok(letraEm(boca, duracao) >= 12);
  assert.ok(letraEm(boca, instanteDaLetra(boca, 12)) >= 12);
});
test("voz não lê marcação", () => {
  assert.equal(limparParaVoz("**Qubit** é `isto`: https://x.y/z\n- item"), "Qubit é isto: item");
  assert.equal(limparParaVoz("## Título\n> citação *forte* e _leve_."), "Título citação forte e leve.");
  // Conta e código não são marcação: tirar o símbolo mudaria o sentido.
  for (const s of ["Se p > 0,5 o qubit tende a 1.", "Calcule 2*3*4 e log_2.", "Em C# use taxa_de_erro.", "Em Python, 2**3 é 8 e 4**2 é 16.", "O método __init__ roda primeiro."]) assert.equal(limparParaVoz(s), s);
});
test("boca: tempo só anda para a frente e termina fechada", () => {
  for (const [f, l] of [["Olá, tudo bem? São 80 qubits.", "pt"], ["The child thinks, right?", "en"], ["", "pt"], ["...", "pt"]] as const) {
    const { boca, duracao } = estimarFala(f, l);
    for (let i = 1; i < boca.length; i++) assert.ok(boca[i].t >= boca[i - 1].t);
    assert.equal(visemaEm(boca, duracao + 1), "sil");
    assert.equal(visemaEm(boca, -1), "sil");
    assert.ok(boca.every((m) => m.visema in BOCAS), f);
  }
  assert.equal(estimarFala("hora").boca[0].visema, "o");
  assert.equal(estimarFala("ma").boca[0].visema, "p");
  const { boca } = estimarFala("um dois");
  assert.ok(instanteDaLetra(boca, 3) > instanteDaLetra(boca, 0));
});
test("SSE: qualquer corte de rede, com acento e com \\r\\n", () => {
  const cru = 'event: texto\ndata: {"t":"ação"}\n\nevent: fim\r\ndata: {"reply":"a\\nb"}\r\n\r\n: comentário\n\n';
  for (let n = 1; n < 30; n++) {
    const ler = leitorSse();
    const saiu = [];
    for (let i = 0; i < cru.length; i += n) saiu.push(...ler(cru.slice(i, i + n)));
    assert.deepEqual(saiu, [{ evento: "texto", dados: '{"t":"ação"}' }, { evento: "fim", dados: '{"reply":"a\\nb"}' }], `cortes de ${n}`);
  }
});
test("voz do professor: idioma primeiro, depois timbre", () => {
  const v = (name: string, lang: string) => ({ name, lang }) as SpeechSynthesisVoice;
  const todas = [v("Microsoft David", "en-US"), v("Microsoft Maria", "pt-BR"), v("Joaquim", "pt-PT"), v("Microsoft Daniel", "pt_BR")];
  assert.equal(escolherVoz(todas, "pt", "masculina")?.name, "Microsoft Daniel");
  assert.equal(escolherVoz([v("Google português do Brasil", "pt-BR"), v("Joaquim", "pt-PT")], "pt", "masculina")?.lang, "pt-BR");
  assert.equal(escolherVoz([v("Female voice", "en-US"), v("Male voice", "en-US")], "en", "masculina")?.name, "Male voice");
  assert.equal(escolherVoz([v("Anna", "de-DE")], "pt", "masculina"), undefined);
});
test("rosto: boca, bigode e sobrancelha pousam na pele", () => {
  for (const [u, v] of [[0, 0], [0.3, -0.4], [-0.35, 0.4], [0.1, -0.75]]) {
    const [x, y, z] = naPele(u, v, Math.sqrt(1 - u * u - v * v));
    assert.ok(Math.abs(zDaPele(x, y) - z) < 1e-9);
  }
  for (const [nome, forma] of Object.entries(BOCAS)) for (let u = -1; u <= 1; u += 0.1) {
    const l = linhasDaBoca(u, forma, 0.5);
    assert.ok(l.cima >= l.baixo - 1e-9, `${nome}: lábio de cima abaixo do de baixo`);
  }
});

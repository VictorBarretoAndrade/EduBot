// A conversa da sala rodando de verdade (ganchos), com voz e servidor de mentira.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { api, espera, monta } from "./apoio/ganchos.mjs";

const g = globalThis as any;
let ditas: string[] = [];
let demora = 0;
let naVoz: any = null;
g.SpeechSynthesisUtterance = class { text: string; constructor(t: string) { this.text = t; } };
g.window = {
  setTimeout, clearTimeout, setInterval, clearInterval,
  speechSynthesis: {
    getVoices: () => [],
    cancel() { const u = naVoz; naVoz = null; if (u) setImmediate(() => u.onerror()); },
    speak(u: any) {
      ditas.push(u.text);
      naVoz = u;
      setTimeout(() => { if (naVoz !== u) return; u.onstart(); setTimeout(() => { if (naVoz === u) { naVoz = null; u.onend(); } }, demora); }, 1);
    }
  }
};
g.Audio = class { onplaying: any; onended: any; duration = 1; currentTime = 0; play() { setTimeout(() => { this.onplaying(); this.onended(); }, 1); return Promise.resolve(); } pause() {} };

const { useFala } = await import("../src/hooks/useFala.ts");
const { useTutorChat } = await import("../src/hooks/useTutorChat.ts");
const { useSala } = await import("../src/hooks/useSala.ts");
const falas = (h: any) => h.atual.messages.slice(1).map((m: any) => `${m.role[0]}:${m.content}`);

beforeEach(() => { ditas = []; demora = 0; naVoz = null; api.falar = async () => ({ available: false }); });

test("fala: a primeira frase sai antes de a resposta acabar, e as que esperam vão juntas", async () => {
  demora = 40;
  const h = monta(() => useFala("pt", "sanval"));
  h.atual.receber("Primeira frase. S");
  await espera(15);
  assert.deepEqual(ditas, ["Primeira frase."]);
  h.atual.receber("egunda frase. Terceira ");
  h.atual.receber("frase.");
  h.atual.concluir();
  await espera(150);
  assert.deepEqual(ditas, ["Primeira frase.", "Segunda frase. Terceira frase."]);
  assert.equal(h.atual.falando, false);
  assert.equal(h.atual.naVez, -1);
});

test("fala: parar cala na hora e a próxima resposta começa do zero", async () => {
  demora = 60;
  const h = monta(() => useFala("pt", "sanval"));
  h.atual.dizer("Uma resposta longa. Que será cortada.");
  await espera(20);
  h.atual.parar();
  h.atual.dizer("Outra.");
  await espera(20);
  assert.equal(h.atual.falando, true);
  assert.equal(h.atual.naVez, 0);
  assert.equal(h.atual.legenda, "Outra.");
  await espera(120);
  assert.equal(h.atual.falando, false);
  assert.equal(ditas.length, 2);
});

test("fala: erro passageiro da voz do servidor não a desliga", async () => {
  let n = 0;
  const servidor: string[] = [];
  api.falar = async (texto: string) => {
    if (++n === 1) throw new Error("429");
    servidor.push(texto);
    return { available: true, audio_url: "x", visemes: [] };
  };
  const h = monta(() => useFala("pt", "sanval"));
  h.atual.dizer("Primeira."); await espera(60);
  h.atual.dizer("Segunda."); await espera(60);
  assert.deepEqual([ditas, servidor], [["Primeira."], ["Segunda."]]);
});

test("conversa: interromper antes de chegar texto desfaz a pergunta; depois, marca o corte", async () => {
  let chegar: any;
  api.fluxo = (_o: any, _c: any, _d: any, c: any, parada: AbortSignal) => new Promise((_ok, erro) => {
    chegar = c;
    parada.addEventListener("abort", () => setTimeout(() => erro(new Error("abort")), 10));
  });
  const h = monta(() => useTutorChat(1, "M", "ctx", "tutor"));
  const a = new AbortController();
  h.atual.askStream("A", () => {}, a.signal).catch(() => {});
  a.abort();
  const b = new AbortController();
  h.atual.askStream("B", () => {}, b.signal).catch(() => {});
  await espera();
  assert.deepEqual(falas(h), ["u:B"]);
  chegar("Metade da resp");
  b.abort();
  await espera();
  assert.deepEqual(falas(h), ["u:B", "a:Metade da resp…"]);
  assert.equal(h.atual.loading, false);
});

test("sala: pergunta, pensa, fala e devolve a vez; falha devolve a pergunta", async () => {
  demora = 80;
  let responde: any, falha: any, chegar: any;
  api.fluxo = (_o: any, _c: any, _d: any, c: any) => new Promise((ok, erro) => { chegar = c; responde = ok; falha = erro; });
  const h = monta(() => { const chat = useTutorChat(1, "M", "ctx", "tutor"); return { chat, sala: useSala(chat, "pt") }; });
  const ida = h.atual.sala.perguntar("Oi?");
  await espera();
  assert.equal(h.atual.sala.fase, "perguntando");
  await espera(900);
  assert.equal(h.atual.sala.fase, "pensando");
  chegar("Olá. ");
  responde({ reply: "Olá.", sources: [] });
  assert.equal(await ida, true);
  await espera();
  assert.equal(h.atual.sala.fase, "falando");
  await espera(200);
  assert.equal(h.atual.sala.fase, "livre");

  const volta = h.atual.sala.perguntar("E agora?");
  await espera();
  falha(new Error("rede"));
  assert.equal(await volta, false);
  await espera();
  assert.deepEqual([h.atual.sala.fase, h.atual.sala.aviso], ["livre", "falhou"]);
  assert.deepEqual(falas({ atual: h.atual.chat }), ["u:Oi?", "a:Olá."]);
});

// O caminho inteiro do front: player → medidor → caixa de saída → servidor (de mentira).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { mundo, respira } from "./apoio/navegador.mjs";

const { acompanhaMidia, vistoNestaPagina } = await import("../src/services/acompanhaMidia.ts");
const { reenviaPendentes } = await import("../src/services/envios.ts");
const { abriuLeitura } = await import("../src/services/leituraExterna.ts");
const { temVideoTocando } = await import("../src/services/sessaoRastreio.ts");
const w = window as any, d = document as any;

let recurso = 0;
beforeEach(() => {
  Object.assign(mundo, { aluno: 1, rede: "ok", enviados: [], presos: [] });
  localStorage.removeItem("edubot.envios");
  d.visibilityState = "visible";
  d.activeElement = null;
  recurso += 1;
});

function player(trechosSalvos: [number, number][] | null = null) {
  const p = { pos: 0, toca: false, salvos: [] as [any, boolean][] };
  const m = acompanhaMidia(
    { posicao: () => p.pos, duracao: () => 100, velocidade: () => 1, tocando: () => p.toca },
    { recursoId: recurso, tipo: "video", midia: "yt:a", trechosSalvos, aoMudar() {}, aoSalvar: (novo: any, fim: boolean) => p.salvos.push([novo, fim]) }
  );
  const ve = (de: number, ate: number) => {
    p.pos = de;
    p.toca = true;
    m.agora();
    while (p.pos < ate) {
      p.pos += 0.5;
      mundo.agora += 500;
      m.agora();
    }
  };
  const pausa = () => {
    p.toca = false;
    m.agora();
  };
  return { p, m, ve, pausa };
}
const doRecurso = () => mundo.enviados.filter((e: any) => e.path === "/progress/resource");

test("conclui uma vez só, mesmo com vários envios sem resposta", async () => {
  mundo.rede = "lenta";
  const a = player();
  a.ve(0, 100);
  a.pausa();
  a.m.para();
  mundo.presos.reverse().forEach((solta: () => void) => solta()); // respostas fora de ordem
  await respira();
  assert.equal(a.p.salvos.filter(([, fim]) => fim).length, 1);
  assert.equal(a.p.salvos.at(-1)![0].coverage_perc, 100);
  assert.equal(a.p.salvos.at(-1)![0].duration_seconds, 100);
});

test("fechar a aba logo depois de pausar reenvia com keepalive", async () => {
  mundo.rede = "lenta";
  const a = player();
  a.ve(0, 4);
  a.pausa();
  w.avisa("pagehide");
  assert.deepEqual(doRecurso().map((e: any) => e.keepalive), [false, true]);
  assert.deepEqual(doRecurso()[0].body.segments, doRecurso()[1].body.segments);
  a.m.para();
});

test("sem rede, sair do vídeo e voltar não perde o trecho de antes", async () => {
  mundo.rede = "fora";
  const a = player();
  a.ve(0, 60);
  a.m.para();
  await respira();
  const b = player(vistoNestaPagina(recurso, "yt:a")!.trechos);
  b.ve(60, 65);
  b.m.para();
  await respira();
  mundo.rede = "ok";
  await reenviaPendentes();
  assert.deepEqual(doRecurso().at(-1).body.segments, [[0, 65]]);
  assert.equal(doRecurso().at(-1).body.watched_total, 65);
});

test("pular com o vídeo pausado muda de onde retomar", () => {
  const a = player();
  a.ve(0, 60);
  a.pausa();
  a.p.pos = 15;
  a.m.agora();
  assert.equal(vistoNestaPagina(recurso, "yt:a")!.posicao, 15);
  a.m.para();
});

test("player que quebrou para de medir e não trava a leitura", () => {
  const a = player();
  a.ve(0, 5);
  assert.equal(temVideoTocando(), true);
  a.m.para();
  assert.equal(temVideoTocando(), false);
  const antes = doRecurso().length;
  a.m.para(); // desmontar depois não repete
  assert.equal(doRecurso().length, antes);
});

test("o clique em Sair envia o que faltava antes de a sessão acabar", () => {
  const a = player();
  a.ve(0, 7);
  assert.equal(doRecurso().length, 0);
  w.avisa("edubot:saindo");
  mundo.aluno = 0;
  a.m.para();
  assert.equal(doRecurso().at(-1).body.watched_total, 7);
});

test("pendências saem da mais antiga para a mais nova", async () => {
  const fila = [1, 2, 3].map((n) => [`1|s${n}`, { aluno: 1, path: "/progress/resource", corpo: { n }, em: Date.now() + n }]);
  localStorage.setItem("edubot.envios", JSON.stringify(Object.fromEntries(fila.reverse())));
  mundo.rede = "ok";
  await reenviaPendentes();
  assert.deepEqual(doRecurso().map((e: any) => e.body.n), [1, 2, 3]);
});

const volta = async (fora_s: number) => {
  mundo.agora += fora_s * 1000;
  w.avisa("focus");
  await respira();
};

test("leitura externa: clique duplo conta uma vez, e 30 s fora conclui", async () => {
  abriuLeitura(recurso, () => {});
  abriuLeitura(recurso, () => {});
  w.avisa("blur");
  await respira();
  await volta(120);
  assert.deepEqual(doRecurso().map((e: any) => [e.body.background_total, e.body.completed]), [[120, true]]);
});

test("leitura externa: clicar no vídeo desta página não é ter saído", async () => {
  abriuLeitura(recurso, () => {});
  d.activeElement = { tagName: "IFRAME" };
  w.avisa("blur");
  await respira();
  await volta(60);
  assert.equal(doRecurso().length, 0);
});

test("leitura externa: não passa para quem entrou depois no mesmo computador", async () => {
  abriuLeitura(recurso, () => {});
  w.avisa("blur");
  await respira();
  mundo.aluno = 2;
  await volta(60);
  assert.equal(doRecurso().length, 0);
});

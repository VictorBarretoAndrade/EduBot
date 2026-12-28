/*
D.1 — Fila de eventos de aprendizado (xAPI-lite) no cliente.

A fila mora no navegador até o servidor confirmar (ver `flush`).

Mesmo padrão do sync de progresso do OvaReader: os eventos são acumulados em
memória e enviados em LOTE a cada 15 s (e no `pagehide`, com keepalive, para não
perder os últimos ao fechar a aba). Assim um play/pause/seek ou uma resposta de
quiz não vira uma requisição por clique.

Uso:
  import { track } from "../services/events";
  track("opened", "ova", ovaId, { perc: 0 });
  track("answered", "question", questionId, { correct, response_ms });
*/
import { type LearningEventInput, getSession, getToken, postEvents } from "./api";
import { definitivo } from "./envios";
import { novoId } from "./ids";
import { safeGet, safeSet } from "./storage";

const FLUSH_INTERVAL_MS = 15_000;
const MAX_QUEUE = 50; // igual ao limite do backend por requisição

// Plano de Rastreabilidade (§2.1) — identidade da SESSÃO (aba). Vai no contexto
// de todo evento para separar sessões simultâneas do mesmo aluno (duas abas) e
// reconstruir a linha do tempo de uma sessão de estudo. Fica em sessionStorage
// (morre com a aba, que é exatamente o escopo de "sessão") e não identifica a
// pessoa — o aluno já vem do token no backend.
const SESSION_ID_KEY = "edubot.sessionId";

export function sessionId(): string {
  // O `typeof sessionStorage === "undefined"` que existia aqui NAO protegia o
  // caso real do iframe: o objeto existe, o acesso e que e negado. safeGet
  // cobre os dois (ver services/storage.ts).
  let id = safeGet("session", SESSION_ID_KEY);
  if (!id) {
    id = novoId();
    safeSet("session", SESSION_ID_KEY, id);
  }
  return id;
}

// Eventos ainda não confirmados sobrevivem ao fechamento da aba. Cada um leva um `id`, e o
// servidor ignora o repetido: reenviar não duplica. Separados por aluno.
const FILA_KEY = "edubot.eventos";
const MAX_GUARDADOS = 500;
const chaveDaFila = () => `${FILA_KEY}.${getSession()?.student_id ?? 0}`;
const guardados = (fila = chaveDaFila()): LearningEventInput[] => {
  try {
    const lista = JSON.parse(safeGet("local", fila) ?? "[]");
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
};
const guarda = (lista: LearningEventInput[], fila = chaveDaFila()) => safeSet("local", fila, JSON.stringify(lista.slice(-MAX_GUARDADOS)));

let naFila = 0;
let enviando = false;
let timer: ReturnType<typeof setInterval> | null = null;
let listenersBound = false;

function ensureRunning() {
  if (timer === null) {
    timer = setInterval(() => void flush(), FLUSH_INTERVAL_MS);
  }
  if (!listenersBound && typeof window !== "undefined") {
    // pagehide cobre fechar a aba / navegar para fora melhor que unload.
    window.addEventListener("pagehide", () => void flush(true));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void flush(true);
    });
    listenersBound = true;
  }
}

export function track(
  verb: string,
  objectType: string,
  objectId?: number | null,
  context?: Record<string, unknown>
) {
  // Sem sessão não há para quem atribuir o evento (o aluno vem do token).
  if (!getToken()) return;
  guarda([
    ...guardados(),
    {
      id: novoId(),
      verb,
      object_type: objectType,
      object_id: objectId ?? null,
      // §2.1: o session_id acompanha TODO evento — quem chama não precisa lembrar.
      context: { ...(context ?? {}), session_id: sessionId() },
      occurred_at: new Date().toISOString()
    }
  ]);
  naFila += 1;
  ensureRunning();
  // Se encheu o lote, faz flush imediato para não estourar o limite do backend.
  if (naFila >= MAX_QUEUE) void flush();
}

/** Envia o que está guardado, em lotes. `saindo`: a página pode morrer; não espera resposta. */
export async function flush(saindo = false): Promise<void> {
  if (!getToken() || (enviando && !saindo)) return;
  naFila = 0;
  const lotes: LearningEventInput[][] = [];
  const fila = chaveDaFila();
  const todos = guardados(fila);
  for (let i = 0; i < todos.length; i += MAX_QUEUE) lotes.push(todos.slice(i, i + MAX_QUEUE));
  if (lotes.length === 0) return;
  const manda = async (lote: LearningEventInput[], keepalive: boolean) => {
    // Trocou de aluno no meio: o resto é da fila de quem saiu, e o token já é de outro.
    if (chaveDaFila() !== fila) throw new Error("outro aluno");
    try {
      await postEvents(lote, { keepalive });
    } catch (erro) {
      // O servidor leu e recusou o lote: insistir só travaria a fila.
      if (!definitivo(erro)) throw erro;
    }
    const idos = new Set(lote.map((e) => e.id));
    guarda(guardados(fila).filter((e) => !idos.has(e.id)), fila);
  };
  if (saindo) {
    // O navegador limita o keepalive a 64 KB em voo: o lote mais novo vai agora e o resto
    // fica guardado para a próxima visita.
    void manda(lotes[lotes.length - 1], true).catch(() => undefined);
    return;
  }
  enviando = true;
  try {
    for (const lote of lotes) await manda(lote, false);
  } catch {
    /* sem rede: continua guardado para o próximo ciclo */
  } finally {
    enviando = false;
  }
}

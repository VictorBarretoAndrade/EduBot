/*
Caixa de saída do rastreio. O que ainda não foi confirmado pelo servidor fica guardado no
navegador e é reenviado: queda de rede, aba morta pelo celular ou sessão expirada não apagam
mais o que o aluno estudou.

Só guarda o ESTADO mais recente de cada alvo (o corpo leva totais, não diferenças): o novo
substitui o anterior e reenviar é inofensivo. Cada item é de um aluno; num computador
compartilhado, um não envia pelo outro.
*/
import { ApiError, getSession, getToken, request } from "./api";
import { safeGet, safeSet } from "./storage";

const CHAVE = "edubot.envios";
const VALIDADE_MS = 7 * 24 * 3600_000;
const MAX_ITENS = 200;

interface Item {
  aluno: number;
  path: string;
  corpo: unknown;
  em: number;
}

const le = (): Record<string, Item> => {
  try {
    const itens = JSON.parse(safeGet("local", CHAVE) ?? "{}");
    return itens && typeof itens === "object" && !Array.isArray(itens) ? itens : {};
  } catch {
    return {};
  }
};

const grava = (itens: Record<string, Item>) => {
  const vivos = Object.entries(itens)
    .filter(([, i]) => i && Date.now() - i.em < VALIDADE_MS)
    .sort(([, a], [, b]) => b.em - a.em)
    .slice(0, MAX_ITENS);
  safeSet("local", CHAVE, JSON.stringify(Object.fromEntries(vivos)));
};

/** Recusa definitiva (dado ou alvo inválido): insistir não adianta. */
export const definitivo = (erro: unknown) =>
  erro instanceof ApiError && erro.status >= 400 && erro.status < 500 && ![401, 408, 429].includes(erro.status);

async function manda(chave: string, item: Item, keepalive: boolean): Promise<unknown> {
  const tira = () => {
    const itens = le();
    // Só sai da caixa se ninguém guardou um estado mais novo enquanto este viajava.
    if (itens[chave]?.em === item.em) {
      delete itens[chave];
      grava(itens);
    }
  };
  try {
    const resposta = await request<unknown>(item.path, { method: "POST", body: item.corpo, keepalive });
    tira();
    return resposta;
  } catch (erro) {
    if (definitivo(erro)) tira();
    throw erro;
  }
}

let ultimo = 0;

/** Guarda e envia. `alvo` identifica o estado: o próximo envio do mesmo alvo o substitui. */
export function envia(alvo: string, path: string, corpo: unknown, keepalive = false): Promise<unknown> {
  const aluno = getSession()?.student_id;
  if (aluno == null || !getToken()) return Promise.reject(new ApiError(401, ""));
  // Relógio que nunca repete: é o que distingue dois estados do mesmo alvo.
  ultimo = Math.max(ultimo + 1, Date.now());
  const chave = `${aluno}|${alvo}`;
  const item: Item = { aluno, path, corpo, em: ultimo };
  grava({ ...le(), [chave]: item });
  return manda(chave, item, keepalive);
}

let reenviando = false;

/** Reenvia o que ficou de outra visita. Chamado ao abrir o app e quando a rede volta. */
export async function reenviaPendentes(): Promise<void> {
  const aluno = getSession()?.student_id;
  if (reenviando || aluno == null) return;
  reenviando = true;
  try {
    // Do mais antigo para o mais novo: a posição que fica é a da última vez.
    for (const [chave, item] of Object.entries(le()).sort(([, a], [, b]) => a.em - b.em)) {
      if (item.aluno !== aluno) continue;
      if (getSession()?.student_id !== aluno) return; // trocou de aluno no meio
      try {
        await manda(chave, item, false);
      } catch (erro) {
        if (!definitivo(erro)) return; // sem rede ou sem sessão: fica para a próxima
      }
    }
  } finally {
    reenviando = false;
  }
}

if (typeof window !== "undefined") window.addEventListener("online", () => void reenviaPendentes());

/* Onde a pessoa está no tutorial. Fica no navegador, separado por conta da demonstração. */
import { useCallback, useState } from "react";
import { safeGet, safeRemove, safeSet } from "../../services/storage";

export interface Guardado {
  /** novo: ainda não foi convidada. pausado: saiu no meio. recusado: disse "agora não". */
  situacao: "novo" | "andamento" | "pausado" | "recusado" | "feito";
  passo?: string;
  /** Partes já vistas até o fim. */
  partes: string[];
  /** Última turma, aluno, matéria e módulo abertos, para saber voltar. */
  lugares: Record<string, string>;
}

const chave = (conta: number) => `edubot.tutorial.${conta}`;
const VAZIO: Guardado = { situacao: "novo", partes: [], lugares: {} };

export const leGuardado = (conta: number): Guardado => {
  try {
    const g = JSON.parse(safeGet("local", chave(conta)) ?? "null");
    if (g && typeof g === "object" && typeof g.situacao === "string") return { ...VAZIO, ...g };
  } catch {
    /* valor estragado: começa do zero */
  }
  return VAZIO;
};

export const useGuardado = (conta: number) => {
  const [guardado, setGuardado] = useState(() => leGuardado(conta));
  const muda = useCallback(
    (novo: Partial<Guardado>) => {
      // Lê de novo: a gravação não pode depender do último render.
      const g = { ...leGuardado(conta), ...novo };
      safeSet("local", chave(conta), JSON.stringify(g));
      setGuardado(g);
    },
    [conta]
  );
  return { guardado, muda };
};

/* O guia está aberto NESTA aba: um F5 continua no mesmo passo. Em outra visita, ele pergunta antes. */
export const marcaAberto = (conta: number) => safeSet("session", chave(conta), "1");
export const desmarcaAberto = (conta: number) => safeRemove("session", chave(conta));
export const estavaAberto = (conta: number) => safeGet("session", chave(conta)) === "1";

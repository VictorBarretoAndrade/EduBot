/*
A vez de cada um na sala. Um dono só para o estado da conversa:

  livre → perguntando (o aluno fala) → pensando (esperando o servidor) → falando → livre

A pergunta sai para o servidor na hora em que o aluno aperta enviar; a fala do avatar do aluno
acontece durante essa espera, então não atrasa a resposta. Uma pergunta nova interrompe tudo.
*/
import { useCallback, useEffect, useRef, useState } from "react";
import { useFala } from "./useFala";
import type { useTutorChat } from "./useTutorChat";
import { ApiError } from "../services/api";
import { estimarFala, visemaEm, type MomentoDaBoca } from "../services/visemas";

export type FaseDaSala = "livre" | "perguntando" | "pensando" | "falando";
export type AvisoDaSala = "falhou" | "limite" | "incompleta" | null;

/** O avatar do aluno não passa disto falando: a resposta pode já estar pronta. */
const PERGUNTA_MAXIMA = 1800;

export function useSala(chat: ReturnType<typeof useTutorChat>, lang: "pt" | "en") {
  const fala = useFala(lang, "sanval");
  const [fase, setFase] = useState<FaseDaSala>("livre");
  const [aviso, setAviso] = useState<AvisoDaSala>(null);
  const pedido = useRef<AbortController | null>(null);
  const doAluno = useRef<{ boca: MomentoDaBoca[]; em: number } | null>(null);
  const { askStream } = chat;
  const { receber, concluir, parar: calar } = fala;

  const bocaDoAluno = useCallback(
    () => (doAluno.current ? visemaEm(doAluno.current.boca, performance.now() - doAluno.current.em) : "sil"), []
  );

  const parar = useCallback(() => {
    pedido.current?.abort();
    pedido.current = null;
    doAluno.current = null;
    calar();
    setFase("livre");
  }, [calar]);

  /** true se a pergunta foi respondida (ou interrompida de propósito); false se falhou. */
  const perguntar = useCallback(async (pergunta: string): Promise<boolean> => {
    const texto = pergunta.trim();
    if (!texto) return false;
    parar();
    setAviso(null);
    const meu = new AbortController();
    pedido.current = meu;
    const { boca, duracao } = estimarFala(texto, lang);
    doAluno.current = { boca, em: performance.now() };
    setFase("perguntando");

    // O professor só começa quando o aluno termina a pergunta.
    let guardado = "";
    let podeFalar = false;
    let chegouTudo = false;
    const vez = window.setTimeout(() => {
      if (meu.signal.aborted) return;
      podeFalar = true;
      doAluno.current = null;
      setFase(guardado ? "falando" : "pensando");
      if (guardado) receber(guardado);
      if (chegouTudo) concluir();
    }, Math.min(duracao, PERGUNTA_MAXIMA));
    meu.signal.addEventListener("abort", () => window.clearTimeout(vez));

    try {
      const { incompleta } = await askStream(texto, (pedaco) => {
        if (meu.signal.aborted) return;
        if (!podeFalar) { guardado += pedaco; return; }
        setFase("falando");
        receber(pedaco);
      }, meu.signal);
      if (meu.signal.aborted) return true;
      if (incompleta) setAviso("incompleta");
      chegouTudo = true;
      if (podeFalar) concluir();
      return true;
    } catch (erro) {
      if (meu.signal.aborted) return true;
      window.clearTimeout(vez);
      doAluno.current = null;
      setFase("livre");
      setAviso(erro instanceof ApiError && erro.status === 429 ? "limite" : "falhou");
      return false;
    }
  }, [askStream, concluir, lang, parar, receber]);

  const repetir = useCallback((resposta: string) => {
    parar();
    setFase("falando");
    fala.dizer(resposta);
  }, [fala, parar]);

  // A vez volta ao aluno quando a última frase termina.
  const estavaFalando = useRef(false);
  useEffect(() => {
    if (estavaFalando.current && !fala.falando && !chat.loading) setFase((f) => (f === "falando" ? "livre" : f));
    estavaFalando.current = fala.falando || (estavaFalando.current && chat.loading);
  }, [fala.falando, chat.loading]);

  useEffect(() => () => pedido.current?.abort(), []);

  return { fase, aviso, fala, bocaDoAluno, perguntar, parar, repetir };
}

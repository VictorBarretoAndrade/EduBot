/*
CP.4 (Plano 3) — estado do chat do tutor ELEVADO para fora do painel.

Antes o histórico vivia dentro do TutorChat: fechar/reabrir o painel desmontava o
componente e a conversa se PERDIA (M6). Agora o estado mora neste hook, chamado
pelo OvaReader (que permanece montado) — o painel do tutor vira apenas a UI. Fechar
e reabrir mantém a conversa; e o "Explique esta seção" (no corpo do OVA) injeta uma
pergunta no MESMO chat.

A persona (AV.2) segue no `ask`: o tutor responde no estilo do personagem escolhido.
*/
import { useCallback, useEffect, useRef, useState } from "react";
import { TutorMessage, TutorSource, tutorChat, tutorChatStream } from "../services/api";
import { useLanguage, useT } from "../i18n";

/** Resposta que parou no meio: as reticências avisam quem lê o chat depois. */
const cortada = (texto: string) => `${texto.trimEnd().replace(/[.…]+$/, "")}…`;

export type ChatMessage = TutorMessage & { sources?: TutorSource[] };

export function useTutorChat(ovaId: number, ovaName: string, context: string, personaId: string) {
  const t = useT();
  const { lang } = useLanguage();
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      role: "assistant",
      content: t(
        "Olá! Pergunte o que quiser sobre este módulo. Posso explicar de outro jeito, resumir ou dar exemplos.",
        "Hi! Ask me anything about this module. I can explain it another way, summarize it, or give examples."
      ),
    },
  ]);
  const [loading, setLoading] = useState(false);
  // Uma pergunta que interrompe a anterior parte da conversa de agora, não da última tela.
  const atuais = useRef(messages);
  atuais.current = messages;
  const guarda = useCallback((m: ChatMessage[]) => {
    atuais.current = m;
    setMessages(m);
  }, []);

  // Plano 6: se o aluno troca o idioma antes de conversar, a saudação acompanha.
  useEffect(() => {
    setMessages((cur) =>
      cur.length === 1 && cur[0].role === "assistant"
        ? [{
            role: "assistant",
            content: t(
              "Olá! Pergunte o que quiser sobre este módulo. Posso explicar de outro jeito, resumir ou dar exemplos.",
              "Hi! Ask me anything about this module. I can explain it another way, summarize it, or give examples."
            )
          }]
        : cur
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, ovaName]);

  // Retorna true se a resposta chegou; false em falha (o chamador mostra o toast).
  const ask = useCallback(
    async (question: string): Promise<boolean> => {
      const text = question.trim();
      if (!text || loading) return false;
      const history: ChatMessage[] = [...messages, { role: "user", content: text }];
      setMessages(history);
      setLoading(true);
      try {
        // Envia só o diálogo real (sem a saudação inicial sintética).
        const dialog: TutorMessage[] = history
          .filter((m, i) => !(i === 0 && m.role === "assistant"))
          .map((m) => ({ role: m.role, content: m.content }));
        const { reply, sources } = await tutorChat(ovaId, context, dialog, personaId);
        setMessages((cur) => [...cur, { role: "assistant", content: reply, sources }]);
        return true;
      } catch {
        setMessages((cur) => cur.slice(0, -1)); // remove a pergunta não respondida
        return false;
      } finally {
        setLoading(false);
      }
    },
    [messages, loading, ovaId, context, personaId, lang]
  );

  // A sala do professor usa a MESMA conversa: o que foi dito lá aparece no chat, e vice-versa.
  // `parada` interrompe; o que já tinha chegado fica na conversa.
  const askStream = useCallback(
    async (question: string, aoChegar: (pedaco: string) => void, parada: AbortSignal): Promise<{ incompleta: boolean }> => {
      const text = question.trim();
      const antes = atuais.current;
      const history: ChatMessage[] = [...antes, { role: "user", content: text }];
      let chegou = "";
      let terminou = false;
      const mostra = (content: string, sources?: TutorSource[]) => guarda([...history, { role: "assistant", content, sources }]);
      guarda(history);
      setLoading(true);
      // Desfaz na hora da interrupção, não quando a rede avisar: até lá, uma pergunta nova já
      // pode estar na conversa.
      parada.addEventListener("abort", () => {
        if (terminou) return;
        if (chegou.trim()) mostra(cortada(chegou));
        else guarda(antes);
        setLoading(false);
      });
      try {
        const dialog: TutorMessage[] = history
          .filter((m, i) => !(i === 0 && m.role === "assistant"))
          .map((m) => ({ role: m.role, content: m.content }));
        const { reply, sources, incompleta } = await tutorChatStream(ovaId, context, dialog, (p) => {
          if (parada.aborted) return;
          chegou += p;
          mostra(chegou);
          aoChegar(p);
        }, parada);
        if (parada.aborted) return { incompleta: true };
        mostra(incompleta ? cortada(reply) : reply, sources);
        return { incompleta: !!incompleta };
      } catch (erro) {
        if (!parada.aborted) guarda(antes);
        throw erro;
      } finally {
        terminou = true;
        if (!parada.aborted) setLoading(false);
      }
    },
    [ovaId, context, guarda]
  );

  return { messages, loading, ask, askStream };
}

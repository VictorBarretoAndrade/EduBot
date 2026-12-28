/*
O recado do tutor em "Meu progresso": duas ou três frases sobre os números do aluno, na voz
do personagem que ele escolheu. O texto é montado aqui, sem custo; "Pedir à IA" troca por um
texto gerado (só quando o aluno pede). Dá para ouvir, com a boca do personagem animada.
*/
import { Pause, Volume2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { StudentProfile, getCoachMessage } from "../services/api";
import { Lang, useLanguage } from "../i18n";
import { useSpeech } from "../hooks/useSpeech";
import { CompanionAvatar } from "./brand/CompanionAvatar";
import { AVATAR_PERSONAS } from "./brand/avatars";
import { kindOf, masteryOf } from "./ui/Dominio";
import { setPersona } from "../services/persona";
import { useToast } from "./ui/Toast";

// O recado local: os módulos que já abriu, o acerto nos quizzes e o que mais pede treino.
function buildCoachMessage(profile: StudentProfile, lang: Lang): string {
  const en = lang === "en";
  const nome = (profile.estudante.nome || "").split(" ")[0];
  // Módulos, e não `percentual_consumido`: aquele só conta vídeo, áudio e atividade, e quem leu
  // tudo e fez o quiz ouvia "você já abriu 0% do material".
  const total = profile.ovas.length;
  const abertos = profile.ovas.filter((o) => o.completed || o.perc_scrolled > 0 || (o.quiz?.respondidas ?? 0) > 0 || o.recursos.some((r) => r.consumido)).length;
  const acerto = profile.quiz.taxa_erro == null ? null : Math.round((1 - profile.quiz.taxa_erro) * 100);
  const fraca = profile.competencias
    .filter((c) => { const k = kindOf(c); return k === "low" || k === "mid"; })
    .sort((a, b) => masteryOf(a) - masteryOf(b))[0];
  const dias = profile.dias_sem_acesso;

  const partes = [en ? `Hi, ${nome}.` : `Oi, ${nome}.`];
  if (dias != null && dias > 7) partes.push(en ? `It's been ${dias} days since your last visit. Pick up at your own pace.` : `Faz ${dias} dias desde a sua última visita. Retome no seu ritmo.`);
  if (abertos > 0 || acerto != null) {
    const abriu = en ? `You've opened ${abertos} of ${total} modules` : `Você já abriu ${abertos} de ${total} módulos`;
    // Com 0% de acerto, o número só desanima: a frase seguinte já diz o que treinar.
    partes.push(acerto ? (en ? `${abriu} and you get ${acerto}% of the questions right.` : `${abriu} e acerta ${acerto}% das questões.`) : `${abriu}.`);
  } else {
    partes.push(en ? "Start with a short reading: after the first quiz, I can tell you what to focus on." : "Comece por uma leitura curta: depois do primeiro quiz, eu consigo dizer onde focar.");
  }
  const onde = fraca?.subject_nome ? `, ${en ? "in" : "em"} ${fraca.subject_nome}` : "";
  if (fraca) partes.push(en ? `What needs the most practice now is “${fraca.nome}”${onde}.` : `O que mais pede treino agora é “${fraca.nome}”${onde}.`);
  return partes.join(" ");
}

export const PerformanceCoach = ({ profile }: { profile: StudentProfile }) => {
  const { lang, t } = useLanguage();
  const { speak, stop, speaking, supported, visemeRef } = useSpeech();
  const toast = useToast();

  const localMessage = useMemo(() => buildCoachMessage(profile, lang), [profile, lang]);
  const [message, setMessage] = useState(localMessage);
  const [aiLoading, setAiLoading] = useState(false);
  const [fromAi, setFromAi] = useState(false);
  // Opções do seletor de avatar do card "Meu Desempenho": o mascote Explorador (2D,
  // sempre disponível) + os cientistas 3D (Einstein, Curie).
  const avatarOptions = [
    { id: "edubot", label: t("Explorador", "Explorer") },
    ...AVATAR_PERSONAS.map((p) => ({ id: p.id, label: p.variant === "einstein" ? "Einstein" : "Curie" })),
  ];

  // AV.1/AV.2 (Plano 3): personas são LIVRES (sem cadeado) e a escolha vem do
  // servidor (profile.estudante.persona) — funciona com a gamificação desligada.
  const [avatarId, setAvatarId] = useState<string>(() => profile.estudante.persona || "edubot");

  // Ao trocar de idioma (ou perfil), volta para o texto local
  useEffect(() => {
    setMessage(localMessage);
    setFromAi(false);
  }, [localMessage]);

  const askAi = async () => {
    setAiLoading(true);
    try {
      const { message: aiMsg } = await getCoachMessage(lang);
      if (aiMsg) {
        setMessage(aiMsg);
        setFromAi(true);
      } else {
        // Sem IA ligada (ou sem o consentimento), o botão precisa responder alguma coisa.
        toast.notify(t("Não há dica nova agora.", "There's no new tip right now."));
      }
    } catch {
      toast.error(t("Não deu para buscar uma dica agora. Tente de novo.", "Couldn't get a tip right now. Try again."));
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <section aria-label={t("Recado do tutor", "A note from your tutor")} className="card flex flex-col items-start gap-x-6 gap-y-4 p-6 sm:flex-row">
      {/* AV.3: mascote 2D ou cientista 3D (boca animada por visemas), com troca automática
          para o 2D se o WebGL falhar. */}
      <CompanionAvatar personaId={avatarId} speaking={speaking} visemeRef={visemeRef} size={96} estado={aiLoading ? "pensando" : "explicando"} />
      <div className="min-w-0 flex-1">
        <p aria-live="polite" className="max-w-[68ch] text-lg text-ink">{message}</p>
        {fromAi && <p className="mt-1 text-sm text-muted">{t("Escrito por IA com os seus números.", "Written by AI from your numbers.")}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex flex-wrap gap-2">
            {supported && (
              <button type="button" onClick={speaking ? stop : () => speak(message, lang, avatarId)} className="btn btn-gh btn-sm">
                {speaking ? <Pause size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
                {speaking ? t("Parar", "Stop") : t("Ouvir", "Listen")}
              </button>
            )}
            <button type="button" onClick={askAi} disabled={aiLoading} className="btn btn-gh btn-sm">
              {aiLoading ? t("Escrevendo…", "Writing…") : t("Pedir uma dica nova", "Get a new tip")}
            </button>
          </div>
          {/* Personagens livres (AV.1); a escolha fica no servidor (AV.2). */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span id="quem-fala" className="text-sm text-muted">{t("Quem fala com você", "Who talks to you")}</span>
            <div role="group" aria-labelledby="quem-fala" className="seg">
              {avatarOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={avatarId === opt.id}
                  onClick={() => {
                    setAvatarId(opt.id);
                    setPersona(opt.id);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

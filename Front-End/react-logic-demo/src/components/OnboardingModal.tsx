/*
U.5 — Boas-vindas no primeiro login: o que o aluno vai ver, em três passos com os
desenhos do próprio app (entrada/Cenas.tsx):
  1) matéria = montanha, o boneco é ele e cada módulo termina numa bandeira;
  2) "Quanto tempo você tem agora?" = rota;
  3) a mesma montanha por dentro = o que ele já sabe.

Acessível (U.7): role="dialog" + aria-modal, foco preso no modal, Esc fecha e o
foco volta ao documento; "Ouvir" lê o passo em voz alta quando há fala.
Uma flag em localStorage evita reexibir.
*/
import { Volume2, VolumeX } from "lucide-react";
import { Suspense, lazy, useRef, useState } from "react";
import { useSpeech } from "../hooks/useSpeech";
import { useLanguage } from "../i18n";
import { safeSet } from "../services/storage";
import { Modal } from "./entrada/Modal";
import "./entrada/entrada.css";

const DesenhoPasso = lazy(() => import("./entrada/Cenas").then((m) => ({ default: m.DesenhoPasso })));

export const ONBOARDING_FLAG = "edubot.onboarding.v1";

interface OnboardingModalProps {
  studentName?: string;
  /** Voz de "Ouvir". */
  persona?: string;
  onDone: () => void;
}

export const OnboardingModal = ({ studentName, persona = "edubot", onDone }: OnboardingModalProps) => {
  const { lang, t } = useLanguage();
  const { speak, stop, speaking, supported } = useSpeech();
  const [step, setStep] = useState(0);
  const avancarRef = useRef<HTMLButtonElement>(null);

  const first = (studentName || "").split(" ")[0];
  const steps = [
    {
      title: t("Cada matéria é uma montanha", "Each course is a mountain"),
      text: t(
        `${first ? `Oi, ${first}! ` : ""}O boneco mostra onde você parou, e cada módulo termina numa bandeira: tracejada quando falta, verde quando está completo.`,
        `${first ? `Hi, ${first}! ` : ""}The hiker shows where you left off, and each module ends at a flag: dashed while it's still ahead, green once it's complete.`
      )
    },
    {
      title: t("Quanto tempo você tem agora?", "How much time do you have right now?"),
      text: t(
        "Na página inicial, escolha o tempo e a Learnia monta uma rota com o que cabe nele, na ordem certa.",
        "On your home page, pick a time and Learnia builds a route with what fits, in the right order."
      )
    },
    {
      title: t("Veja o que você já sabe", "See what you already know"),
      text: t(
        "Cada camada da montanha é algo que você aprende. Ela engrossa quando você acerta no quiz. O tracejado é o que falta.",
        "Each layer of the mountain is something you learn. It gets thicker when you answer correctly. The dashed part is what's left."
      )
    }
  ];
  const current = steps[step];
  const isLast = step === steps.length - 1;

  const finish = () => {
    stop();
    safeSet("local", ONBOARDING_FLAG, "1");
    onDone();
  };
  const vai = (para: number) => {
    stop();
    setStep(para);
    // "Voltar" some no primeiro passo: o foco não pode sair do modal com ele.
    if (para === 0) avancarRef.current?.focus();
  };

  return (
    <Modal
      tituloId="onb-title"
      onEscape={finish}
      rodape={
        <div className="flex items-center gap-2">
          {!isLast && (
            <button type="button" onClick={finish} className="min-h-[44px] pr-3 text-ink underline underline-offset-4 hover:decoration-2">
              {t("Pular", "Skip")}
            </button>
          )}
          <span className="flex-1" />
          {step > 0 && (
            <button type="button" onClick={() => vai(step - 1)} className="btn btn-gh">
              {t("Voltar", "Back")}
            </button>
          )}
          <button ref={avancarRef} type="button" onClick={() => (isLast ? finish() : vai(step + 1))} className="btn btn-pri">
            {isLast ? t("Começar", "Get started") : t("Próximo", "Next")}
          </button>
        </div>
      }
    >
      <div className="boas-vindas-cena" aria-hidden="true">
        <Suspense fallback={null}>
          <DesenhoPasso passo={step} />
        </Suspense>
      </div>
      {/* AC.1: o passo atual é anunciado ao avançar (região viva atômica);
          o foco permanece no botão "Próximo" (bom para Enter repetido). */}
      <div aria-live="polite" aria-atomic="true" className="mt-5 min-h-[156px] sm:min-h-[102px]">
        <p className="k">{t(`Passo ${step + 1} de ${steps.length}`, `Step ${step + 1} of ${steps.length}`)}</p>
        <h1 id="onb-title" className="h-sec mt-1 text-ink">{current.title}</h1>
        <p className="mt-2 text-ink">{current.text}</p>
      </div>
      {supported && (
        <button
          type="button"
          onClick={() => (speaking ? stop() : speak(`${current.title}. ${current.text}`, lang, persona))}
          className="btn btn-gh btn-sm mt-3"
        >
          {speaking ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
          {speaking ? t("Parar", "Stop") : t("Ouvir", "Listen")}
        </button>
      )}
    </Modal>
  );
};

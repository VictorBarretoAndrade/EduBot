/*
D.5 — Modal de consentimento (LGPD) no primeiro login.

Explica as 3 finalidades antes de o aluno usar a plataforma. `tracking_pedagogico`
é base legal de execução de contrato educacional (informado, não opcional: aparece
sem caixa para marcar); `ia_sobre_dados` e `imagem_voz` são opt-in revogáveis. As
escolhas vão para POST /consents; uma flag em localStorage evita reexibir o modal.
O aluno pode revisar tudo depois em "Privacidade e dados".
*/
import { Check, LoaderCircle } from "lucide-react";
import { ReactNode, useState } from "react";
import { Consent, setConsent } from "../services/api";
import { useT } from "../i18n";
import { safeSet } from "../services/storage";
import { Modal } from "./entrada/Modal";

export const CONSENT_FLAG = "edubot.consent.v1";

interface ConsentModalProps {
  /** Professor ou coordenação: só o que é necessário; as opções de IA e imagem são do aluno. */
  equipe?: boolean;
  onDone: () => void;
}

const Opcional = ({ marcado, onMuda, titulo, children }: { marcado: boolean; onMuda: (v: boolean) => void; titulo: string; children: ReactNode }) => {
  const t = useT();
  return (
    <label className="grid cursor-pointer grid-cols-[20px_minmax(0,1fr)] gap-x-3 py-4">
      <input type="checkbox" className="mt-0.5 h-5 w-5 accent-ink" checked={marcado} onChange={(e) => onMuda(e.target.checked)} />
      <span>
        <span className="block font-semibold text-ink">{titulo}</span>
        <span className="mt-1 block text-sm text-muted">
          <span className="font-medium text-ink">{t("Opcional.", "Optional.")}</span> {children}
        </span>
      </span>
    </label>
  );
};

export const ConsentModal = ({ equipe = false, onDone }: ConsentModalProps) => {
  const t = useT();
  const [ia, setIa] = useState(false);
  const [imagem, setImagem] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      // Grava as 3 finalidades (tracking é sempre concedido no backend).
      const choices: [Consent["purpose"], boolean][] = [
        ["tracking_pedagogico", true],
        ["ia_sobre_dados", ia],
        ["imagem_voz", imagem]
      ];
      for (const [purpose, granted] of choices) {
        await setConsent(purpose, granted);
      }
    } catch {
      /* best-effort: mesmo se falhar a gravação, não travamos o aluno na porta */
    } finally {
      safeSet("local", CONSENT_FLAG, "1");
      setSaving(false);
      onDone();
    }
  };

  // AC.1 (Plano 4): consentimento é BLOQUEANTE: sem onEscape, Esc não fecha.
  return (
    <Modal
      tituloId="consent-title"
      rodape={
        <button type="button" onClick={save} disabled={saving} aria-busy={saving} className="btn btn-pri w-full">
          {saving && <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />}
          {t("Salvar e continuar", "Save and continue")}
        </button>
      }
    >
      <h1 id="consent-title" className="h-sec text-ink">{t("Privacidade e seus dados", "Privacy and your data")}</h1>
      <p className="mt-2 text-ink">
        {equipe
          ? t(
              "Para você acompanhar suas turmas, a plataforma trata alguns dados. Você pode rever isso quando quiser em “Privacidade e dados”, no menu da sua conta.",
              "To help you follow your classes, the platform processes some data. You can review this anytime under “Privacy & data” in your account menu."
            )
          : t(
              "Para personalizar seus estudos, a plataforma trata alguns dados. Você decide o que é opcional e pode mudar quando quiser em “Privacidade e dados”, no menu da sua conta.",
              "To personalize your studies, the platform processes some data. You decide what is optional and can change it anytime under “Privacy & data” in your account menu."
            )}
      </p>

      <div className="mt-4 divide-y divide-line border-t border-line">
        <div className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3 py-4">
          <Check size={20} strokeWidth={2.4} className="mt-0.5 text-ink" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">{equipe ? t("Seu uso da plataforma", "Your use of the platform") : t("Acompanhamento pedagógico", "Learning progress tracking")}</p>
            <p className="mt-1 text-sm text-muted">
              <span className="font-medium text-ink">{t("Necessário.", "Required.")}</span>{" "}
              {equipe
                ? t(
                    "Registramos seus acessos e o que você decide sobre alertas, recados e módulos, para que cada ação tenha um responsável.",
                    "We record your sign-ins and what you decide on alerts, messages, and modules, so every action has an owner."
                  )
                : t(
                    "Registramos o que você lê, assiste e responde, e por quanto tempo, para orientar seus estudos. Seu professor vê esses dados. É a base do serviço educacional.",
                    "We record what you read, watch, and answer, and for how long, to guide your studies. Your teacher can see this data. It is essential for the educational service."
                  )}
            </p>
          </div>
        </div>

        {!equipe && (
          <>
            <Opcional marcado={ia} onMuda={setIa} titulo={t("IA sobre os seus dados", "AI-powered personalization")}>
              {t(
                "Permitir que a Learnia use IA sobre o seu histórico e guarde o texto das suas perguntas ao tutor.",
                "Allow Learnia to use AI on your study history and save the questions you ask in chat."
              )}
            </Opcional>

            <Opcional marcado={imagem} onMuda={setImagem} titulo={t("Voz natural", "Natural voice")}>
              {t(
                "Ouvir o tutor com uma voz mais natural, criada na nuvem a partir do texto dele. Desligado, a voz é a do seu aparelho.",
                "Hear the tutor in a more natural voice, generated in the cloud from its text. When off, your device's own voice is used."
              )}
            </Opcional>
          </>
        )}
      </div>
    </Modal>
  );
};

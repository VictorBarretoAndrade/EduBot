/*
D.5 — "Meus dados" (LGPD). Os direitos do titular numa só página: consentimentos
com chave liga/desliga (o acompanhamento pedagógico é execução de contrato, então
aparece sem chave, como sempre ligado), cópia do perfil em JSON e pedido de
exclusão (que vira um alerta para o admin; a exclusão efetiva é manual na v1).
*/
import { FileDown, LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Consent, StudentProfile, getConsents, requestDataDeletion, setConsent } from "../services/api";
import { useT } from "../i18n";
import { RelevoLoader } from "./brand/RelevoLoader";
import { Aviso } from "./entrada/Aviso";
import "./myData.css";

interface MyDataPanelProps {
  profile: StudentProfile;
}

const PURPOSE_LABEL: Record<Consent["purpose"], { pt: string; en: string; desc_pt: string; desc_en: string }> = {
  tracking_pedagogico: {
    pt: "Acompanhamento pedagógico",
    en: "Learning progress tracking",
    desc_pt: "Registra o que você lê, assiste e responde, e por quanto tempo, para orientar seus estudos. Seu professor vê esses dados, e você os vê em “Meu progresso”. É a base do serviço: informado, não opcional.",
    desc_en: "Records what you read, watch, and answer, and for how long, to guide your studies. Your teacher can see this data, and you can see it under “My progress”. Essential for the service: required, not optional."
  },
  ia_sobre_dados: {
    pt: "IA sobre os seus dados",
    en: "AI-powered personalization",
    desc_pt: "Permite que a Learnia use IA sobre o seu histórico e guarde o texto das perguntas ao tutor.",
    desc_en: "Allows Learnia to use AI on your study history and save the questions you ask in chat."
  },
  imagem_voz: {
    pt: "Voz natural",
    en: "Natural voice",
    desc_pt: "Ouvir o tutor com uma voz mais natural, criada na nuvem a partir do texto dele. Desligado, a voz é a do seu aparelho.",
    desc_en: "Hear the tutor in a more natural voice, generated in the cloud from its text. When off, your device's own voice is used."
  },
  ranking_turma: {
    pt: "Ranking da turma",
    en: "Class leaderboard",
    desc_pt: "Mostra você no ranking da turma com o seu apelido.",
    desc_en: "Shows you on the class leaderboard with your nickname."
  }
};

// Defesa: uma finalidade nova no backend não pode derrubar o painel inteiro.
// Sem rótulo mapeado, cai num rótulo genérico (a própria chave) em vez de crashar.
const labelFor = (purpose: string) =>
  PURPOSE_LABEL[purpose as Consent["purpose"]] ?? { pt: purpose, en: purpose, desc_pt: "", desc_en: "" };

export const MyDataPanel = ({ profile }: MyDataPanelProps) => {
  const t = useT();
  const [consents, setConsents] = useState<Consent[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [consentError, setConsentError] = useState<"load" | Consent["purpose"] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);
  // O pedido chega à coordenação e não tem "desfazer": confirma antes de enviar.
  const [confirmando, setConfirmando] = useState(false);
  const confirmarRef = useRef<HTMLButtonElement>(null);
  const pedirRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    getConsents()
      .then((r) => {
        setConsentError(null);
        setConsents(r.consents);
        // Pedido feito em outra visita e ainda não atendido.
        if (r.exclusao_pendente) setDeleteStatus("pendente");
      })
      .catch(() => {
        setConsents([]);
        setConsentError("load");
      });
  }, []);

  useEffect(() => {
    if (confirmando) confirmarRef.current?.focus();
  }, [confirmando]);

  const toggle = async (purpose: Consent["purpose"], granted: boolean) => {
    setSaving(purpose);
    setConsentError(null);
    try {
      const r = await setConsent(purpose, granted);
      setConsents(r.consents);
    } catch {
      setConsentError(purpose);
    } finally {
      setSaving(null);
    }
  };

  const exportProfile = () => {
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `perfil-${profile.estudante.ra}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const askDeletion = async () => {
    setDeleting(true);
    try {
      const r = await requestDataDeletion();
      setDeleteStatus(r.status);
    } catch {
      setDeleteStatus("erro");
    } finally {
      setDeleting(false);
      setConfirmando(false);
      requestAnimationFrame(() => pedirRef.current?.focus());
    }
  };

  return (
    <div className="mt-10 space-y-10">
      <section aria-labelledby="permissoes-titulo">
        <h2 id="permissoes-titulo" className="h-sec text-ink">{t("O que você permite", "What you allow")}</h2>
        {consentError === "load" && (
          <Aviso className="mt-3">
            {t("Não foi possível carregar suas preferências. Recarregue a página.", "Couldn't load your preferences. Reload the page.")}
          </Aviso>
        )}
        {consents === null && <RelevoLoader className="py-6" />}
        <ul className="mt-2 divide-y divide-line">
          {(consents ?? []).map((c) => {
            const label = labelFor(c.purpose);
            const titleId = `consent-title-${c.purpose}`;
            const texto = (
              <span className="min-w-0 flex-1">
                <span id={titleId} className="block font-semibold text-ink">{t(label.pt, label.en)}</span>
                <span className="mt-1 block text-sm text-muted">{t(label.desc_pt, label.desc_en)}</span>
              </span>
            );
            return (
              <li key={c.purpose}>
                {c.opt_in ? (
                  <label className="flex min-h-[44px] cursor-pointer items-start justify-between gap-4 py-4">
                    {texto}
                    <span className="relative flex shrink-0 items-center gap-2.5">
                      <span className="hidden text-sm text-muted sm:inline" aria-hidden="true">{c.granted ? t("Ligado", "On") : t("Desligado", "Off")}</span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-checked={c.granted}
                        aria-labelledby={titleId}
                        className="peer sr-only"
                        checked={c.granted}
                        disabled={saving === c.purpose}
                        onChange={(e) => toggle(c.purpose, e.target.checked)}
                      />
                      <span className="chave" aria-hidden="true" />
                    </span>
                  </label>
                ) : (
                  <div className="flex items-start justify-between gap-4 py-4">
                    {texto}
                    <span className="shrink-0 text-sm text-muted">{t("Sempre ligado", "Always on")}</span>
                  </div>
                )}
                {consentError === c.purpose && (
                  <Aviso className="pb-4">{t("Não foi possível mudar agora. Tente de novo.", "Couldn't change it right now. Please try again.")}</Aviso>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="copia-titulo">
        <h2 id="copia-titulo" className="h-sec text-ink">{t("Seus dados", "Your data")}</h2>
        <ul className="mt-2 divide-y divide-line">
          <li className="flex flex-col items-start justify-between gap-3 py-4 sm:flex-row sm:items-center">
            <p className="text-ink">{t("Baixe um arquivo JSON com o seu perfil de estudo.", "Download a JSON file with your study profile.")}</p>
            <button type="button" onClick={exportProfile} className="btn btn-gh w-full shrink-0 sm:w-auto">
              <FileDown size={18} aria-hidden="true" />
              {t("Baixar meus dados", "Download my data")}
            </button>
          </li>
          <li className="py-4">
            <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
              <p className="text-ink" role="status">
                {deleteStatus === "pendente"
                  ? t("Pedido de exclusão enviado. A coordenação vai tratar dele.", "Deletion request sent. Your coordinators will handle it.")
                  : confirmando
                    ? t("Pedir a exclusão de todos os seus dados de estudo?", "Request deletion of all your study data?")
                    : t("Peça a exclusão dos seus dados. A coordenação recebe o pedido.", "Request deletion of your data. Your coordinators get the request.")}
              </p>
              {deleteStatus !== "pendente" &&
                (confirmando ? (
                  <span className="flex w-full shrink-0 gap-2 sm:w-auto">
                    <button type="button" onClick={() => { setConfirmando(false); requestAnimationFrame(() => pedirRef.current?.focus()); }} disabled={deleting} className="btn btn-gh flex-1 sm:flex-none">
                      {t("Cancelar", "Cancel")}
                    </button>
                    <button ref={confirmarRef} type="button" onClick={askDeletion} disabled={deleting} aria-busy={deleting} className="btn btn-pri flex-1 sm:flex-none">
                      {deleting && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
                      {t("Enviar pedido", "Send request")}
                    </button>
                  </span>
                ) : (
                  <button ref={pedirRef} type="button" onClick={() => { setDeleteStatus(null); setConfirmando(true); }} className="btn btn-gh w-full shrink-0 sm:w-auto">
                    <Trash2 size={18} aria-hidden="true" />
                    {t("Pedir exclusão", "Request deletion")}
                  </button>
                ))}
            </div>
            {deleteStatus === "erro" && (
              <Aviso className="mt-3">{t("Não foi possível enviar agora. Tente de novo.", "Couldn't send it right now. Please try again.")}</Aviso>
            )}
          </li>
        </ul>
      </section>
    </div>
  );
};

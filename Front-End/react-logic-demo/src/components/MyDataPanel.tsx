/*
D.5 — "Meus dados" (LGPD). Consolida os direitos do titular numa só caixa, no
tema do app: consentimentos com toggle (tracking pedagógico é informado/execução
de contrato, então fica travado como concedido), exportação do perfil em JSON e
solicitação de exclusão (que vira um alerta para o admin — exclusão efetiva é
manual na v1).
*/
import { FileDown, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Consent, StudentProfile, getConsents, requestDataDeletion, setConsent } from "../services/api";
import { useT } from "../i18n";
import { RelevoLoader } from "./brand/RelevoLoader";

interface MyDataPanelProps {
  profile: StudentProfile;
}

const PURPOSE_LABEL: Record<Consent["purpose"], { pt: string; en: string; desc_pt: string; desc_en: string }> = {
  tracking_pedagogico: {
    pt: "Acompanhamento pedagógico",
    en: "Learning progress tracking",
    desc_pt: "Registrar seu consumo de recursos e desempenho para orientar seus estudos. Base do serviço — informado, não opcional.",
    desc_en: "Tracks your progress and performance to guide your studies. Essential for the service — required, not optional."
  },
  ia_sobre_dados: {
    pt: "IA sobre os seus dados",
    en: "AI-powered personalization",
    desc_pt: "Permitir que a Learnia use IA sobre o seu histórico e guarde o texto das perguntas ao tutor. Opcional e revogável.",
    desc_en: "Allow Learnia to use AI on your study history and save the questions you ask in chat. Optional and revocable."
  },
  imagem_voz: {
    pt: "Imagem e voz",
    en: "Image and voice",
    desc_pt: "Permitir a virtualização de personagem com a sua imagem/voz. Opcional e revogável.",
    desc_en: "Allow creating a custom avatar with your image and voice. Optional and revocable."
  },
  ranking_turma: {
    pt: "Ranking da turma",
    en: "Class leaderboard",
    desc_pt: "Aparecer no ranking da turma com o seu apelido. Opcional e revogável.",
    desc_en: "Appear on the class leaderboard with your nickname. Optional and revocable."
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
  const [consentError, setConsentError] = useState<"load" | "toggle" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);

  useEffect(() => {
    getConsents()
      .then((r) => {
        setConsentError(null);
        setConsents(r.consents);
      })
      .catch(() => {
        setConsents([]);
        setConsentError("load");
      });
  }, []);

  const toggle = async (purpose: Consent["purpose"], granted: boolean) => {
    setSaving(purpose);
    setConsentError(null);
    try {
      const r = await setConsent(purpose, granted);
      setConsents(r.consents);
    } catch {
      setConsentError("toggle");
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
    }
  };

  return (
    <div className="card p-6">
      <h2 className="lab">
        <span>{t("Meus dados", "My data")}</span>
      </h2>
      <p className="mt-2 text-sm text-muted">
        {t("Controle como seus dados são usados (LGPD).", "Control how your data is used (GDPR/LGPD).")}
      </p>

      {consentError && (
        <p role="alert" className="mt-4 border-l-2 border-trail py-2 pl-4 text-sm font-semibold text-trail-text">
          {consentError === "load"
            ? t("Não foi possível carregar suas preferências de consentimento.", "Couldn't load your consent preferences.")
            : t("Não foi possível atualizar sua preferência de consentimento.", "Couldn't update your consent preference.")}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {(consents ?? []).map((c) => {
          const label = labelFor(c.purpose);
          const titleId = `consent-title-${c.purpose}`;
          return (
            <div key={c.purpose} className="rounded border border-line p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div id={titleId} className="font-semibold text-ink">{t(label.pt, label.en)}</div>
                  <p className="mt-1 text-xs text-muted">{t(label.desc_pt, label.desc_en)}</p>
                </div>
                <label className="relative inline-flex shrink-0 cursor-pointer items-center">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={c.granted}
                    aria-labelledby={titleId}
                    className="peer sr-only"
                    checked={c.granted}
                    disabled={!c.opt_in || saving === c.purpose}
                    onChange={(e) => toggle(c.purpose, e.target.checked)}
                  />
                  <div className="h-6 w-11 rounded-full bg-surface-2 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-surface after:transition-all peer-checked:bg-ink peer-checked:after:translate-x-5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-trail peer-disabled:opacity-60" />
                </label>
              </div>
              {!c.opt_in && (
                <p className="k mt-2 text-muted">
                  {t("Necessário para o serviço", "Required for the service")}
                </p>
              )}
            </div>
          );
        })}
        {consents === null && (
          <div className="flex justify-center py-4"><RelevoLoader size={32} /></div>
        )}
      </div>

      <div className="mt-5 grid gap-3">
        <button
          onClick={exportProfile}
          className="flex h-11 w-full items-center justify-center gap-2 rounded bg-ink font-semibold text-on-ink"
        >
          <FileDown size={18} />
          {t("Exportar meus dados (JSON)", "Export my data (JSON)")}
        </button>
        <button
          onClick={askDeletion}
          disabled={deleting || deleteStatus === "pendente"}
          className="flex h-11 w-full items-center justify-center gap-2 rounded border border-trail/40 font-semibold text-trail-text disabled:opacity-60"
        >
          <Trash2 size={18} />
          {deleteStatus === "pendente"
            ? t("Solicitação de exclusão enviada", "Deletion request sent")
            : t("Solicitar exclusão dos dados", "Request data deletion")}
        </button>
        {deleteStatus === "erro" && (
          <p className="text-sm font-semibold text-trail-text">{t("Não foi possível enviar agora.", "Couldn't send right now.")}</p>
        )}
      </div>
    </div>
  );
};

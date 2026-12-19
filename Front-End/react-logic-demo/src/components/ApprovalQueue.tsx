/*
B.5 — "Ações propostas pelo Engage-Agent". A fila de aprovação do tutor: ações de tier
alto (alertas de severidade alta, mensagens propostas ao aluno) que o agente NÃO
executa sozinho. O tutor aprova (executa a ação — ex.: intervenção assinada "do
seu tutor") ou rejeita. Nada chega ao aluno sem aprovação.
*/
import { CheckCircle2, Inbox, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { QueueItem, TutorScope, approveQueueItem, getTutorQueue, rejectQueueItem } from "../services/api";
import { useToast } from "./ui/Toast";
import { useLanguage, useT } from "../i18n";
import { noticeTypeLabel } from "../services/labels";
import { RelevoLoader } from "./brand/RelevoLoader";

export const ApprovalQueue = ({ scope }: { scope?: TutorScope }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [fila, setFila] = useState<QueueItem[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const toast = useToast();

  const scopeClassId = scope?.classId;
  const scopeSubjectId = scope?.subjectId;

  useEffect(() => {
    let active = true;
    const currentScope =
      scopeClassId != null && scopeSubjectId != null
        ? { classId: scopeClassId, subjectId: scopeSubjectId }
        : undefined;
    setFila(null);
    getTutorQueue(currentScope)
      .then((r) => {
        if (active) setFila(r.fila);
      })
      .catch(() => {
        if (active) setFila([]);
      });
    return () => {
      active = false;
    };
  }, [scopeClassId, scopeSubjectId, lang]);

  const act = async (item: QueueItem, approve: boolean) => {
    setBusy(item.alert_id);
    try {
      await (approve ? approveQueueItem : rejectQueueItem)(item.alert_id);
      setFila((cur) => (cur ?? []).filter((i) => i.alert_id !== item.alert_id));
      toast.success(approve ? t("Ação aprovada e executada.", "Action approved and executed.")
                            : t("Ação rejeitada.", "Action rejected."));
    } catch {
      toast.error(t("Não foi possível concluir.", "Couldn't complete."));
    } finally {
      setBusy(null);
    }
  };

  if (fila !== null && fila.length === 0) return null; // nada pendente: não ocupa espaço

  return (
    <div className="card p-6">
      <div className="flex items-center gap-2">
        <Inbox size={20} className="text-ink" aria-hidden="true" />
        <h2 className="lab">{t("Aguardando sua aprovação", "Awaiting your approval")}</h2>
        {fila && <span className="rounded-sm bg-ink px-2 py-0.5 text-xs font-bold text-on-ink">{fila.length}</span>}
      </div>
      <p className="mt-1 text-sm text-muted">
        {t("O agente propôs estas ações de maior impacto — nada é enviado ao aluno sem a sua aprovação.",
           "The agent proposed these higher-impact actions — nothing reaches the student without your approval.")}
      </p>

      {fila === null ? (
        <div className="flex justify-center py-6"><RelevoLoader size={32} /></div>
      ) : (
        <ul className="mt-4 space-y-3">
          {fila.map((item) => (
            <li key={item.alert_id} className="card p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-ink">{item.aluno}</span>
                <span className="rounded bg-surface-2 px-2 py-0.5 text-xs font-semibold text-muted">{noticeTypeLabel(item.type, lang)}</span>
              </div>
              {item.proposed_action?.mensagem_aluno ? (
                <p className="mt-2 rounded bg-bg p-3 text-sm text-ink">
                  “{item.proposed_action.mensagem_aluno}”
                </p>
              ) : (
                <p className="mt-2 text-sm text-ink">{item.message}</p>
              )}
              {item.proposed_action?.justificativa && (
                <p className="mt-2 text-xs text-muted">
                  <strong>{t("Justificativa:", "Rationale:")}</strong> {item.proposed_action.justificativa}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  onClick={() => act(item, true)}
                  disabled={busy === item.alert_id}
                  className="flex h-10 items-center gap-2 rounded bg-mata px-4 text-sm font-bold text-on-ink disabled:bg-line"
                >
                  <CheckCircle2 size={16} aria-hidden="true" /> {t("Aprovar", "Approve")}
                </button>
                <button
                  onClick={() => act(item, false)}
                  disabled={busy === item.alert_id}
                  className="flex h-10 items-center gap-2 rounded border border-trail/40 px-4 text-sm font-bold text-trail-text disabled:opacity-60"
                >
                  <XCircle size={16} aria-hidden="true" /> {t("Rejeitar", "Reject")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

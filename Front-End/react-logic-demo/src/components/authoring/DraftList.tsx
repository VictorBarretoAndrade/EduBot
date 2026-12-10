import { CheckCircle2, ExternalLink, FileText, LoaderCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import {
  AuthoringSubject,
  DraftSummary,
  deleteAuthoringDraft,
  listAuthoringDrafts,
  parseAuthoringError
} from "../../services/authoring";
import { useToast } from "../ui/Toast";

interface DraftListProps {
  subjects: AuthoringSubject[];
  onStartNew: () => void;
  onOpenDraft: (draftId: number) => void;
}

export const DraftList = ({ subjects, onStartNew, onOpenDraft }: DraftListProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const toast = useToast();
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const list = await listAuthoringDrafts();
      setDrafts(list.filter((item) => item.status !== "descartado"));
    } catch (err) {
      const parsed = parseAuthoringError(err, t);
      setLoadError(parsed.message);
      setDrafts([]);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const subjectLabel = (subjectId: number): string => {
    const found = subjects.find((s) => s.subject_id === subjectId);
    if (!found) return t(`Matéria #${subjectId}`, `Course #${subjectId}`);
    return lang === "en" && found.name_en ? found.name_en : found.name;
  };

  const handleDelete = async (draftId: number) => {
    setDeletingId(draftId);
    try {
      await deleteAuthoringDraft(draftId);
      setDrafts((curr) => (curr ?? []).filter((d) => d.draft_id !== draftId));
      toast.success(t("Rascunho descartado.", "Draft discarded."));
    } catch (err) {
      const parsed = parseAuthoringError(err, t);
      toast.error(parsed.message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section aria-labelledby="authoring-list-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-line bg-white p-6 shadow-soft">
        <div>
          <div className="flex items-center gap-2 text-brand">
            <Sparkles size={22} aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wider">
              {t("Autoria assistida · Engage-Agent", "Assisted authoring · Engage-Agent")}
            </span>
          </div>
          <h1 id="authoring-list-heading" className="mt-1 text-2xl font-bold text-ink">
            {t("Criar OVA com IA", "Create module with AI")}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {t(
              "Transforme o plano de uma aula em um módulo completo com resumo, questões e materiais reais revisados por você.",
              "Turn a single lesson plan into a complete module with summary, questions, and real resources reviewed by you."
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="flex h-11 items-center gap-2 rounded-[8px] bg-brand px-5 text-sm font-bold text-white transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          <Plus size={18} aria-hidden="true" />
          {t("Novo OVA", "New module")}
        </button>
      </div>

      {loadError && (
        <div role="alert" className="rounded-[8px] border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {loadError}
        </div>
      )}

      <div className="rounded-[8px] border border-line bg-white p-6 shadow-soft">
        <h2 className="text-lg font-bold text-ink">
          {t("Seus rascunhos", "Your drafts")}
        </h2>

        {drafts === null ? (
          <div className="flex items-center justify-center gap-3 py-10 text-muted">
            <LoaderCircle className="animate-spin text-brand" size={22} aria-hidden="true" />
            <span>{t("Carregando rascunhos...", "Loading drafts...")}</span>
          </div>
        ) : drafts.length === 0 ? (
          <div className="mt-4 rounded-[8px] border border-dashed border-line bg-slate-50 p-8 text-center">
            <p className="text-sm text-muted">
              {t(
                "Nenhum rascunho encontrado. Clique em “Novo OVA” para iniciar a partir de um plano de aula.",
                "No drafts found. Click “New module” to start from a lesson plan."
              )}
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {drafts.map((item) => {
              const title =
                item.plan?.title ||
                item.title ||
                t(`Rascunho #${item.draft_id}`, `Draft #${item.draft_id}`);
              const isPublished = item.status === "publicado" || item.published_ova_id != null;
              const isDeleting = deletingId === item.draft_id;
              const dateText = item.lesson_date || item.plan?.lesson_date;

              return (
                <li
                  key={item.draft_id}
                  className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-2 last:pb-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-ink">{title}</span>
                      {isPublished ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                          <CheckCircle2 size={13} aria-hidden="true" />
                          {t("Publicado", "Published")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                          <FileText size={13} aria-hidden="true" />
                          {t("Rascunho", "Draft")}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted">
                      <span>{subjectLabel(item.subject_id)}</span>
                      {dateText && (
                        <span>
                          · {t("Aula:", "Lesson:")} {dateText}
                        </span>
                      )}
                      <span>· #{item.draft_id}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.published_ova_id != null && (
                      <a
                        href={`#/modulo/${item.published_ova_id}`}
                        className="inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-line bg-white px-3.5 text-sm font-semibold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        <ExternalLink size={15} aria-hidden="true" />
                        {t("Ver módulo", "View module")}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDraft(item.draft_id)}
                      disabled={isDeleting}
                      className="inline-flex h-10 items-center gap-2 rounded-[8px] bg-indigo-50 px-4 text-sm font-bold text-indigo-800 transition hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                    >
                      {t("Continuar", "Continue")}
                    </button>
                    {!isPublished && (
                      <button
                        type="button"
                        onClick={() => handleDelete(item.draft_id)}
                        disabled={isDeleting}
                        aria-busy={isDeleting}
                        aria-label={t(`Descartar rascunho ${title}`, `Discard draft ${title}`)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50"
                      >
                        {isDeleting ? (
                          <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 size={15} aria-hidden="true" />
                        )}
                        {t("Descartar", "Discard")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};

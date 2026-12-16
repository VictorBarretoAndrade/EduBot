import { CheckCircle2, ExternalLink, FileText, Layers, LoaderCircle, Plus, Sparkles, Trash2 } from "lucide-react";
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
  onStartBatch?: () => void;
  onOpenDraft: (draftId: number) => void;
}

export const DraftList = ({ subjects, onStartNew, onStartBatch, onOpenDraft }: DraftListProps) => {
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
      <div className="card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <div className="k flex items-center gap-2">
            <Sparkles size={16} aria-hidden="true" />
            <span>
              {t("Autoria assistida · Learnia", "Assisted authoring · Learnia")}
            </span>
          </div>
          <h1 id="authoring-list-heading" className="h-display mt-1.5 text-ink">
            {t("Criar OVA com IA", "Create module with AI")}
          </h1>
          <p className="mt-2 max-w-[65ch] text-sm text-muted">
            {t(
              "Transforme o plano de uma aula em um módulo completo com resumo, questões e materiais reais revisados por você.",
              "Turn a single lesson plan into a complete module with summary, questions, and real resources reviewed by you."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onStartBatch && (
            <button
              type="button"
              onClick={onStartBatch}
              className="btn btn-gh"
            >
              <Layers size={18} aria-hidden="true" />
              {t("Vários módulos a partir de um material", "Multiple modules from material")}
            </button>
          )}
          <button
            type="button"
            onClick={onStartNew}
            className="btn btn-acc"
          >
            <Plus size={18} aria-hidden="true" />
            {t("Novo OVA", "New module")}
          </button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="border-l-2 border-trail py-2 pl-4 text-sm text-trail-text">
          {loadError}
        </div>
      )}

      <div className="card p-6">
        <h2 className="h-sec text-ink">
          {t("Seus rascunhos", "Your drafts")}
        </h2>

        {drafts === null ? (
          <div className="flex items-center justify-center gap-3 py-10 text-muted">
            <LoaderCircle className="animate-spin text-trail-text" size={22} aria-hidden="true" />
            <span>{t("Carregando rascunhos...", "Loading drafts...")}</span>
          </div>
        ) : drafts.length === 0 ? (
          <div className="mt-4 rounded border border-dashed border-line-strong bg-surface-2 p-8 text-center">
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
                      <span className="font-semibold text-ink">{title}</span>
                      {isPublished ? (
                        <span className="tag tag-ok">
                          <CheckCircle2 size={13} aria-hidden="true" />
                          {t("Publicado", "Published")}
                        </span>
                      ) : (
                        <span className="tag tag-mid">
                          <FileText size={13} aria-hidden="true" />
                          {t("Rascunho", "Draft")}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted">
                      <span>{subjectLabel(item.subject_id)}</span>
                      {dateText && (
                        <span className="num">
                          · {t("Aula:", "Lesson:")} {dateText}
                        </span>
                      )}
                      <span className="num">· #{item.draft_id}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.published_ova_id != null && (
                      <a
                        href={`#/modulo/${item.published_ova_id}`}
                        className="btn btn-gh btn-sm"
                      >
                        <ExternalLink size={15} aria-hidden="true" />
                        {t("Ver módulo", "View module")}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDraft(item.draft_id)}
                      disabled={isDeleting}
                      className="btn btn-pri btn-sm"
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
                        className="btn btn-gh btn-sm text-trail-text hover:border-trail"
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

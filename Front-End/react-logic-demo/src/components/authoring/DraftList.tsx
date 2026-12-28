import { Layers, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import {
  AuthoringSubject,
  DraftSummary,
  deleteAuthoringDraft,
  listAuthoringDrafts,
  parseAuthoringError
} from "../../services/authoring";
import { formatDate } from "../../services/format";
import { RelevoLoader } from "../brand/RelevoLoader";
import { Aviso } from "../entrada/Aviso";
import { BandeiraMini } from "../ui/Relevo";
import { useToast } from "../ui/Toast";
import { Botao, iconeBtn } from "./pecas";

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
  // Apagar não tem volta: a linha pede confirmação antes.
  const [confirmId, setConfirmId] = useState<number | null>(null);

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
    if (!found) return t("Matéria", "Course");
    return lang === "en" && found.name_en ? found.name_en : found.name;
  };

  const handleDelete = async (draftId: number) => {
    setDeletingId(draftId);
    try {
      await deleteAuthoringDraft(draftId);
      setDrafts((curr) => (curr ?? []).filter((d) => d.draft_id !== draftId));
      toast.success(t("Rascunho apagado.", "Draft deleted."));
    } catch (err) {
      const parsed = parseAuthoringError(err, t);
      toast.error(parsed.message);
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  };

  return (
    <section aria-labelledby="authoring-list-heading" className="max-w-[860px]">
      <h1 id="authoring-list-heading" className="h-display text-ink">
        {t("Criar módulo com IA", "Create module with AI")}
      </h1>
      <p className="mt-2 max-w-[65ch] text-ink">
        {t(
          "Você descreve a aula e a IA escreve a leitura, as questões do quiz e sugere vídeos. Nada chega aos alunos antes de você revisar e publicar.",
          "You describe the lesson, and the AI writes the reading and the quiz questions and suggests videos. Nothing reaches students until you review and publish it."
        )}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" data-guia="novo-modulo" onClick={onStartNew} className="btn btn-acc w-full sm:w-auto">
          <Plus size={18} aria-hidden="true" />
          {t("Novo módulo", "New module")}
        </button>
        {onStartBatch && (
          <button type="button" onClick={onStartBatch} className="btn btn-gh w-full sm:w-auto">
            <Layers size={18} aria-hidden="true" />
            {t("Vários módulos de um material", "Several modules from one document")}
          </button>
        )}
      </div>

      <h2 className="h-sec mt-10 text-ink">{t("Seus módulos", "Your modules")}</h2>
      {loadError && <Aviso className="mt-3">{loadError}</Aviso>}
      {drafts === null ? (
        <RelevoLoader className="py-8" />
      ) : drafts.length === 0 ? (
        !loadError && (
          <p className="mt-2 text-muted">
            {t("Você ainda não criou nenhum. Tenha o plano da aula em mãos e comece por “Novo módulo”.",
               "You haven't created any yet. Have your lesson plan at hand and start with “New module”.")}
          </p>
        )
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {drafts.map((item) => {
            const title = item.plan?.title || item.title || t("Módulo sem título", "Untitled module");
            const isPublished = item.status === "publicado" || item.published_ova_id != null;
            const isDeleting = deletingId === item.draft_id;
            const dateText = item.lesson_date || item.plan?.lesson_date;
            const confirmando = confirmId === item.draft_id;

            return (
              <li key={item.draft_id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="min-w-0">
                  <div className="flex items-start gap-2.5">
                    <BandeiraMini estado={isPublished ? "feita" : "falta"} className="mt-px h-5 w-5" />
                    <span className="min-w-0 font-semibold text-ink">{title}</span>
                  </div>
                  <p className="mt-0.5 pl-[30px] text-sm text-muted">
                    {[
                      isPublished ? t("Publicado", "Published") : t("Rascunho", "Draft"),
                      subjectLabel(item.subject_id),
                      dateText && t(`aula em ${formatDate(dateText, lang)}`, `lesson on ${formatDate(dateText, lang)}`)
                    ].filter(Boolean).join(" · ")}
                  </p>
                </div>

                {confirmando ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-[30px] sm:pl-0">
                    <span className="mr-1 text-ink">{t("Apagar este rascunho?", "Delete this draft?")}</span>
                    <button type="button" onClick={() => setConfirmId(null)} disabled={isDeleting} className="btn btn-gh btn-sm">
                      {t("Cancelar", "Cancel")}
                    </button>
                    <Botao autoFocus espera={isDeleting} disabled={isDeleting} onClick={() => handleDelete(item.draft_id)} className="btn-pri btn-sm">
                      {t("Apagar", "Delete")}
                    </Botao>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-2 pl-[30px] sm:pl-0">
                    {!isPublished && (
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.draft_id)}
                        aria-label={t(`Apagar o rascunho ${title}`, `Delete the draft ${title}`)}
                        className={`${iconeBtn} order-last sm:order-none`}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" onClick={() => onOpenDraft(item.draft_id)} className="btn btn-gh">
                      {isPublished ? t("Ver a criação", "View authoring") : t("Continuar", "Continue")}
                      <span className="sr-only">: {title}</span>
                    </button>
                    {item.published_ova_id != null && (
                      <a href={`#/modulo/${item.published_ova_id}`} className="btn btn-gh">
                        {t("Abrir o módulo", "Open module")}
                        <span className="sr-only">: {title}</span>
                      </a>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

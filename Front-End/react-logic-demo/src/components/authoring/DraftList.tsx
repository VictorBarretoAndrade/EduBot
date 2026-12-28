import { Copy, EyeOff, Eye, Layers, Plus, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import {
  AuthoringSubject,
  DraftSummary,
  deleteAuthoringDraft,
  duplicateAuthoringDraft,
  listAuthoringDrafts,
  parseAuthoringError,
  reopenAuthoringDraft,
  setAuthoringOnAir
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
  /** Um módulo saiu do ar ou voltou: quem lista as matérias precisa recarregar. */
  onChanged?: () => Promise<void> | void;
}

export const DraftList = ({ subjects, onStartNew, onStartBatch, onOpenDraft, onChanged }: DraftListProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const toast = useToast();
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  // Apagar não tem volta e retirar do ar afeta os alunos: a linha pede confirmação antes.
  const [confirma, setConfirma] = useState<{ id: number; acao: "apagar" | "descartar" | "retirar" } | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);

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
      const r = await deleteAuthoringDraft(draftId);
      if (r.restored) {
        await load();
        toast.success(t("Mudanças descartadas. O que está no ar continua igual.", "Changes discarded. What's online is unchanged."));
      } else {
        setDrafts((curr) => (curr ?? []).filter((d) => d.draft_id !== draftId));
        toast.success(t("Rascunho apagado.", "Draft deleted."));
      }
    } catch (err) {
      const parsed = parseAuthoringError(err, t);
      toast.error(parsed.message);
    } finally {
      setDeletingId(null);
      setConfirma(null);
    }
  };

  const faz = async (draftId: number, acao: () => Promise<unknown>) => {
    setOcupado(draftId);
    try {
      await acao();
    } catch (err) {
      toast.error(parseAuthoringError(err, t).message);
    } finally {
      setOcupado(null);
      setConfirma(null);
    }
  };
  const noAr = (draftId: number, ligar: boolean) =>
    faz(draftId, async () => {
      await setAuthoringOnAir(draftId, ligar);
      await load();
      void onChanged?.();
      toast.success(ligar
        ? t("O módulo voltou para os alunos.", "The module is back for students.")
        : t("Módulo fora do ar. O progresso dos alunos fica guardado.", "Module offline. Student progress is kept."));
    });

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
            const isPublished = item.status === "publicado";
            const editando = !isPublished && item.published_ova_id != null;
            const foraDoAr = item.published_ova_id != null && item.unpublished === true;
            const isDeleting = deletingId === item.draft_id;
            const parado = ocupado === item.draft_id || isDeleting;
            const dateText = item.lesson_date || item.plan?.lesson_date;
            const confirmando = confirma?.id === item.draft_id ? confirma.acao : null;

            return (
              <li key={item.draft_id} className="py-4">
               <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="min-w-0">
                  <div className="flex items-start gap-2.5">
                    <BandeiraMini estado={isPublished && !foraDoAr ? "feita" : "falta"} className="mt-px h-5 w-5" />
                    <span className="min-w-0 font-semibold text-ink">{title}</span>
                  </div>
                  <p className="mt-0.5 pl-[30px] text-sm text-muted">
                    {[
                      foraDoAr ? t("Fora do ar", "Offline") : item.published_ova_id != null ? t("Publicado", "Published") : t("Rascunho", "Draft"),
                      editando && t("com mudanças não publicadas", "with unpublished changes"),
                      subjectLabel(item.subject_id),
                      dateText && t(`aula em ${formatDate(dateText, lang)}`, `lesson on ${formatDate(dateText, lang)}`)
                    ].filter(Boolean).join(" · ")}
                  </p>
                </div>

                {confirmando ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-[30px] sm:pl-0">
                    <span className="mr-1 text-ink">
                      {confirmando === "apagar" ? t("Apagar este rascunho?", "Delete this draft?")
                        : confirmando === "descartar" ? t("Descartar as mudanças?", "Discard the changes?")
                          : t("Os alunos deixam de ver o módulo.", "Students will stop seeing the module.")}
                    </span>
                    <button type="button" onClick={() => setConfirma(null)} disabled={parado} className="btn btn-gh btn-sm">
                      {t("Cancelar", "Cancel")}
                    </button>
                    <Botao autoFocus espera={parado} disabled={parado} onClick={() => (confirmando === "retirar" ? noAr(item.draft_id, false) : handleDelete(item.draft_id))} className="btn-pri btn-sm">
                      {confirmando === "apagar" ? t("Apagar", "Delete") : confirmando === "descartar" ? t("Descartar", "Discard") : t("Retirar do ar", "Take offline")}
                    </Botao>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-2 pl-[30px] sm:pl-0">
                    {!isPublished && !editando && (
                      <button
                        type="button"
                        onClick={() => setConfirma({ id: item.draft_id, acao: "apagar" })}
                        aria-label={t(`Apagar o rascunho ${title}`, `Delete the draft ${title}`)}
                        className={`${iconeBtn} order-last sm:order-none`}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={parado}
                      onClick={() => (isPublished
                        ? void faz(item.draft_id, async () => { await reopenAuthoringDraft(item.draft_id); onOpenDraft(item.draft_id); })
                        : onOpenDraft(item.draft_id))}
                      className="btn btn-gh"
                    >
                      {isPublished ? t("Editar", "Edit") : t("Continuar", "Continue")}
                      <span className="sr-only">: {title}</span>
                    </button>
                    {item.published_ova_id != null && !foraDoAr && (
                      <a href={`#/modulo/${item.published_ova_id}`} className="btn btn-gh">
                        {t("Abrir o módulo", "Open module")}
                        <span className="sr-only">: {title}</span>
                      </a>
                    )}
                  </div>
                )}
               </div>
               {!confirmando && (
                 <div className="mt-2 flex flex-wrap gap-2 pl-[30px]">
                   <button
                     type="button"
                     disabled={parado}
                     onClick={() => void faz(item.draft_id, async () => {
                       await duplicateAuthoringDraft(item.draft_id);
                       await load();
                       toast.success(t("Cópia criada como rascunho.", "Copy created as a draft."));
                     })}
                     className="btn btn-gh btn-sm"
                   >
                     <Copy size={16} aria-hidden="true" /> {t("Duplicar", "Duplicate")}<span className="sr-only">: {title}</span>
                   </button>
                   {editando && (
                     <button type="button" disabled={parado} onClick={() => setConfirma({ id: item.draft_id, acao: "descartar" })} className="btn btn-gh btn-sm">
                       <Undo2 size={16} aria-hidden="true" /> {t("Descartar mudanças", "Discard changes")}<span className="sr-only">: {title}</span>
                     </button>
                   )}
                   {item.published_ova_id != null && (foraDoAr ? (
                     <button type="button" disabled={parado} onClick={() => void noAr(item.draft_id, true)} className="btn btn-gh btn-sm">
                       <Eye size={16} aria-hidden="true" /> {t("Colocar no ar", "Put back online")}<span className="sr-only">: {title}</span>
                     </button>
                   ) : (
                     <button type="button" disabled={parado} onClick={() => setConfirma({ id: item.draft_id, acao: "retirar" })} className="btn btn-gh btn-sm">
                       <EyeOff size={16} aria-hidden="true" /> {t("Retirar do ar", "Take offline")}<span className="sr-only">: {title}</span>
                     </button>
                   ))}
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

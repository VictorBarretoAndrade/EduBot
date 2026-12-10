import { AlertTriangle, ArrowLeft, Check, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { safeGet } from "../../services/storage";
import {
  AuthoringSubject,
  Draft,
  getAuthoringDraft,
  getAuthoringSubjects,
  parseAuthoringError,
  NEW_OVA_SUBJECT_KEY,
} from "../../services/authoring";
import { ContentStep } from "./ContentStep";
import { DraftList } from "./DraftList";
import { OutlineStep } from "./OutlineStep";
import { PlanStep } from "./PlanStep";
import { PublishStep } from "./PublishStep";

type WizardStep = 1 | 2 | 3 | 4;

interface CreateOvaPageProps {
  draftId?: number;
  onNavigate: (hash: string) => void;
  onPublished?: () => Promise<void> | void;
}

const inferStep = (draft: Draft): WizardStep => {
  if (draft.status === "publicado" || draft.published_ova_id != null) return 4;
  const pkg = draft.package;
  if (!pkg?.outline) return 1;
  const hasGeneratedSections = Object.keys(pkg.sections ?? {}).length > 0;
  if (pkg.outline_approved || hasGeneratedSections) return 3;
  return 2;
};

export const CreateOvaPage = ({ draftId, onNavigate, onPublished }: CreateOvaPageProps) => {
  const t = useT();

  const [subjects, setSubjects] = useState<AuthoringSubject[]>([]);
  const [subjectsLoaded, setSubjectsLoaded] = useState(false);

  const [creatingNew, setCreatingNew] = useState(
    () => draftId == null && safeGet("session", NEW_OVA_SUBJECT_KEY) != null
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<WizardStep>(1);
  const [reviewedQuestions, setReviewedQuestions] = useState<Set<number>>(() => new Set());

  // Evita recarregar o rascunho da API quando ele acabou de ser criado nesta mesma sessão
  const skipNextFetchIdRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    getAuthoringSubjects()
      .then((list) => {
        if (!mounted) return;
        setSubjects(list);
      })
      .catch(() => {
        if (!mounted) return;
        setSubjects([]);
      })
      .finally(() => {
        if (mounted) setSubjectsLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (draftId == null) {
      setDraft(null);
      setDraftError(null);
      setActiveStep(1);
      setReviewedQuestions(new Set());
      return;
    }

    setCreatingNew(false);

    if (skipNextFetchIdRef.current === draftId) {
      skipNextFetchIdRef.current = null;
      return;
    }

    let mounted = true;
    setLoadingDraft(true);
    setDraftError(null);
    setReviewedQuestions(new Set());

    getAuthoringDraft(draftId)
      .then((loaded) => {
        if (!mounted) return;
        setDraft(loaded);
        setActiveStep(inferStep(loaded));
      })
      .catch((err) => {
        if (!mounted) return;
        const parsed = parseAuthoringError(err, t);
        setDraftError(parsed.message);
        setDraft(null);
      })
      .finally(() => {
        if (mounted) setLoadingDraft(false);
      });

    return () => {
      mounted = false;
    };
  }, [draftId, t]);

  const markQuestionReviewed = useCallback((index: number) => {
    setReviewedQuestions((prev) => {
      const next = new Set(prev);
      next.add(index);
      return next;
    });
  }, []);

  const handleBackToDraftList = () => {
    setCreatingNew(false);
    setDraft(null);
    setDraftError(null);
    onNavigate("#/criar-ova");
  };

  if (!subjectsLoaded) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-3 text-muted">
        <LoaderCircle className="animate-spin text-brand" size={28} aria-hidden="true" />
        <span>{t("Carregando...", "Loading...")}</span>
      </div>
    );
  }

  // Passo 0: sem draftId e sem clique em "Novo OVA" → lista de rascunhos
  if (draftId == null && !creatingNew) {
    return (
      <DraftList
        subjects={subjects}
        onStartNew={() => {
          setDraft(null);
          setActiveStep(1);
          setCreatingNew(true);
        }}
        onOpenDraft={(id) => onNavigate(`#/criar-ova/${id}`)}
      />
    );
  }

  if (loadingDraft) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-3 text-muted">
        <LoaderCircle className="animate-spin text-brand" size={28} aria-hidden="true" />
        <span>{t("Carregando rascunho...", "Loading draft...")}</span>
      </div>
    );
  }

  if (draftError) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={handleBackToDraftList}
          className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-line bg-white px-4 text-sm font-bold text-ink transition hover:bg-slate-50"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t("Voltar aos rascunhos", "Back to drafts")}
        </button>
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800"
        >
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{draftError}</span>
        </div>
      </div>
    );
  }

  const hasOutline = Boolean(draft?.package?.outline);
  const currentSubject = draft
    ? subjects.find((s) => s.subject_id === draft.subject_id)
    : undefined;

  const steps: { num: WizardStep; pt: string; en: string; enabled: boolean }[] = [
    { num: 1, pt: "Plano da aula", en: "Lesson plan", enabled: true },
    { num: 2, pt: "Esboço", en: "Outline", enabled: hasOutline },
    { num: 3, pt: "Conteúdo", en: "Content", enabled: hasOutline },
    { num: 4, pt: "Publicar", en: "Publish", enabled: hasOutline }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleBackToDraftList}
          className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-line bg-white px-3.5 text-sm font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t("Todos os rascunhos", "All drafts")}
        </button>

        {draft && (
          <div className="text-xs font-semibold text-muted">
            {t(`Rascunho #${draft.draft_id}`, `Draft #${draft.draft_id}`)} ·{" "}
            {draft.plan?.title ?? ""}
          </div>
        )}
      </div>

      {/* Assistente em 4 passos com aria-current="step" no passo ativo */}
      <nav
        aria-label={t("Etapas de criação do OVA", "Module creation steps")}
        className="rounded-[8px] border border-line bg-white p-4 shadow-soft"
      >
        <ol className="grid gap-2 sm:grid-cols-4">
          {steps.map((step) => {
            const isActive = activeStep === step.num;
            const isCompleted = step.enabled && step.num < activeStep;
            return (
              <li key={step.num}>
                <button
                  type="button"
                  disabled={!step.enabled}
                  aria-current={isActive ? "step" : undefined}
                  onClick={() => setActiveStep(step.num)}
                  className={`flex w-full items-center gap-3 rounded-[8px] border px-3.5 py-2.5 text-left text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    isActive
                      ? "border-brand bg-indigo-50 text-indigo-900"
                      : step.enabled
                        ? "border-line bg-white text-ink hover:bg-slate-50"
                        : "cursor-not-allowed border-line bg-slate-50 text-muted opacity-60"
                  }`}
                >
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      isActive
                        ? "bg-brand text-white"
                        : isCompleted
                          ? "bg-emerald-100 text-emerald-900"
                          : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {isCompleted ? <Check size={13} aria-hidden="true" /> : step.num}
                  </span>
                  <span className="truncate">{t(step.pt, step.en)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Conteúdo do passo ativo */}
      {activeStep === 1 && (
        <PlanStep
          subjects={subjects}
          draft={draft}
          onDraftCreated={(created) => {
            setDraft(created);
            skipNextFetchIdRef.current = created.draft_id;
            onNavigate(`#/criar-ova/${created.draft_id}`);
          }}
          onOutlineReady={(updated) => {
            setDraft(updated);
            setActiveStep(2);
            if (draftId !== updated.draft_id) {
              skipNextFetchIdRef.current = updated.draft_id;
              onNavigate(`#/criar-ova/${updated.draft_id}`);
            }
          }}
          onGoToOutline={hasOutline ? () => setActiveStep(2) : undefined}
        />
      )}

      {activeStep === 2 && draft && (
        <OutlineStep
          draft={draft}
          subject={currentSubject}
          onDraftUpdated={setDraft}
          onContentReady={(updated) => {
            setDraft(updated);
            setActiveStep(3);
          }}
        />
      )}

      {activeStep === 3 && draft && (
        <ContentStep
          draft={draft}
          subject={currentSubject}
          reviewedQuestions={reviewedQuestions}
          onMarkQuestionReviewed={markQuestionReviewed}
          onDraftUpdated={setDraft}
          onGoToPublish={() => setActiveStep(4)}
        />
      )}

      {activeStep === 4 && draft && (
        <PublishStep
          key={draft.draft_id}
          draft={draft}
          subject={currentSubject}
          reviewedQuestions={reviewedQuestions}
          onDraftUpdated={setDraft}
          onPublished={onPublished}
          onBackToContent={() => setActiveStep(3)}
        />
      )}
    </div>
  );
};

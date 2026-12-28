import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n";
import { safeGet } from "../../services/storage";
import {
  AuthoringSubject,
  Draft,
  getAuthoringDraft,
  getAuthoringSubjects,
  parseAuthoringError,
  NEW_OVA_SUBJECT_KEY,
} from "../../services/authoring";
import { RelevoLoader } from "../brand/RelevoLoader";
import { Aviso } from "../entrada/Aviso";
import { BatchFromMaterial } from "./BatchFromMaterial";
import { ContentStep } from "./ContentStep";
import { DraftList } from "./DraftList";
import { OutlineStep } from "./OutlineStep";
import { Etapas, conteudoPronto, useTopoAoMudar } from "./pecas";
import { PlanStep } from "./PlanStep";
import { PublishStep } from "./PublishStep";

type WizardStep = 1 | 2 | 3 | 4;

interface CreateOvaPageProps {
  draftId?: number;
  onNavigate: (hash: string) => void;
  onPublished?: () => Promise<void> | void;
}

const inferStep = (draft: Draft): WizardStep => {
  if (draft.status === "publicado") return 4;
  const pkg = draft.package;
  if (!pkg?.outline) return 1;
  const hasGeneratedSections = Object.keys(pkg.sections ?? {}).length > 0;
  if (pkg.outline_approved || hasGeneratedSections) return 3;
  return 2;
};

export const CreateOvaPage = ({ draftId, onNavigate, onPublished }: CreateOvaPageProps) => {
  const { t, lang } = useLanguage();

  const [subjects, setSubjects] = useState<AuthoringSubject[]>([]);
  const [subjectsLoaded, setSubjectsLoaded] = useState(false);
  const [subjectsError, setSubjectsError] = useState(false);
  const [subjectsReloadKey, setSubjectsReloadKey] = useState(0);

  const [creatingNew, setCreatingNew] = useState(
    () => draftId == null && safeGet("session", NEW_OVA_SUBJECT_KEY) != null
  );
  const [batchMode, setBatchMode] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<WizardStep>(1);
  const [reviewedQuestions, setReviewedQuestions] = useState<Set<number>>(() => new Set());

  const etapaRef = useTopoAoMudar(activeStep);

  // Evita recarregar o rascunho da API quando ele acabou de ser criado nesta mesma sessão
  const skipNextFetchIdRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    setSubjectsLoaded(false);
    setSubjectsError(false);
    getAuthoringSubjects()
      .then((list) => {
        if (!mounted) return;
        setSubjects(list);
      })
      .catch(() => {
        if (!mounted) return;
        setSubjects([]);
        setSubjectsError(true);
      })
      .finally(() => {
        if (mounted) setSubjectsLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, [subjectsReloadKey]);

  useEffect(() => {
    if (draftId == null) {
      setDraft(null);
      setDraftError(null);
      setActiveStep(1);
      setReviewedQuestions(new Set());
      return;
    }

    setCreatingNew(false);
    setBatchMode(false);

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
    setBatchMode(false);
    setDraft(null);
    setDraftError(null);
    onNavigate("#/criar-ova");
  };

  if (!subjectsLoaded) return <RelevoLoader className="min-h-[40vh]" />;

  if (subjectsError) {
    return (
      <div className="space-y-4">
        <Aviso>{t("Não foi possível carregar as matérias.", "Couldn't load the courses.")}</Aviso>
        <button type="button" onClick={() => setSubjectsReloadKey((k) => k + 1)} className="btn btn-pri">
          {t("Tentar de novo", "Try again")}
        </button>
      </div>
    );
  }

  if (draftId == null && batchMode) {
    return (
      <BatchFromMaterial
        subjects={subjects}
        onCancel={() => setBatchMode(false)}
        onDone={() => setBatchMode(false)}
      />
    );
  }

  // Passo 0: sem draftId e sem clique em "Novo módulo" → lista de rascunhos
  if (draftId == null && !creatingNew) {
    return (
      <DraftList
        subjects={subjects}
        onStartNew={() => {
          setDraft(null);
          setActiveStep(1);
          setCreatingNew(true);
        }}
        onStartBatch={() => setBatchMode(true)}
        onOpenDraft={(id) => onNavigate(`#/criar-ova/${id}`)}
        onChanged={onPublished}
      />
    );
  }

  const voltar = (
    <button type="button" onClick={handleBackToDraftList} className="btn btn-gh btn-sm">
      <ArrowLeft size={16} aria-hidden="true" />
      {t("Seus módulos", "Your modules")}
    </button>
  );

  if (loadingDraft) return <RelevoLoader className="min-h-[40vh]" />;

  if (draftError) {
    return (
      <div className="space-y-4">
        {voltar}
        <Aviso>{draftError}</Aviso>
      </div>
    );
  }

  const hasOutline = Boolean(draft?.package?.outline);
  const currentSubject = draft
    ? subjects.find((s) => s.subject_id === draft.subject_id)
    : undefined;
  const publicado = draft?.status === "publicado";
  const chegou = draft ? inferStep(draft) : 1;
  const passo = (num: WizardStep, nome: string) => ({
    num,
    nome,
    aberto: num === 1 || hasOutline,
    feito: publicado || num < chegou || (num === 3 && draft != null && conteudoPronto(draft))
  });

  return (
    <div className="max-w-[860px]">
      {voltar}
      <h1 className="h-display mt-5 text-ink">{draft?.package?.outline?.title || draft?.plan?.title || t("Novo módulo", "New module")}</h1>
      {currentSubject && (
        <p className="mt-1 text-muted">{lang === "en" && currentSubject.name_en ? currentSubject.name_en : currentSubject.name}</p>
      )}

      {/* Assistente em 4 passos com aria-current="step" no passo ativo */}
      <div data-guia="etapas-modulo" className="mt-6">
        <Etapas
          titulo={t("Etapas de criação do módulo", "Module creation steps")}
          passos={[
            passo(1, t("Plano", "Plan")),
            passo(2, t("Esboço", "Outline")),
            passo(3, t("Conteúdo", "Content")),
            passo(4, t("Publicar", "Publish"))
          ]}
          atual={activeStep}
          onIr={(num) => setActiveStep(num as WizardStep)}
        />
      </div>

      {publicado && activeStep !== 4 && (
        <p className="mt-6 text-ink">
          {t("Este módulo já foi publicado. Para mudar algo, volte a “Publicar” e escolha “Editar”.", "This module has been published. To change something, go back to “Publish” and choose “Edit”.")}
        </p>
      )}
      {draft?.editing_published && (
        <Aviso alerta={false} className="mt-6">
          {t("Você está editando um módulo publicado. Os alunos continuam vendo a versão atual até você publicar as mudanças.",
             "You're editing a published module. Students keep seeing the current version until you publish your changes.")}
        </Aviso>
      )}

      {/* Conteúdo do passo ativo */}
      <div ref={etapaRef} tabIndex={-1} className="mt-8 outline-none">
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
            onDraftUpdated={setDraft}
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
            key={`${draft.draft_id}-${draft.editing_published ? "edita" : ""}`}
            draft={draft}
            subject={currentSubject}
            reviewedQuestions={reviewedQuestions}
            onDraftUpdated={setDraft}
            onPublished={onPublished}
            onBackToContent={() => setActiveStep(3)}
            onReopened={(aberto) => {
              setDraft(aberto);
              setActiveStep(3);
            }}
          />
        )}
      </div>
    </div>
  );
};

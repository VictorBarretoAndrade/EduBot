import { AlertTriangle, ArrowRight, LoaderCircle, Save, Sparkles } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import { safeGet, safeRemove } from "../../services/storage";
import {
  AuthoringPlan,
  AuthoringStrategy,
  AuthoringSubject,
  Draft,
  ParsedAuthoringError,
  createAuthoringDraft,
  generateDraftOutline,
  parseAuthoringError,
  updateDraftPlan,
  NEW_OVA_SUBJECT_KEY,
} from "../../services/authoring";
import { useToast } from "../ui/Toast";
import { MAX_SOURCE_TEXT_CHARS, PdfExtractedMeta, PdfUploadButton } from "./PdfUploadButton";
import { ReceivingClasses } from "./ReceivingClasses";

interface PlanStepProps {
  subjects: AuthoringSubject[];
  draft: Draft | null;
  onDraftCreated: (draft: Draft) => void;
  onOutlineReady: (draft: Draft) => void;
  onDraftUpdated?: (draft: Draft) => void;
  onGoToOutline?: () => void;
}

const splitLines = (value: string): string[] =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export const PlanStep = ({
  subjects,
  draft,
  onDraftCreated,
  onOutlineReady,
  onDraftUpdated,
  onGoToOutline
}: PlanStepProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const toast = useToast();

  const [subjectId, setSubjectId] = useState<number>(
    () => {
      if (draft?.subject_id) return draft.subject_id;
      const fromSubjectPage = Number(safeGet("session", NEW_OVA_SUBJECT_KEY));
      safeRemove("session", NEW_OVA_SUBJECT_KEY);
      return subjects.some((s) => s.subject_id === fromSubjectPage)
        ? fromSubjectPage
        : subjects[0]?.subject_id ?? 0;
    }
  );
  const [title, setTitle] = useState<string>(() => draft?.plan?.title ?? "");
  const [lessonDate, setLessonDate] = useState<string>(
    () => draft?.plan?.lesson_date ?? draft?.lesson_date ?? ""
  );
  const [workloadHours, setWorkloadHours] = useState<string>(() =>
    draft?.plan?.workload_hours != null ? String(draft.plan.workload_hours) : ""
  );
  const [objective, setObjective] = useState<string>(() => draft?.plan?.objective ?? "");
  const [capacitiesText, setCapacitiesText] = useState<string>(() =>
    (draft?.plan?.capacities ?? []).join("\n")
  );
  const [socioemotionalText, setSocioemotionalText] = useState<string>(() =>
    (draft?.plan?.socioemotional ?? []).join("\n")
  );
  const [topicsText, setTopicsText] = useState<string>(() =>
    (draft?.plan?.topics ?? []).join("\n")
  );
  const [strategy, setStrategy] = useState<AuthoringStrategy | "">(
    () => draft?.plan?.strategy ?? ""
  );
  const [assessment, setAssessment] = useState<string>(() => draft?.plan?.assessment ?? "");
  const [instructions, setInstructions] = useState<string>(() => draft?.plan?.instructions ?? "");
  const [sourceText, setSourceText] = useState<string>(() => draft?.source_text ?? "");
  const [pdfMeta, setPdfMeta] = useState<PdfExtractedMeta | null>(null);
  const [appendTruncated, setAppendTruncated] = useState(false);
  const [rightsAck, setRightsAck] = useState<boolean>(() => Boolean(draft?.plan?.rights_ack));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ParsedAuthoringError | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (subjectId === 0 && subjects.length > 0) {
      setSubjectId(subjects[0].subject_id);
    }
  }, [subjectId, subjects]);

  useEffect(() => {
    if (!draft) return;
    setSubjectId(draft.subject_id);
    setTitle(draft.plan?.title ?? "");
    setLessonDate(draft.plan?.lesson_date ?? draft.lesson_date ?? "");
    setWorkloadHours(draft.plan?.workload_hours != null ? String(draft.plan.workload_hours) : "");
    setObjective(draft.plan?.objective ?? "");
    setCapacitiesText((draft.plan?.capacities ?? []).join("\n"));
    setSocioemotionalText((draft.plan?.socioemotional ?? []).join("\n"));
    setTopicsText((draft.plan?.topics ?? []).join("\n"));
    setStrategy(draft.plan?.strategy ?? "");
    setAssessment(draft.plan?.assessment ?? "");
    setInstructions(draft.plan?.instructions ?? "");
    setSourceText(draft.source_text ?? "");
    setPdfMeta(null);
    setAppendTruncated(false);
    setRightsAck(Boolean(draft.plan?.rights_ack));
  }, [draft]);

  // Matéria é fixa depois de criado; o resto do plano é editável enquanto for rascunho.
  const isLocked = draft != null;
  const planLocked = draft != null && draft.status !== "rascunho";
  const hasMaterial = sourceText.trim().length > 0;

  const handlePdfExtracted = (extracted: string, meta: PdfExtractedMeta) => {
    setSourceText((prev) => {
      const combined =
        prev.trim().length === 0 ? extracted : `${prev.trimEnd()}\n\n${extracted}`;
      if (combined.length > MAX_SOURCE_TEXT_CHARS) {
        setAppendTruncated(true);
        return combined.slice(0, MAX_SOURCE_TEXT_CHARS);
      }
      setAppendTruncated(false);
      return combined;
    });
    setPdfMeta(meta);
  };

  const validateAndBuildPlan = (): AuthoringPlan | null => {
    if (!subjectId) {
      setError({ message: t("Selecione uma matéria.", "Please select a course."), details: [] });
      return null;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError({
        message: t("Informe o título da aula.", "Please enter the lesson title."),
        details: []
      });
      return null;
    }
    const topics = splitLines(topicsText);
    if (topics.length < 1 || topics.length > 10) {
      setError({
        message: t(
          "Informe entre 1 e 10 assuntos (um por linha).",
          "Enter between 1 and 10 topics (one per line)."
        ),
        details: []
      });
      return null;
    }
    if (hasMaterial && !rightsAck) {
      setError({
        message: t(
          "Confirme que você tem direito de usar o material de apoio.",
          "Confirm that you have the right to use the supporting material."
        ),
        details: []
      });
      return null;
    }

    const plan: AuthoringPlan = {
      title: cleanTitle,
      topics,
      rights_ack: rightsAck
    };
    if (lessonDate.trim()) plan.lesson_date = lessonDate.trim();
    const hoursNum = Number(workloadHours);
    if (workloadHours.trim() !== "" && Number.isFinite(hoursNum) && hoursNum > 0) {
      plan.workload_hours = hoursNum;
    }
    if (objective.trim()) plan.objective = objective.trim();
    const capacities = splitLines(capacitiesText);
    if (capacities.length > 0) plan.capacities = capacities;
    const socioemotional = splitLines(socioemotionalText);
    if (socioemotional.length > 0) plan.socioemotional = socioemotional;
    if (strategy) plan.strategy = strategy;
    if (assessment.trim()) plan.assessment = assessment.trim();
    if (instructions.trim()) plan.instructions = instructions.trim();

    return plan;
  };

  const handleSave = async () => {
    if (!draft) return;
    setError(null);
    setSaved(false);
    const plan = validateAndBuildPlan();
    if (!plan) return;
    setBusy(true);
    try {
      const updated = await updateDraftPlan(draft.draft_id, {
        plan,
        source_text: hasMaterial ? sourceText.trim() : ""
      });
      setSaved(true);
      onDraftUpdated?.(updated);
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);

    if (draft) {
      setBusy(true);
      try {
        const updated = await generateDraftOutline(draft.draft_id);
        toast.success(t("Esboço gerado com sucesso.", "Outline generated successfully."));
        onOutlineReady(updated);
      } catch (err) {
        setError(parseAuthoringError(err, t));
      } finally {
        setBusy(false);
      }
      return;
    }

    const plan = validateAndBuildPlan();
    if (!plan) return;

    const selectedSubject = subjects.find((s) => s.subject_id === subjectId);

    setBusy(true);
    let createdDraft: Draft | null = null;
    try {
      createdDraft = await createAuthoringDraft({
        subject_id: subjectId,
        plan,
        source_text: hasMaterial ? sourceText.trim() : undefined,
        course_id: selectedSubject?.course_id ?? undefined
      });
      onDraftCreated(createdDraft);
      const withOutline = await generateDraftOutline(createdDraft.draft_id);
      toast.success(t("Esboço gerado com sucesso.", "Outline generated successfully."));
      onOutlineReady(withOutline);
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="card space-y-6 p-6">
      <div>
        <h2 className="h-sec text-ink">
          {t("1. Plano da aula", "1. Lesson plan")}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {t(
            "Cada OVA corresponde a uma única aula. Preencha os dados pedagógicos para orientar a geração do esboço.",
            "Each module corresponds to a single lesson. Fill in the pedagogical details to guide outline generation."
          )}
        </p>
      </div>

      {draft && (
        <div className="rounded border border-line bg-surface-2 p-4 text-sm text-ink">
          {t(
            `Rascunho #${draft.draft_id} salvo. Edite o plano e salve, avance para o esboço ou gere um novo esboço a partir do plano salvo.`,
            `Draft #${draft.draft_id} saved. Edit the plan and save, proceed to the outline, or regenerate the outline from the saved plan.`
          )}
        </div>
      )}

      <div role="status" className={saved ? "border-l-2 border-mata py-2 pl-4 text-sm font-bold text-ink" : "sr-only"}>
        {saved ? t("Plano salvo.", "Plan saved.") : ""}
      </div>

      {error && (
        <div
          role="alert"
          className="border-l-2 border-trail py-2 pl-4 text-sm text-trail-text"
        >
          <div className="flex items-start gap-2 font-bold">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error.message}</span>
          </div>
          {error.details.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-6">
              {error.details.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="plan-subject" className="block text-sm font-bold text-ink">
            {t("Matéria *", "Course *")}
          </label>
          <select
            id="plan-subject"
            value={subjectId}
            disabled={isLocked || busy || subjects.length === 0}
            onChange={(e) => setSubjectId(Number(e.target.value))}
            required
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            {subjects.length === 0 && (
              <option value={0}>
                {t("Nenhuma matéria disponível", "No courses available")}
              </option>
            )}
            {subjects.map((subj) => (
              <option key={subj.subject_id} value={subj.subject_id}>
                {lang === "en" && subj.name_en ? subj.name_en : subj.name}
              </option>
            ))}
          </select>
          <ReceivingClasses subject={subjects.find((s) => s.subject_id === subjectId)} />
        </div>

        <div>
          <label htmlFor="plan-title" className="block text-sm font-bold text-ink">
            {t("Título da aula *", "Lesson title *")}
          </label>
          <input
            id="plan-title"
            type="text"
            value={title}
            disabled={planLocked || busy}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder={t("Ex.: Limites laterais e continuidade", "E.g., One-sided limits and continuity")}
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div>
          <label htmlFor="plan-date" className="block text-sm font-bold text-ink">
            {t("Data da aula", "Lesson date")}
          </label>
          <input
            id="plan-date"
            type="date"
            value={lessonDate}
            disabled={planLocked || busy}
            onChange={(e) => setLessonDate(e.target.value)}
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div>
          <label htmlFor="plan-workload" className="block text-sm font-bold text-ink">
            {t("Carga horária (horas)", "Workload (hours)")}
          </label>
          <input
            id="plan-workload"
            type="number"
            min={0.5}
            step={0.5}
            value={workloadHours}
            disabled={planLocked || busy}
            onChange={(e) => setWorkloadHours(e.target.value)}
            placeholder="2"
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>
      </div>

      <div>
        <label htmlFor="plan-objective" className="block text-sm font-bold text-ink">
          {t("Objetivo da aula", "Lesson objective")}
        </label>
        <textarea
          id="plan-objective"
          rows={2}
          value={objective}
          disabled={planLocked || busy}
          onChange={(e) => setObjective(e.target.value)}
          placeholder={t(
            "O que o estudante deve compreender ou ser capaz de realizar ao final desta aula?",
            "What should the student understand or be able to do by the end of this lesson?"
          )}
          className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>

      <div>
        <label htmlFor="plan-topics" className="block text-sm font-bold text-ink">
          {t("Assuntos (um por linha, 1 a 10) *", "Topics (one per line, 1 to 10) *")}
        </label>
        <textarea
          id="plan-topics"
          rows={4}
          value={topicsText}
          disabled={planLocked || busy}
          onChange={(e) => setTopicsText(e.target.value)}
          required
          placeholder={t("Limites laterais\nContinuidade em um ponto", "One-sided limits\nContinuity at a point")}
          className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="plan-capacities" className="block text-sm font-bold text-ink">
            {t("Capacidades / competências (uma por linha)", "Learning outcomes / capacities (one per line)")}
          </label>
          <textarea
            id="plan-capacities"
            rows={3}
            value={capacitiesText}
            disabled={planLocked || busy}
            onChange={(e) => setCapacitiesText(e.target.value)}
            placeholder={t("Calcular limites laterais em funções reais", "Compute one-sided limits of real functions")}
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div>
          <label htmlFor="plan-socioemotional" className="block text-sm font-bold text-ink">
            {t("Competências socioemocionais (uma por linha)", "Socio-emotional skills (one per line)")}
          </label>
          <textarea
            id="plan-socioemotional"
            rows={3}
            value={socioemotionalText}
            disabled={planLocked || busy}
            onChange={(e) => setSocioemotionalText(e.target.value)}
            placeholder={t("Trabalho em equipe\nPensamento analítico", "Teamwork\nAnalytical thinking")}
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="plan-strategy" className="block text-sm font-bold text-ink">
            {t("Estratégia de aprendizagem", "Learning strategy")}
          </label>
          <select
            id="plan-strategy"
            value={strategy}
            disabled={planLocked || busy}
            onChange={(e) => setStrategy(e.target.value as AuthoringStrategy | "")}
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            <option value="">{t("Selecione (opcional)", "Select (optional)")}</option>
            <option value="situacao_problema">{t("Situação-problema", "Problem situation")}</option>
            <option value="estudo_de_caso">{t("Estudo de caso", "Case study")}</option>
            <option value="projeto_integrador">{t("Projeto integrador", "Capstone project")}</option>
            <option value="pesquisa_aplicada">{t("Pesquisa aplicada", "Applied research")}</option>
          </select>
        </div>

        <div>
          <label htmlFor="plan-assessment" className="block text-sm font-bold text-ink">
            {t("Critérios de avaliação", "Assessment criteria")}
          </label>
          <textarea
            id="plan-assessment"
            rows={2}
            value={assessment}
            disabled={planLocked || busy}
            onChange={(e) => setAssessment(e.target.value)}
            placeholder={t("Resolução comentada de casos práticos", "Annotated solution of practical cases")}
            className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>
      </div>

      <div>
        <label htmlFor="plan-instructions" className="block text-sm font-bold text-ink">
          {t("Instruções extras para a IA", "Additional instructions for the AI")}
        </label>
        <textarea
          id="plan-instructions"
          rows={2}
          value={instructions}
          disabled={planLocked || busy}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder={t("Ex.: Foque em exemplos de chão de fábrica", "E.g., Focus on shop-floor manufacturing examples")}
          className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>

      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <label htmlFor="plan-source-text" className="block text-sm font-bold text-ink">
            {t("Material de apoio (texto-base da aula)", "Supporting material (lesson source text)")}
          </label>
          <PdfUploadButton
            disabled={planLocked || busy}
            onText={handlePdfExtracted}
          />
        </div>
        <textarea
          id="plan-source-text"
          rows={8}
          maxLength={MAX_SOURCE_TEXT_CHARS}
          value={sourceText}
          disabled={planLocked || busy}
          aria-describedby="plan-source-text-footer"
          onChange={(e) => {
            setSourceText(e.target.value);
            if (appendTruncated && e.target.value.length < MAX_SOURCE_TEXT_CHARS) {
              setAppendTruncated(false);
            }
          }}
          placeholder={t(
            "Cole aqui apostilas, notas de aula ou trechos de referência que devem embasar o conteúdo gerado...",
            "Paste handouts, lecture notes, or reference excerpts that should ground the generated content..."
          )}
          className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
        />
        <div
          id="plan-source-text-footer"
          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted"
        >
          <span>
            {pdfMeta
              ? t(
                  `Texto extraído de ${pdfMeta.fileName} (${
                    pdfMeta.pagesRead === 1 ? "1 página" : `${pdfMeta.pagesRead} páginas`
                  }).`,
                  `Text extracted from ${pdfMeta.fileName} (${
                    pdfMeta.pagesRead === 1 ? "1 page" : `${pdfMeta.pagesRead} pages`
                  }).`
                )
              : ""}
            {appendTruncated
              ? ` ${t(
                  "Limite de 200.000 caracteres atingido; o restante foi cortado.",
                  "200,000-character limit reached; excess text was truncated."
                )}`
              : ""}
          </span>
          <span className="num">
            {lang === "en"
              ? `${sourceText.length.toLocaleString("en-US")} / 200,000`
              : `${sourceText.length.toLocaleString("pt-BR")} / 200.000`}
          </span>
        </div>
      </div>

      <div className="rounded border border-line bg-surface-2 p-4">
        <label htmlFor="plan-rights-ack" className="flex cursor-pointer items-start gap-3 text-sm text-ink">
          <input
            id="plan-rights-ack"
            type="checkbox"
            checked={rightsAck}
            disabled={planLocked || busy}
            required={hasMaterial}
            onChange={(e) => setRightsAck(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-line-strong bg-surface accent-ink"
          />
          <span>
            <strong className="font-bold">
              {t("Tenho direito de usar este material", "I have the right to use this material")}
            </strong>
            {hasMaterial ? " *" : ""}
            <span className="block text-xs text-muted">
              {t(
                "Obrigatório quando houver material de apoio colado acima.",
                "Required whenever supporting material is provided above."
              )}
            </span>
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
        {draft?.package?.outline && onGoToOutline && (
          <button
            type="button"
            onClick={onGoToOutline}
            disabled={busy}
            className="btn btn-gh"
          >
            {t("Ver esboço atual", "View current outline")}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
        {draft && !planLocked && (
          <button
            type="button"
            onClick={handleSave}
            disabled={busy}
            aria-busy={busy}
            className="btn btn-gh"
          >
            {busy ? (
              <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            ) : (
              <Save size={18} aria-hidden="true" />
            )}
            {t("Salvar plano", "Save plan")}
          </button>
        )}
        <button
          type="submit"
          disabled={busy || subjects.length === 0}
          aria-busy={busy}
          className="btn btn-acc"
        >
          {busy ? (
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles size={18} aria-hidden="true" />
          )}
          {t("Gerar esboço", "Generate outline")}
        </button>
      </div>
    </form>
  );
};

import { AlertTriangle, ArrowRight, LoaderCircle, Sparkles } from "lucide-react";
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
  NEW_OVA_SUBJECT_KEY,
} from "../../services/authoring";
import { useToast } from "../ui/Toast";

interface PlanStepProps {
  subjects: AuthoringSubject[];
  draft: Draft | null;
  onDraftCreated: (draft: Draft) => void;
  onOutlineReady: (draft: Draft) => void;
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
  const [rightsAck, setRightsAck] = useState<boolean>(() => Boolean(draft?.plan?.rights_ack));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ParsedAuthoringError | null>(null);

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
    setRightsAck(Boolean(draft.plan?.rights_ack));
  }, [draft]);

  const isLocked = draft != null;
  const hasMaterial = sourceText.trim().length > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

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

    if (!subjectId) {
      setError({ message: t("Selecione uma matéria.", "Please select a course."), details: [] });
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError({
        message: t("Informe o título da aula.", "Please enter the lesson title."),
        details: []
      });
      return;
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
      return;
    }
    if (hasMaterial && !rightsAck) {
      setError({
        message: t(
          "Confirme que você tem direito de usar o material de apoio.",
          "Confirm that you have the right to use the supporting material."
        ),
        details: []
      });
      return;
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
    <form onSubmit={handleSubmit} className="space-y-6 rounded-[8px] border border-line bg-white p-6 shadow-soft">
      <div>
        <h2 className="text-xl font-bold text-ink">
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
        <div className="rounded-[8px] border border-indigo-200 bg-indigo-50/60 p-4 text-sm text-indigo-900">
          {t(
            `Rascunho #${draft.draft_id} salvo. Você pode avançar para o esboço ou gerar um novo esboço a partir deste plano.`,
            `Draft #${draft.draft_id} saved. You can proceed to the outline or regenerate the outline from this plan.`
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[8px] border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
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
            className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
        </div>

        <div>
          <label htmlFor="plan-title" className="block text-sm font-bold text-ink">
            {t("Título da aula *", "Lesson title *")}
          </label>
          <input
            id="plan-title"
            type="text"
            value={title}
            disabled={isLocked || busy}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder={t("Ex.: Limites laterais e continuidade", "E.g., One-sided limits and continuity")}
            className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
            disabled={isLocked || busy}
            onChange={(e) => setLessonDate(e.target.value)}
            className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
            disabled={isLocked || busy}
            onChange={(e) => setWorkloadHours(e.target.value)}
            placeholder="2"
            className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
          disabled={isLocked || busy}
          onChange={(e) => setObjective(e.target.value)}
          placeholder={t(
            "O que o estudante deve compreender ou ser capaz de realizar ao final desta aula?",
            "What should the student understand or be able to do by the end of this lesson?"
          )}
          className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
          disabled={isLocked || busy}
          onChange={(e) => setTopicsText(e.target.value)}
          required
          placeholder={t("Limites laterais\nContinuidade em um ponto", "One-sided limits\nContinuity at a point")}
          className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
            disabled={isLocked || busy}
            onChange={(e) => setCapacitiesText(e.target.value)}
            placeholder={t("Calcular limites laterais em funções reais", "Compute one-sided limits of real functions")}
            className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
            disabled={isLocked || busy}
            onChange={(e) => setSocioemotionalText(e.target.value)}
            placeholder={t("Trabalho em equipe\nPensamento analítico", "Teamwork\nAnalytical thinking")}
            className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
            disabled={isLocked || busy}
            onChange={(e) => setStrategy(e.target.value as AuthoringStrategy | "")}
            className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
            disabled={isLocked || busy}
            onChange={(e) => setAssessment(e.target.value)}
            placeholder={t("Resolução comentada de casos práticos", "Annotated solution of practical cases")}
            className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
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
          disabled={isLocked || busy}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder={t("Ex.: Foque em exemplos de chão de fábrica", "E.g., Focus on shop-floor manufacturing examples")}
          className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
        />
      </div>

      <div>
        <label htmlFor="plan-source-text" className="block text-sm font-bold text-ink">
          {t("Material de apoio (texto-base da aula)", "Supporting material (lesson source text)")}
        </label>
        <textarea
          id="plan-source-text"
          rows={8}
          value={sourceText}
          disabled={isLocked || busy}
          onChange={(e) => setSourceText(e.target.value)}
          placeholder={t(
            "Cole aqui apostilas, notas de aula ou trechos de referência que devem embasar o conteúdo gerado...",
            "Paste handouts, lecture notes, or reference excerpts that should ground the generated content..."
          )}
          className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
        />
      </div>

      <div className="rounded-[8px] border border-line bg-slate-50 p-4">
        <label htmlFor="plan-rights-ack" className="flex cursor-pointer items-start gap-3 text-sm text-ink">
          <input
            id="plan-rights-ack"
            type="checkbox"
            checked={rightsAck}
            disabled={isLocked || busy}
            required={hasMaterial}
            onChange={(e) => setRightsAck(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-2 focus:ring-brand"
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
            className="inline-flex h-11 items-center gap-2 rounded-[8px] border border-line bg-white px-5 text-sm font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
          >
            {t("Ver esboço atual", "View current outline")}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
        <button
          type="submit"
          disabled={busy || subjects.length === 0}
          aria-busy={busy}
          className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-brand px-6 text-sm font-bold text-white transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:bg-slate-300"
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

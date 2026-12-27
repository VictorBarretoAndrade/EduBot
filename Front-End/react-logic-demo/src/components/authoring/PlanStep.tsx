import { ArrowRight, ChevronDown, Sparkles } from "lucide-react";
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
import { Aviso } from "../entrada/Aviso";
import { MAX_SOURCE_TEXT_CHARS, PdfExtractedMeta, PdfUploadButton, RodapeMaterial } from "./PdfUploadButton";
import { ReceivingClasses } from "./ReceivingClasses";
import { Botao, Caixa, ErroBloco, campo, rotulo } from "./pecas";
import "./autoria.css";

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

  // Já vem aberto quando o rascunho tem algo preenchido ali, para nada ficar escondido.
  const [detalhesAbertos] = useState(() =>
    Boolean(lessonDate || workloadHours || capacitiesText || socioemotionalText || strategy || assessment || instructions)
  );
  const [acao, setAcao] = useState<"salvar" | "gerar" | null>(null);
  const busy = acao !== null;
  const [falta, setFalta] = useState<{ campo: string; msg: string } | null>(null);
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

  // O erro de preenchimento aparece embaixo do campo, que recebe o foco.
  const faltou = (campoId: string, msg: string): null => {
    setFalta({ campo: campoId, msg });
    document.getElementById(campoId)?.focus();
    return null;
  };

  const validateAndBuildPlan = (): AuthoringPlan | null => {
    setFalta(null);
    if (!subjectId) return faltou("plan-subject", t("Escolha uma matéria.", "Choose a course."));
    const cleanTitle = title.trim();
    if (!cleanTitle) return faltou("plan-title", t("Escreva o título da aula.", "Enter the lesson title."));
    const topics = splitLines(topicsText);
    if (topics.length < 1 || topics.length > 10)
      return faltou("plan-topics", t("Escreva de 1 a 10 tópicos, um por linha.", "Enter 1 to 10 topics, one per line."));
    if (hasMaterial && !rightsAck)
      return faltou("plan-rights-ack", t("Confirme que você tem direito de usar o material.", "Confirm that you have the right to use the material."));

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
    setAcao("salvar");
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
      setAcao(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);

    if (draft) {
      setAcao("gerar");
      try {
        const updated = await generateDraftOutline(draft.draft_id);
        onOutlineReady(updated);
      } catch (err) {
        setError(parseAuthoringError(err, t));
      } finally {
        setAcao(null);
      }
      return;
    }

    const plan = validateAndBuildPlan();
    if (!plan) return;

    const selectedSubject = subjects.find((s) => s.subject_id === subjectId);

    setAcao("gerar");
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
      onOutlineReady(withOutline);
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setAcao(null);
    }
  };

  const temEsboco = Boolean(draft?.package?.outline && onGoToOutline);
  const aviso = (id: string) => falta?.campo === id && <Aviso id={`${id}-erro`} className="mt-2">{falta.msg}</Aviso>;
  const comErro = (id: string) => ({
    "aria-invalid": falta?.campo === id,
    "aria-describedby": falta?.campo === id ? `${id}-erro` : undefined
  });
  const opcional = <span className="font-normal text-muted"> {t("(opcional)", "(optional)")}</span>;

  return (
    <form onSubmit={handleSubmit} onChange={() => setFalta(null)} noValidate className="space-y-6">
      <div>
        <h2 className="h-sec text-ink">{t("Plano da aula", "Lesson plan")}</h2>
        <p className="mt-1 max-w-[65ch] text-muted">
          {t(
            "Cada módulo é uma aula. Título e tópicos bastam para começar; o resto deixa o esboço mais próximo do que você quer.",
            "Each module is one lesson. A title and topics are enough to start; the rest brings the outline closer to what you want."
          )}
        </p>
      </div>

      <div>
        <label htmlFor="plan-subject" className={rotulo}>{t("Matéria", "Course")}</label>
        <select
          id="plan-subject"
          value={subjectId}
          disabled={isLocked || busy || subjects.length === 0}
          onChange={(e) => setSubjectId(Number(e.target.value))}
          className={campo}
          {...comErro("plan-subject")}
        >
          {subjects.length === 0 && (
            <option value={0}>{t("Nenhuma matéria disponível", "No courses available")}</option>
          )}
          {subjects.map((subj) => (
            <option key={subj.subject_id} value={subj.subject_id}>
              {lang === "en" && subj.name_en ? subj.name_en : subj.name}
            </option>
          ))}
        </select>
        {aviso("plan-subject")}
        <ReceivingClasses subject={subjects.find((s) => s.subject_id === subjectId)} />
      </div>

      <div>
        <label htmlFor="plan-title" className={rotulo}>{t("Título da aula", "Lesson title")}</label>
        <input
          id="plan-title"
          type="text"
          value={title}
          disabled={planLocked || busy}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("Ex.: Limites laterais e continuidade", "E.g., One-sided limits and continuity")}
          className={campo}
          {...comErro("plan-title")}
        />
        {aviso("plan-title")}
      </div>

      <div>
        <label htmlFor="plan-topics" className={rotulo}>
          {t("Tópicos da aula", "Lesson topics")}
          <span className="font-normal text-muted"> {t("(um por linha, até 10)", "(one per line, up to 10)")}</span>
        </label>
        <textarea
          id="plan-topics"
          rows={4}
          value={topicsText}
          disabled={planLocked || busy}
          onChange={(e) => setTopicsText(e.target.value)}
          placeholder={t("Limites laterais\nContinuidade em um ponto", "One-sided limits\nContinuity at a point")}
          className={campo}
          {...comErro("plan-topics")}
        />
        {aviso("plan-topics")}
      </div>

      <div>
        <label htmlFor="plan-objective" className={rotulo}>{t("Objetivo da aula", "Lesson objective")}{opcional}</label>
        <textarea
          id="plan-objective"
          rows={2}
          value={objective}
          disabled={planLocked || busy}
          onChange={(e) => setObjective(e.target.value)}
          placeholder={t("O que o aluno deve saber fazer ao final?", "What should students be able to do by the end?")}
          className={campo}
        />
      </div>

      <div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor="plan-source-text" className={rotulo}>{t("Material de apoio", "Supporting material")}{opcional}</label>
          <PdfUploadButton disabled={planLocked || busy} onText={handlePdfExtracted} />
        </div>
        <textarea
          id="plan-source-text"
          rows={6}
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
            "Envie um PDF ou cole aqui a apostila, as notas de aula ou o trecho em que o módulo deve se basear.",
            "Upload a PDF or paste the handout, lecture notes or excerpt the module should be based on."
          )}
          className={campo}
        />
        <RodapeMaterial texto={sourceText} pdf={pdfMeta} cortado={appendTruncated} id="plan-source-text-footer" />
        {hasMaterial && (
          <>
            <Caixa id="plan-rights-ack" checked={rightsAck} disabled={planLocked || busy} onChange={setRightsAck} className="mt-1">
              {t("Tenho direito de usar este material.", "I have the right to use this material.")}
            </Caixa>
            {aviso("plan-rights-ack")}
          </>
        )}
      </div>

      <details open={detalhesAbertos} className="border-y border-line py-1">
        <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <ChevronDown size={18} className="abre shrink-0" aria-hidden="true" />
          {t("Mais detalhes da aula", "More lesson details")}
          <span className="font-normal text-muted">{t("(opcional)", "(optional)")}</span>
        </summary>
        <div className="grid gap-5 pb-5 pt-3 md:grid-cols-2">
          <div>
            <label htmlFor="plan-date" className={rotulo}>{t("Data da aula", "Lesson date")}</label>
            <input id="plan-date" type="date" value={lessonDate} disabled={planLocked || busy} onChange={(e) => setLessonDate(e.target.value)} className={campo} />
          </div>
          <div>
            <label htmlFor="plan-workload" className={rotulo}>{t("Duração, em horas", "Length, in hours")}</label>
            <input id="plan-workload" type="number" min={0.5} step={0.5} value={workloadHours} disabled={planLocked || busy} onChange={(e) => setWorkloadHours(e.target.value)} className={campo} />
          </div>
          <div>
            <label htmlFor="plan-capacities" className={rotulo}>
              {t("Competências", "Learning outcomes")}
              <span className="font-normal text-muted"> {t("(uma por linha)", "(one per line)")}</span>
            </label>
            <textarea id="plan-capacities" rows={3} value={capacitiesText} disabled={planLocked || busy} onChange={(e) => setCapacitiesText(e.target.value)} placeholder={t("Calcular limites laterais", "Compute one-sided limits")} className={campo} />
          </div>
          <div>
            <label htmlFor="plan-socioemotional" className={rotulo}>
              {t("Competências socioemocionais", "Social-emotional skills")}
              <span className="font-normal text-muted"> {t("(uma por linha)", "(one per line)")}</span>
            </label>
            <textarea id="plan-socioemotional" rows={3} value={socioemotionalText} disabled={planLocked || busy} onChange={(e) => setSocioemotionalText(e.target.value)} placeholder={t("Trabalho em equipe", "Teamwork")} className={campo} />
          </div>
          <div>
            <label htmlFor="plan-strategy" className={rotulo}>{t("Estratégia de aprendizagem", "Learning strategy")}</label>
            <select id="plan-strategy" value={strategy} disabled={planLocked || busy} onChange={(e) => setStrategy(e.target.value as AuthoringStrategy | "")} className={campo}>
              <option value="">{t("Sem preferência", "No preference")}</option>
              <option value="situacao_problema">{t("Situação-problema", "Problem situation")}</option>
              <option value="estudo_de_caso">{t("Estudo de caso", "Case study")}</option>
              <option value="projeto_integrador">{t("Projeto integrador", "Capstone project")}</option>
              <option value="pesquisa_aplicada">{t("Pesquisa aplicada", "Applied research")}</option>
            </select>
          </div>
          <div>
            <label htmlFor="plan-assessment" className={rotulo}>{t("Critérios de avaliação", "Assessment criteria")}</label>
            <textarea id="plan-assessment" rows={2} value={assessment} disabled={planLocked || busy} onChange={(e) => setAssessment(e.target.value)} placeholder={t("Resolução comentada de casos práticos", "Annotated solution of practical cases")} className={campo} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="plan-instructions" className={rotulo}>{t("Pedidos para a IA", "Requests for the AI")}</label>
            <textarea id="plan-instructions" rows={2} value={instructions} disabled={planLocked || busy} onChange={(e) => setInstructions(e.target.value)} placeholder={t("Ex.: use exemplos do chão de fábrica", "E.g., use examples from the shop floor")} className={campo} />
          </div>
        </div>
      </details>

      <ErroBloco erro={error} />

      {!planLocked && (
        <div>
          <div className="flex flex-wrap gap-3">
            {temEsboco && (
              <button type="button" onClick={onGoToOutline} disabled={busy} className="btn btn-acc w-full sm:w-auto">
                {t("Ver o esboço", "View the outline")}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            )}
            <Botao type="submit" espera={acao === "gerar"} disabled={busy} icone={<Sparkles size={18} aria-hidden="true" />} className={`w-full sm:w-auto ${temEsboco ? "btn-gh" : "btn-acc"}`}>
              {acao === "gerar"
                ? t("Gerando o esboço…", "Generating the outline…")
                : temEsboco
                  ? t("Gerar outro esboço", "Generate another outline")
                  : t("Gerar esboço", "Generate outline")}
            </Botao>
            {draft && (
              <Botao espera={acao === "salvar"} disabled={busy} onClick={handleSave} className="btn-gh w-full sm:w-auto">
                {t("Salvar plano", "Save plan")}
              </Botao>
            )}
          </div>
          <p role="status" className="mt-3 text-sm text-muted">
            {acao === "gerar"
              ? t("A IA está lendo o plano. Pode levar um minuto.", "The AI is reading your plan. This can take a minute.")
              : saved
                ? t("Plano salvo.", "Plan saved.")
                : draft
                  ? t("O esboço usa o plano salvo: se mudou algo, salve antes de gerar.", "The outline uses the saved plan: if you changed anything, save before generating.")
                  : ""}
          </p>
        </div>
      )}
      {planLocked && temEsboco && (
        <button type="button" onClick={onGoToOutline} className="btn btn-gh">
          {t("Ver o esboço", "View the outline")}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      )}
    </form>
  );
};

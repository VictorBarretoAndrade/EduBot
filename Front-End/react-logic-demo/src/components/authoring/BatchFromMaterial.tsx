/*
Fluxo em 3 passos para criar vários módulos de uma vez a partir de um único
material (PDF ou texto colado):
1) Material -> IA propõe lista de aulas;
2) Revisar a proposta -> professor edita/desmarca aulas;
3) Criando -> cria cada rascunho e gera seu esboço em sequência.
*/
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  Layers,
  LoaderCircle,
  Sparkles
} from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import {
  AuthoringPlan,
  AuthoringSubject,
  MAX_PLAN_MODULES,
  ModuleProposal,
  ParsedAuthoringError,
  createAuthoringDraft,
  generateDraftOutline,
  parseAuthoringError,
  planModulesFromMaterial
} from "../../services/authoring";
import { MAX_SOURCE_TEXT_CHARS, PdfExtractedMeta, PdfUploadButton } from "./PdfUploadButton";
import { ReceivingClasses } from "./ReceivingClasses";

type BatchStep = 1 | 2 | 3;

interface EditableModuleProposal {
  key: string;
  included: boolean;
  title: string;
  objective: string;
  topicsText: string;
  capacities: string[];
  sourceExcerpt: string;
}

type CreationStage =
  | "aguardando"
  | "criando_rascunho"
  | "gerando_esboco"
  | "pronto"
  | "rascunho_sem_esboco"
  | "falhou";

interface BatchCreationStatus {
  key: string;
  title: string;
  stage: CreationStage;
  draftId?: number;
  errorMessage?: string;
}

interface BatchFromMaterialProps {
  subjects: AuthoringSubject[];
  onCancel: () => void;
  onDone: (createdDraftIds: number[]) => void;
}

const splitLines = (value: string): string[] =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const toEditableProposals = (modules: ModuleProposal[]): EditableModuleProposal[] =>
  modules.map((mod, idx) => ({
    key: `mod-${idx}-${Date.now()}`,
    included: true,
    title: mod.title ?? "",
    objective: mod.objective ?? "",
    topicsText: (mod.topics ?? []).join("\n"),
    capacities: Array.isArray(mod.capacities) ? mod.capacities : [],
    sourceExcerpt: mod.source_excerpt ?? ""
  }));

export const BatchFromMaterial = ({ subjects, onCancel, onDone }: BatchFromMaterialProps) => {
  const t = useT();
  const { lang } = useLanguage();

  const [step, setStep] = useState<BatchStep>(1);

  // Passo 1 — Material
  const [subjectId, setSubjectId] = useState<number>(() => subjects[0]?.subject_id ?? 0);
  const [sourceText, setSourceText] = useState<string>("");
  const [pdfMeta, setPdfMeta] = useState<PdfExtractedMeta | null>(null);
  const [appendTruncated, setAppendTruncated] = useState(false);
  const [maxModules, setMaxModules] = useState<string>("6");
  const [instructions, setInstructions] = useState<string>("");
  const [rightsAck, setRightsAck] = useState<boolean>(false);
  const [planning, setPlanning] = useState<boolean>(false);
  const [planError, setPlanError] = useState<ParsedAuthoringError | null>(null);

  // Passo 2 — Revisão
  const [proposals, setProposals] = useState<EditableModuleProposal[]>([]);
  const [isMockProposal, setIsMockProposal] = useState<boolean>(false);

  // Passo 3 — Criação em sequência
  const [creationItems, setCreationItems] = useState<BatchCreationStatus[]>([]);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [batchFinished, setBatchFinished] = useState<boolean>(false);
  const [quotaStopped, setQuotaStopped] = useState<boolean>(false);
  const [createdDraftIds, setCreatedDraftIds] = useState<number[]>([]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (subjectId === 0 && subjects.length > 0) {
      setSubjectId(subjects[0].subject_id);
    }
  }, [subjectId, subjects]);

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

  const handlePropose = async (e: FormEvent) => {
    e.preventDefault();
    setPlanError(null);

    if (!subjectId) {
      setPlanError({
        message: t("Selecione uma matéria.", "Please select a course."),
        details: []
      });
      return;
    }

    const cleanMaterial = sourceText.trim();
    if (!cleanMaterial) {
      setPlanError({
        message: t(
          "Envie um PDF ou cole o conteúdo da matéria.",
          "Upload a PDF or paste the course content."
        ),
        details: []
      });
      return;
    }

    const parsedMax = Number(maxModules);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > MAX_PLAN_MODULES) {
      setPlanError({
        message: t(
          `Informe uma quantidade máxima entre 1 e ${MAX_PLAN_MODULES} módulos.`,
          `Enter a maximum number between 1 and ${MAX_PLAN_MODULES} modules.`
        ),
        details: []
      });
      return;
    }

    if (!rightsAck) {
      setPlanError({
        message: t(
          "Confirme que você tem direito de usar este material.",
          "Confirm that you have the right to use this material."
        ),
        details: []
      });
      return;
    }

    const selectedSubject = subjects.find((s) => s.subject_id === subjectId);

    setPlanning(true);
    try {
      const res = await planModulesFromMaterial({
        subject_id: subjectId,
        source_text: cleanMaterial.slice(0, MAX_SOURCE_TEXT_CHARS),
        rights_ack: true,
        max_modules: parsedMax,
        instructions: instructions.trim() || undefined,
        course_id: selectedSubject?.course_id ?? undefined
      });

      if (!mountedRef.current) return;

      if (!res.modules || res.modules.length === 0) {
        setPlanError({
          message: t(
            "Nenhum módulo foi proposto a partir deste material. Revise o texto enviado.",
            "No modules were proposed from this material. Please check the provided text."
          ),
          details: []
        });
        return;
      }

      setProposals(toEditableProposals(res.modules));
      setIsMockProposal(Boolean(res.mock));
      setStep(2);
    } catch (err) {
      if (!mountedRef.current) return;
      setPlanError(parseAuthoringError(err, t));
    } finally {
      if (mountedRef.current) {
        setPlanning(false);
      }
    }
  };

  const updateProposal = (
    key: string,
    patch: Partial<Pick<EditableModuleProposal, "included" | "title" | "objective" | "topicsText">>
  ) => {
    setProposals((curr) =>
      curr.map((item) => (item.key === key ? { ...item, ...patch } : item))
    );
  };

  const includedProposals = proposals.filter((item) => item.included);
  const hasInvalidIncluded = includedProposals.some((item) => {
    const cleanTitle = item.title.trim();
    const topics = splitLines(item.topicsText);
    return !cleanTitle || topics.length < 1 || topics.length > 10;
  });
  const canCreateBatch = includedProposals.length > 0 && !hasInvalidIncluded;

  const handleStartCreation = async () => {
    if (!canCreateBatch || isCreating) return;

    const toCreate = proposals.filter((item) => item.included);
    const initialStatuses: BatchCreationStatus[] = toCreate.map((item) => ({
      key: item.key,
      title: item.title.trim(),
      stage: "aguardando"
    }));

    setCreationItems(initialStatuses);
    setCreatedDraftIds([]);
    setQuotaStopped(false);
    setBatchFinished(false);
    setIsCreating(true);
    setStep(3);

    const selectedSubject = subjects.find((s) => s.subject_id === subjectId);
    const createdIds: number[] = [];
    let stopOutlinesForQuota = false;

    const patchItem = (index: number, patch: Partial<BatchCreationStatus>) => {
      if (!mountedRef.current) return;
      setCreationItems((curr) =>
        curr.map((it, idx) => (idx === index ? { ...it, ...patch } : it))
      );
    };

    for (let i = 0; i < toCreate.length; i += 1) {
      // Saiu da tela: para o lote (senão seguia gerando esboços e gastando a cota de IA
      // sem o professor ver). Os rascunhos já criados ficam na lista.
      if (!mountedRef.current) break;
      const mod = toCreate[i];
      patchItem(i, { stage: "criando_rascunho" });

      const cleanTitle = mod.title.trim();
      const cleanObjective = mod.objective.trim();
      const topics = splitLines(mod.topicsText).slice(0, 10);
      const capacities = mod.capacities.map((c) => c.trim()).filter(Boolean);
      const cleanExcerpt = mod.sourceExcerpt.trim();

      const plan: AuthoringPlan = {
        title: cleanTitle,
        topics,
        rights_ack: true
      };
      if (cleanObjective) plan.objective = cleanObjective;
      if (capacities.length > 0) plan.capacities = capacities;

      let draftId: number | null = null;
      try {
        const created = await createAuthoringDraft({
          subject_id: subjectId,
          plan,
          source_text: cleanExcerpt || undefined,
          course_id: selectedSubject?.course_id ?? undefined
        });
        draftId = created.draft_id;
        createdIds.push(draftId);
        if (mountedRef.current) {
          setCreatedDraftIds([...createdIds]);
        }
      } catch (err) {
        const parsed = parseAuthoringError(err, t);
        if (parsed.status === 429 || parsed.status === 503) {
          stopOutlinesForQuota = true;
          if (mountedRef.current) setQuotaStopped(true);
        }
        patchItem(i, {
          stage: "falhou",
          errorMessage: parsed.message
        });
        continue;
      }

      if (stopOutlinesForQuota) {
        patchItem(i, {
          draftId,
          stage: "rascunho_sem_esboco"
        });
        continue;
      }

      patchItem(i, {
        draftId,
        stage: "gerando_esboco"
      });

      if (!mountedRef.current) break;
      try {
        await generateDraftOutline(draftId);
        patchItem(i, {
          draftId,
          stage: "pronto"
        });
      } catch (err) {
        const parsed = parseAuthoringError(err, t);
        if (parsed.status === 429 || parsed.status === 503) {
          stopOutlinesForQuota = true;
          if (mountedRef.current) setQuotaStopped(true);
        }
        patchItem(i, {
          draftId,
          stage: "falhou",
          errorMessage: parsed.message
        });
      }
    }

    if (mountedRef.current) {
      setIsCreating(false);
      setBatchFinished(true);
    }
  };

  const batchSteps: { num: BatchStep; pt: string; en: string }[] = [
    { num: 1, pt: "Material", en: "Material" },
    { num: 2, pt: "Revisar a proposta", en: "Review proposal" },
    { num: 3, pt: "Criando", en: "Creating" }
  ];

  const renderStageBadge = (item: BatchCreationStatus) => {
    switch (item.stage) {
      case "aguardando":
        return (
          <span className="text-xs font-medium text-muted">
            {t("Aguardando", "Waiting")}
          </span>
        );
      case "criando_rascunho":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
            <LoaderCircle size={14} className="animate-spin text-trail-text" aria-hidden="true" />
            {t("Criando rascunho…", "Creating draft…")}
          </span>
        );
      case "gerando_esboco":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
            <LoaderCircle size={14} className="animate-spin text-trail-text" aria-hidden="true" />
            {t("Gerando esboço…", "Generating outline…")}
          </span>
        );
      case "pronto":
        return (
          <span className="tag tag-ok">
            <CheckCircle2 size={13} aria-hidden="true" />
            {t("Pronto", "Ready")}
          </span>
        );
      case "rascunho_sem_esboco":
        return (
          <span className="tag tag-mid">
            <FileText size={13} aria-hidden="true" />
            {t(
              "Rascunho criado (esboço pendente por limite de cota)",
              "Draft created (outline pending due to quota limit)"
            )}
          </span>
        );
      case "falhou":
        return (
          <span className="inline-flex items-start gap-1.5 text-xs font-semibold text-trail-text">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {item.draftId != null
                ? t(
                    `Falhou: ${item.errorMessage ?? ""} (rascunho #${item.draftId} salvo)`,
                    `Failed: ${item.errorMessage ?? ""} (draft #${item.draftId} saved)`
                  )
                : t(
                    `Falhou: ${item.errorMessage ?? ""}`,
                    `Failed: ${item.errorMessage ?? ""}`
                  )}
            </span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isCreating}
          className="btn btn-gh btn-sm disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t("Todos os rascunhos", "All drafts")}
        </button>
      </div>

      <div className="card p-6">
        <div className="k flex items-center gap-2">
          <Layers size={16} aria-hidden="true" />
          <span>{t("Autoria em lote · Learnia", "Batch authoring · Learnia")}</span>
        </div>
        <h1 className="h-display mt-1.5 text-ink">
          {t("Vários módulos a partir de um material", "Multiple modules from material")}
        </h1>
        <p className="mt-2 max-w-[72ch] text-sm text-muted">
          {t(
            "Envie o descritivo da matéria (PDF) ou cole o conteúdo. A IA divide o material em aulas e cria um rascunho por aula, já com o esboço. Depois, abra cada rascunho para revisar e gerar o conteúdo.",
            "Upload the course syllabus (PDF) or paste the content. The AI splits the material into lessons and creates one draft per lesson, complete with an outline. Afterward, open each draft to review and generate the content."
          )}
        </p>
      </div>

      <nav
        aria-label={t("Etapas da criação em lote", "Batch creation steps")}
        className="card p-3"
      >
        <ol className="grid gap-2 sm:grid-cols-3">
          {batchSteps.map((item) => {
            const isActive = step === item.num;
            const isCompleted = item.num < step;
            return (
              <li
                key={item.num}
                aria-current={isActive ? "step" : undefined}
                className={`flex items-center gap-3 rounded border px-3.5 py-2.5 text-sm font-semibold ${
                  isActive
                    ? "border-ink bg-surface-2 text-ink"
                    : isCompleted
                      ? "border-line bg-surface text-ink"
                      : "border-line bg-surface-2 text-muted opacity-60"
                }`}
              >
                <span
                  className={`num inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                    isActive
                      ? "border-ink bg-ink text-on-ink"
                      : isCompleted
                        ? "border-mata text-mata"
                        : "border-line-strong text-muted"
                  }`}
                >
                  {isCompleted ? <Check size={13} aria-hidden="true" /> : item.num}
                </span>
                <span className="truncate">{t(item.pt, item.en)}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      {step === 1 && (
        <form onSubmit={handlePropose} className="card space-y-6 p-6">
          <div>
            <h2 className="h-sec text-ink">
              {t("1. Material", "1. Material")}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {t(
                "Escolha a matéria e forneça o texto completo que será dividido em aulas.",
                "Select the course and provide the full text to be split into lessons."
              )}
            </p>
          </div>

          {planError && (
            <div
              role="alert"
              className="border-l-2 border-trail py-2 pl-4 text-sm text-trail-text"
            >
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{planError.message}</span>
              </div>
              {planError.details.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-6">
                  {planError.details.map((detail, idx) => (
                    <li key={idx}>{detail}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="batch-subject" className="block text-sm font-bold text-ink">
                {t("Matéria *", "Course *")}
              </label>
              <select
                id="batch-subject"
                value={subjectId}
                disabled={planning || subjects.length === 0}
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
              <label htmlFor="batch-max-modules" className="block text-sm font-bold text-ink">
                {t("Quantos módulos no máximo?", "How many modules at most?")}
              </label>
              <input
                id="batch-max-modules"
                type="number"
                min={1}
                max={MAX_PLAN_MODULES}
                step={1}
                value={maxModules}
                disabled={planning}
                onChange={(e) => setMaxModules(e.target.value)}
                required
                className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <label htmlFor="batch-source-text" className="block text-sm font-bold text-ink">
                {t("Material da matéria *", "Course material *")}
              </label>
              <PdfUploadButton disabled={planning} onText={handlePdfExtracted} />
            </div>
            <textarea
              id="batch-source-text"
              rows={10}
              maxLength={MAX_SOURCE_TEXT_CHARS}
              value={sourceText}
              disabled={planning}
              required
              aria-describedby="batch-source-text-footer"
              onChange={(e) => {
                setSourceText(e.target.value);
                if (appendTruncated && e.target.value.length < MAX_SOURCE_TEXT_CHARS) {
                  setAppendTruncated(false);
                }
              }}
              placeholder={t(
                "Envie um PDF acima ou cole aqui o plano de ensino, ementa, apostila ou notas completas da matéria...",
                "Upload a PDF above or paste the syllabus, course plan, handout, or complete lecture notes here..."
              )}
              className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            />
            <div
              id="batch-source-text-footer"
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

          <div>
            <label htmlFor="batch-instructions" className="block text-sm font-bold text-ink">
              {t("Orientações para a IA (opcional)", "Instructions for the AI (optional)")}
            </label>
            <textarea
              id="batch-instructions"
              rows={2}
              value={instructions}
              disabled={planning}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t(
                "Ex.: Divida por semana letiva e priorize estudos de caso práticos",
                "E.g., Split by teaching week and prioritize practical case studies"
              )}
              className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <div className="rounded border border-line bg-surface-2 p-4">
            <label
              htmlFor="batch-rights-ack"
              className="flex cursor-pointer items-start gap-3 text-sm text-ink"
            >
              <input
                id="batch-rights-ack"
                type="checkbox"
                checked={rightsAck}
                disabled={planning}
                required
                onChange={(e) => setRightsAck(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-line-strong bg-surface accent-ink"
              />
              <span>
                <strong className="font-bold">
                  {t(
                    "Tenho direito de usar este material *",
                    "I have the right to use this material *"
                  )}
                </strong>
                <span className="block text-xs text-muted">
                  {t(
                    "Confirmo que o conteúdo enviado é de minha autoria ou possui permissão de uso pedagógico.",
                    "I confirm that the submitted content is my own or is authorized for educational use."
                  )}
                </span>
              </span>
            </label>
          </div>

          <div
            role="status"
            aria-live="polite"
            className={planning ? "flex items-center gap-2 text-xs text-muted" : "sr-only"}
          >
            {planning && (
              <>
                <LoaderCircle size={15} className="animate-spin text-trail-text" aria-hidden="true" />
                <span>
                  {t(
                    "Analisando o material e propondo a divisão em módulos…",
                    "Analyzing the material and proposing modules…"
                  )}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={onCancel}
              disabled={planning}
              className="btn btn-gh"
            >
              {t("Cancelar", "Cancel")}
            </button>
            <button
              type="submit"
              disabled={planning || subjects.length === 0}
              aria-busy={planning}
              className="btn btn-pri"
            >
              {planning ? (
                <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={18} aria-hidden="true" />
              )}
              {t("Propor módulos", "Propose modules")}
            </button>
          </div>
        </form>
      )}

      {step === 2 && (
        <section aria-labelledby="batch-review-heading" className="space-y-5">
          <div className="card space-y-3 p-6">
            <h2 id="batch-review-heading" className="h-sec text-ink">
              {t("2. Revisar a proposta", "2. Review proposal")}
            </h2>
            <p className="text-sm text-muted">
              {t(
                "Desmarque aulas que não quiser criar agora e ajuste títulos, objetivos ou tópicos antes de gerar os rascunhos.",
                "Uncheck any lessons you do not want to create right now and adjust titles, objectives, or topics before creating drafts."
              )}
            </p>
            {isMockProposal && (
              <div
                role="status"
                className="rounded border border-line bg-surface-2 px-3.5 py-2.5 text-xs text-muted"
              >
                {t(
                  "Modo de demonstração: divisão automática do material, sem IA real",
                  "Demo mode: automatic split of the material, without live AI"
                )}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {proposals.map((item, idx) => {
              const topics = splitLines(item.topicsText);
              const missingTitle = item.included && !item.title.trim();
              const invalidTopics = item.included && (topics.length < 1 || topics.length > 10);
              const excerptPreview =
                item.sourceExcerpt.length > 600
                  ? `${item.sourceExcerpt.slice(0, 600)}…`
                  : item.sourceExcerpt;

              return (
                <div
                  key={item.key}
                  className={`card space-y-4 p-5 ${!item.included ? "opacity-70" : ""}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor={`batch-include-${idx}`}
                      className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-bold text-ink"
                    >
                      <input
                        id={`batch-include-${idx}`}
                        type="checkbox"
                        checked={item.included}
                        onChange={(e) =>
                          updateProposal(item.key, { included: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-line-strong bg-surface accent-ink"
                      />
                      <span>{t("Incluir", "Include")}</span>
                    </label>
                    <span className="tag tag-mid num">
                      {t(`Módulo ${idx + 1}`, `Module ${idx + 1}`)}
                    </span>
                  </div>

                  {(missingTitle || invalidTopics) && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 border-l-2 border-trail py-1.5 pl-3 text-xs font-semibold text-trail-text"
                    >
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        {missingTitle
                          ? t(
                              "Informe o título deste módulo ou desmarque “Incluir”.",
                              "Enter a title for this module or uncheck “Include”."
                            )
                          : t(
                              "Informe entre 1 e 10 tópicos (um por linha).",
                              "Enter between 1 and 10 topics (one per line)."
                            )}
                      </span>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor={`batch-title-${idx}`}
                      className="block text-sm font-bold text-ink"
                    >
                      {t("Título da aula *", "Lesson title *")}
                    </label>
                    <input
                      id={`batch-title-${idx}`}
                      type="text"
                      value={item.title}
                      disabled={!item.included}
                      onChange={(e) => updateProposal(item.key, { title: e.target.value })}
                      className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`batch-objective-${idx}`}
                      className="block text-sm font-bold text-ink"
                    >
                      {t("Objetivo da aula", "Lesson objective")}
                    </label>
                    <textarea
                      id={`batch-objective-${idx}`}
                      rows={2}
                      value={item.objective}
                      disabled={!item.included}
                      onChange={(e) => updateProposal(item.key, { objective: e.target.value })}
                      className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`batch-topics-${idx}`}
                      className="block text-sm font-bold text-ink"
                    >
                      {t("Tópicos (um por linha, 1 a 10) *", "Topics (one per line, 1 to 10) *")}
                    </label>
                    <textarea
                      id={`batch-topics-${idx}`}
                      rows={3}
                      value={item.topicsText}
                      disabled={!item.included}
                      onChange={(e) => updateProposal(item.key, { topicsText: e.target.value })}
                      className="field mt-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>

                  <details className="rounded border border-line bg-surface-2 px-3.5 py-2.5 text-xs text-muted">
                    <summary className="cursor-pointer font-semibold text-ink">
                      {lang === "en"
                        ? `Material excerpt: ${item.sourceExcerpt.length.toLocaleString("en-US")} characters`
                        : `Trecho do material: ${item.sourceExcerpt.length.toLocaleString("pt-BR")} caracteres`}
                    </summary>
                    <p className="mt-2 whitespace-pre-wrap text-xs text-muted">
                      {excerptPreview ||
                        t(
                          "Nenhum trecho específico vinculado.",
                          "No specific excerpt attached."
                        )}
                    </p>
                  </details>
                </div>
              );
            })}
          </div>

          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="btn btn-gh"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {t("Voltar", "Back")}
            </button>

            <button
              type="button"
              onClick={handleStartCreation}
              disabled={!canCreateBatch}
              className="btn btn-pri disabled:cursor-not-allowed disabled:opacity-60"
            >
              {includedProposals.length === 1
                ? t("Criar 1 rascunho", "Create 1 draft")
                : t(
                    `Criar ${includedProposals.length} rascunhos`,
                    `Create ${includedProposals.length} drafts`
                  )}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section aria-labelledby="batch-creating-heading" className="card space-y-5 p-6">
          <div>
            <h2 id="batch-creating-heading" className="h-sec text-ink">
              {t("3. Criando", "3. Creating")}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {isCreating
                ? t(
                    "Criando um rascunho por aula e gerando o esboço de cada um em sequência…",
                    "Creating one draft per lesson and generating each outline in sequence…"
                  )
                : t(
                    "Processamento concluído. Confira o resultado de cada módulo abaixo.",
                    "Processing complete. Review the status of each module below."
                  )}
            </p>
          </div>

          {quotaStopped && (
            <div
              role="alert"
              className="flex items-start gap-2 border-l-2 border-trail py-2 pl-4 text-sm text-trail-text"
            >
              <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                {t(
                  "O limite de geração da IA foi atingido. A geração automática de esboços foi interrompida para os módulos seguintes, mas os rascunhos continuaram sendo criados para que você possa gerar cada esboço depois.",
                  "The AI generation limit was reached. Automatic outline generation stopped for the remaining modules, while their drafts were still created so you can generate each outline later."
                )}
              </span>
            </div>
          )}

          <div
            role="status"
            aria-live="polite"
            aria-atomic="false"
            aria-busy={isCreating}
          >
            <ul className="divide-y divide-line rounded border border-line bg-surface-2 px-4">
              {creationItems.map((item, idx) => (
                <li
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-ink">
                      {idx + 1}. {item.title}
                    </span>
                    {item.draftId != null && (
                      <span className="num ml-2 text-xs text-muted">#{item.draftId}</span>
                    )}
                  </div>
                  <div>{renderStageBadge(item)}</div>
                </li>
              ))}
            </ul>
          </div>

          {batchFinished && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-sm font-bold text-ink" role="status">
                {createdDraftIds.length === 1
                  ? t("1 módulo criado", "1 module created")
                  : t(
                      `${createdDraftIds.length} módulos criados`,
                      `${createdDraftIds.length} modules created`
                    )}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {createdDraftIds.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="btn btn-gh"
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    {t("Voltar à proposta", "Back to proposal")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDone(createdDraftIds)}
                  className="btn btn-pri"
                >
                  {t("Ver rascunhos", "View drafts")}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

/*
Fluxo em 3 passos para criar vários módulos de uma vez a partir de um único
material (PDF ou texto colado):
1) Material -> IA propõe lista de aulas;
2) Revisar a proposta -> professor edita/desmarca aulas;
3) Criando -> cria cada rascunho e gera seu esboço em sequência.
*/
import { ArrowLeft, ArrowRight, ChevronDown, Sparkles, TriangleAlert } from "lucide-react";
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
import { plural } from "../../services/format";
import { Aviso } from "../entrada/Aviso";
import { Marca } from "../ui/Relevo";
import { MAX_SOURCE_TEXT_CHARS, PdfExtractedMeta, PdfUploadButton, RodapeMaterial } from "./PdfUploadButton";
import { ReceivingClasses } from "./ReceivingClasses";
import { Botao, Caixa, ErroBloco, Etapas, campo, rotulo, useTopoAoMudar } from "./pecas";
import "./autoria.css";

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
  const [falta, setFalta] = useState<{ campo: string; msg: string } | null>(null);

  // Passo 2 — Revisão
  const [proposals, setProposals] = useState<EditableModuleProposal[]>([]);
  const [isMockProposal, setIsMockProposal] = useState<boolean>(false);

  // Passo 3 — Criação em sequência
  const [creationItems, setCreationItems] = useState<BatchCreationStatus[]>([]);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [batchFinished, setBatchFinished] = useState<boolean>(false);
  const [quotaStopped, setQuotaStopped] = useState<boolean>(false);
  const [createdDraftIds, setCreatedDraftIds] = useState<number[]>([]);

  const etapaRef = useTopoAoMudar(step);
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

  // O erro de preenchimento aparece embaixo do campo, que recebe o foco.
  const falha = (campoId: string, pt: string, en: string) => {
    setFalta({ campo: campoId, msg: t(pt, en) });
    document.getElementById(campoId)?.focus();
  };

  const handlePropose = async (e: FormEvent) => {
    e.preventDefault();
    setPlanError(null);
    setFalta(null);

    if (!subjectId) {
      falha("batch-subject", "Escolha uma matéria.", "Choose a course.");
      return;
    }

    const cleanMaterial = sourceText.trim();
    if (!cleanMaterial) {
      falha("batch-source-text", "Envie um PDF ou cole o conteúdo da matéria.", "Upload a PDF or paste the course content.");
      return;
    }

    const parsedMax = Number(maxModules);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > MAX_PLAN_MODULES) {
      falha("batch-max-modules", `Escolha um número de 1 a ${MAX_PLAN_MODULES}.`, `Choose a number from 1 to ${MAX_PLAN_MODULES}.`);
      return;
    }

    if (!rightsAck) {
      falha("batch-rights-ack", "Confirme que você tem direito de usar este material.", "Confirm that you have the right to use this material.");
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
            "A IA não achou aulas neste material. Confira o texto enviado.",
            "The AI found no lessons in this material. Check the text you provided."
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

  const passos = [t("Material", "Material"), t("Proposta", "Proposal"), t("Criação", "Creation")].map((nome, i) => ({
    num: i + 1,
    nome,
    aberto: i + 1 <= step,
    feito: i + 1 < step || (i === 2 && batchFinished)
  }));

  const estado = (item: BatchCreationStatus): string => {
    switch (item.stage) {
      case "aguardando":
        return t("Na fila", "Waiting");
      case "criando_rascunho":
        return t("Criando o rascunho…", "Creating the draft…");
      case "gerando_esboco":
        return t("Escrevendo o esboço…", "Writing the outline…");
      case "pronto":
        return t("Pronto", "Ready");
      case "rascunho_sem_esboco":
        return t("Rascunho salvo, falta o esboço", "Draft saved, outline still missing");
      case "falhou":
        return [item.errorMessage, item.draftId != null && t("O rascunho ficou salvo.", "The draft was saved.")].filter(Boolean).join(" ");
    }
  };

  const aviso = (id: string) => falta?.campo === id && <Aviso id={`${id}-erro`} className="mt-2">{falta.msg}</Aviso>;
  const comErro = (id: string) => ({
    "aria-invalid": falta?.campo === id,
    "aria-describedby": falta?.campo === id ? `${id}-erro` : undefined
  });

  return (
    <div className="max-w-[860px]">
      <button type="button" onClick={onCancel} disabled={isCreating} className="btn btn-gh btn-sm">
        <ArrowLeft size={16} aria-hidden="true" />
        {t("Seus módulos", "Your modules")}
      </button>
      <h1 className="h-display mt-5 text-ink">{t("Vários módulos de um material", "Several modules from one document")}</h1>
      <p className="mt-2 max-w-[65ch] text-ink">
        {t(
          "A IA divide o material em aulas e cria um rascunho com esboço para cada uma. Depois você abre, revisa e publica um por um.",
          "The AI splits the material into lessons and creates a draft with an outline for each one. Then you open, review and publish them one by one."
        )}
      </p>

      <div className="mt-6">
        <Etapas titulo={t("Etapas da criação", "Creation steps")} passos={passos} atual={step} />
      </div>

      <div ref={etapaRef} tabIndex={-1} className="mt-8 outline-none">
      {step === 1 && (
        <form onSubmit={handlePropose} onChange={() => setFalta(null)} noValidate className="space-y-6">
          <div>
            <label htmlFor="batch-subject" className={rotulo}>{t("Matéria", "Course")}</label>
            <select
              id="batch-subject"
              value={subjectId}
              disabled={planning || subjects.length === 0}
              onChange={(e) => setSubjectId(Number(e.target.value))}
              className={campo}
              {...comErro("batch-subject")}
            >
              {subjects.length === 0 && <option value={0}>{t("Nenhuma matéria disponível", "No courses available")}</option>}
              {subjects.map((subj) => (
                <option key={subj.subject_id} value={subj.subject_id}>
                  {lang === "en" && subj.name_en ? subj.name_en : subj.name}
                </option>
              ))}
            </select>
            {aviso("batch-subject")}
            <ReceivingClasses subject={subjects.find((s) => s.subject_id === subjectId)} />
          </div>

          <div>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <label htmlFor="batch-source-text" className={rotulo}>{t("Material da matéria", "Course material")}</label>
              <PdfUploadButton disabled={planning} onText={handlePdfExtracted} />
            </div>
            <textarea
              id="batch-source-text"
              rows={10}
              maxLength={MAX_SOURCE_TEXT_CHARS}
              value={sourceText}
              disabled={planning}
              onChange={(e) => {
                setSourceText(e.target.value);
                if (appendTruncated && e.target.value.length < MAX_SOURCE_TEXT_CHARS) {
                  setAppendTruncated(false);
                }
              }}
              placeholder={t(
                "Envie um PDF ou cole aqui o plano de ensino, a ementa, a apostila ou as notas da matéria.",
                "Upload a PDF or paste the syllabus, course plan, handout or lecture notes."
              )}
              className={campo}
              aria-invalid={falta?.campo === "batch-source-text"}
              aria-describedby="batch-source-text-erro batch-source-text-footer"
            />
            {aviso("batch-source-text")}
            <RodapeMaterial texto={sourceText} pdf={pdfMeta} cortado={appendTruncated} id="batch-source-text-footer" />
            <Caixa id="batch-rights-ack" checked={rightsAck} disabled={planning} onChange={setRightsAck} className="mt-1">
              {t("O material é meu ou posso usá-lo para ensinar.", "The material is mine, or I'm allowed to use it for teaching.")}
            </Caixa>
            {aviso("batch-rights-ack")}
          </div>

          <div>
            <label htmlFor="batch-max-modules" className={rotulo}>{t("Quantos módulos, no máximo?", "How many modules at most?")}</label>
            <input
              id="batch-max-modules"
              type="number"
              min={1}
              max={MAX_PLAN_MODULES}
              step={1}
              value={maxModules}
              disabled={planning}
              onChange={(e) => setMaxModules(e.target.value)}
              className={`${campo} max-w-[140px]`}
              {...comErro("batch-max-modules")}
            />
            {aviso("batch-max-modules")}
          </div>

          <div>
            <label htmlFor="batch-instructions" className={rotulo}>
              {t("Pedidos para a IA", "Requests for the AI")}
              <span className="font-normal text-muted"> {t("(opcional)", "(optional)")}</span>
            </label>
            <textarea
              id="batch-instructions"
              rows={2}
              value={instructions}
              disabled={planning}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t("Ex.: divida por semana e use estudos de caso", "E.g., split by week and use case studies")}
              className={campo}
            />
          </div>

          <ErroBloco erro={planError} />
          <div>
            <Botao type="submit" espera={planning} disabled={planning || subjects.length === 0} icone={<Sparkles size={18} aria-hidden="true" />} className="btn-acc w-full sm:w-auto">
              {planning ? t("Dividindo em aulas…", "Splitting into lessons…") : t("Dividir em aulas", "Split into lessons")}
            </Botao>
            <p role="status" className={planning ? "mt-3 text-sm text-muted" : "sr-only"}>
              {planning && t("A IA está lendo o material. Pode levar um minuto.", "The AI is reading the material. This can take a minute.")}
            </p>
          </div>
        </form>
      )}

      {step === 2 && (
        <section aria-labelledby="batch-review-heading">
          <h2 id="batch-review-heading" className="h-sec text-ink">
            {plural(proposals.length, lang, ["aula encontrada", "aulas encontradas"], ["lesson found", "lessons found"])}
          </h2>
          <p className="mt-1 max-w-[65ch] text-muted">
            {t("Desmarque o que não quer criar agora e ajuste títulos e tópicos.", "Uncheck what you don't want to create now, and adjust titles and topics.")}
            {isMockProposal && ` ${t("Demonstração: o material foi dividido sem IA.", "Demo: the material was split without AI.")}`}
          </p>

          <ul className="mt-2 divide-y divide-line">
            {proposals.map((item, idx) => {
              const topics = splitLines(item.topicsText);
              const semTitulo = item.included && !item.title.trim();
              const topicosRuins = item.included && (topics.length < 1 || topics.length > 10);
              const excerptPreview =
                item.sourceExcerpt.length > 600
                  ? `${item.sourceExcerpt.slice(0, 600)}…`
                  : item.sourceExcerpt;

              return (
                <li key={item.key} className="py-4">
                  <Caixa id={`batch-include-${idx}`} checked={item.included} onChange={(included) => updateProposal(item.key, { included })}>
                    <span className={`font-semibold ${item.included ? "" : "text-muted"}`}>
                      {idx + 1}. {item.included ? t("Criar este módulo", "Create this module") : item.title || t("Sem título", "Untitled")}
                    </span>
                  </Caixa>

                  {item.included && (
                    <div className="mt-2 space-y-4 sm:pl-8">
                      <div>
                        <label htmlFor={`batch-title-${idx}`} className={rotulo}>{t("Título da aula", "Lesson title")}</label>
                        <input id={`batch-title-${idx}`} type="text" value={item.title} onChange={(e) => updateProposal(item.key, { title: e.target.value })} className={campo} aria-invalid={semTitulo} />
                        {semTitulo && <Aviso className="mt-2">{t("Escreva um título ou desmarque o módulo.", "Enter a title or uncheck the module.")}</Aviso>}
                      </div>
                      <div>
                        <label htmlFor={`batch-topics-${idx}`} className={rotulo}>
                          {t("Tópicos", "Topics")}
                          <span className="font-normal text-muted"> {t("(um por linha, até 10)", "(one per line, up to 10)")}</span>
                        </label>
                        <textarea id={`batch-topics-${idx}`} rows={3} value={item.topicsText} onChange={(e) => updateProposal(item.key, { topicsText: e.target.value })} className={campo} aria-invalid={topicosRuins} />
                        {topicosRuins && <Aviso className="mt-2">{t("Escreva de 1 a 10 tópicos, um por linha.", "Enter 1 to 10 topics, one per line.")}</Aviso>}
                      </div>
                      <div>
                        <label htmlFor={`batch-objective-${idx}`} className={rotulo}>
                          {t("Objetivo", "Objective")}
                          <span className="font-normal text-muted"> {t("(opcional)", "(optional)")}</span>
                        </label>
                        <textarea id={`batch-objective-${idx}`} rows={2} value={item.objective} onChange={(e) => updateProposal(item.key, { objective: e.target.value })} className={campo} />
                      </div>
                      {excerptPreview && (
                        <details>
                          <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 text-ink [&::-webkit-details-marker]:hidden">
                            <ChevronDown size={18} className="abre shrink-0" aria-hidden="true" />
                            {t("Trecho do material usado nesta aula", "Material used for this lesson")}
                          </summary>
                          <p className="max-w-[72ch] whitespace-pre-wrap pb-2 text-sm text-muted">{excerptPreview}</p>
                        </details>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-6">
            <Botao onClick={handleStartCreation} disabled={!canCreateBatch} className="btn-acc w-full sm:w-auto">
              {t("Criar", "Create")} {plural(includedProposals.length, lang, ["rascunho", "rascunhos"], ["draft", "drafts"])}
              <ArrowRight size={18} aria-hidden="true" />
            </Botao>
            <button type="button" onClick={() => setStep(1)} className="btn btn-gh w-full sm:w-auto">
              {t("Voltar ao material", "Back to the material")}
            </button>
            {!canCreateBatch && (
              <p className="text-sm text-muted">
                {includedProposals.length === 0
                  ? t("Marque pelo menos um módulo.", "Check at least one module.")
                  : t("Corrija antes os módulos com aviso.", "Fix the flagged modules first.")}
              </p>
            )}
          </div>
        </section>
      )}

      {step === 3 && (
        <section aria-labelledby="batch-creating-heading">
          <h2 id="batch-creating-heading" className="h-sec text-ink" role="status">
            {isCreating
              ? t("Criando os rascunhos", "Creating the drafts")
              : plural(createdDraftIds.length, lang, ["rascunho criado", "rascunhos criados"], ["draft created", "drafts created"])}
          </h2>
          {isCreating && (
            <p className="mt-1 text-muted">{t("Fique nesta página até terminar.", "Stay on this page until it's done.")}</p>
          )}

          {quotaStopped && (
            <Aviso className="mt-3">
              {t(
                "O limite de uso da IA acabou no meio. Os rascunhos restantes foram salvos sem esboço: você gera cada um depois.",
                "The AI usage limit was reached partway through. The remaining drafts were saved without an outline: you can generate each one later."
              )}
            </Aviso>
          )}

          <ul role="status" aria-live="polite" aria-atomic="false" aria-busy={isCreating} className="mt-3 divide-y divide-line">
            {creationItems.map((item) => {
              const andando = item.stage === "criando_rascunho" || item.stage === "gerando_esboco";
              return (
                <li key={item.key} className="flex items-start gap-3 py-3.5">
                  {item.stage === "falhou"
                    ? <TriangleAlert size={18} className="mt-[3px] shrink-0 text-ink" aria-hidden="true" />
                    : <Marca estado={item.stage === "pronto" ? "feita" : andando ? "agora" : "falta"} className="mt-[3px] h-[18px] w-[18px]" />}
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{item.title}</p>
                    <p className="text-sm text-muted">{estado(item)}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          {batchFinished && (
            <div className="flex flex-wrap gap-3 border-t border-line pt-6">
              <button type="button" onClick={() => onDone(createdDraftIds)} className="btn btn-acc w-full sm:w-auto">
                {t("Ver seus módulos", "View your modules")}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
              {createdDraftIds.length === 0 && (
                <button type="button" onClick={() => setStep(2)} className="btn btn-gh w-full sm:w-auto">
                  {t("Voltar à proposta", "Back to the proposal")}
                </button>
              )}
            </div>
          )}
        </section>
      )}
      </div>
    </div>
  );
};

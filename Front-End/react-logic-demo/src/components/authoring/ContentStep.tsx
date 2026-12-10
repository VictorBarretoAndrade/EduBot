import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Info,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw
} from "lucide-react";
import { FormEvent, useState } from "react";
import { useT } from "../../i18n";
import {
  AnswerLetter,
  AuthoringBlock,
  AuthoringSubject,
  Draft,
  DraftMedia,
  DraftQuestion,
  OutlineCompetency,
  ParsedAuthoringError,
  generateDraftQuestions,
  generateDraftSection,
  parseAuthoringError,
  searchDraftMedia,
  updateDraftMedia,
  updateDraftQuestions,
  updateDraftSection
} from "../../services/authoring";
import { useToast } from "../ui/Toast";

interface ContentStepProps {
  draft: Draft;
  subject?: AuthoringSubject;
  reviewedQuestions: ReadonlySet<number>;
  onMarkQuestionReviewed: (index: number) => void;
  onDraftUpdated: (draft: Draft) => void;
  onGoToPublish: () => void;
}

const LETTERS: AnswerLetter[] = ["a", "b", "c", "d"];

const safeHttpUrl = (raw: string): string | null => {
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" || u.protocol === "https:") return u.toString();
    return null;
  } catch {
    return null;
  }
};

const cloneBlock = (b: AuthoringBlock): AuthoringBlock => {
  switch (b.kind) {
    case "list":
      return { ...b, items: [...b.items] };
    case "carousel":
      return { ...b, items: b.items.map((item) => ({ ...item })) };
    case "accordion":
      return { ...b, items: b.items.map((item) => ({ ...item })) };
    default:
      return { ...b };
  }
};

export const ContentStep = ({
  draft,
  subject,
  reviewedQuestions,
  onMarkQuestionReviewed,
  onDraftUpdated,
  onGoToPublish
}: ContentStepProps) => {
  const t = useT();
  const toast = useToast();

  const outline = draft.package?.outline;
  const sectionsMap = draft.package?.sections ?? {};
  const questions = draft.package?.questions ?? [];
  const mediaList = draft.package?.media ?? [];

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<ParsedAuthoringError | null>(null);

  // Edição de seção
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingBlocks, setEditingBlocks] = useState<AuthoringBlock[]>([]);

  // Edição de questão
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);
  const [questionForm, setQuestionForm] = useState<DraftQuestion | null>(null);

  // Adição de mídia própria do professor
  const [customUrl, setCustomUrl] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customKind, setCustomKind] = useState<"link" | "video" | "leitura" | "podcast">("link");

  const busy = busyKey !== null;

  const competencyTitle = (comp: OutlineCompetency): string => {
    if (comp.existing_id != null) {
      const found = subject?.competencies.find((c) => c.id === comp.existing_id);
      return found ? found.description : `#${comp.existing_id}`;
    }
    return comp.new || comp.ref;
  };

  // --- Seções ---
  const handleRegenerateSection = async (sectionId: string) => {
    setError(null);
    setBusyKey(`regen-sec-${sectionId}`);
    try {
      const updated = await generateDraftSection(draft.draft_id, sectionId);
      onDraftUpdated(updated);
      if (editingSectionId === sectionId) {
        setEditingSectionId(null);
      }
      toast.success(t("Seção regenerada.", "Section regenerated."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyKey(null);
    }
  };

  const startEditSection = (sectionId: string) => {
    const currentBlocks = sectionsMap[sectionId]?.blocks ?? [];
    setEditingSectionId(sectionId);
    setEditingBlocks(currentBlocks.map(cloneBlock));
  };

  const updateEditedBlock = (idx: number, next: AuthoringBlock) => {
    setEditingBlocks((prev) => prev.map((b, i) => (i === idx ? next : b)));
  };

  const handleSaveSection = async (sectionId: string) => {
    setError(null);
    setBusyKey(`save-sec-${sectionId}`);
    try {
      const sanitized = editingBlocks.map((b): AuthoringBlock => {
        if (b.kind === "list") {
          const items = b.items.map((s) => s.trim()).filter(Boolean);
          return { ...b, items: items.length > 0 ? items : ["-"] };
        }
        return b;
      });
      const updated = await updateDraftSection(draft.draft_id, sectionId, sanitized);
      onDraftUpdated(updated);
      setEditingSectionId(null);
      toast.success(t("Seção salva.", "Section saved."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyKey(null);
    }
  };

  // --- Questões ---
  const handleRegenerateQuestions = async () => {
    setError(null);
    setBusyKey("regen-questions");
    try {
      const updated = await generateDraftQuestions(draft.draft_id);
      onDraftUpdated(updated);
      setEditingQuestionIdx(null);
      toast.success(t("Questões regeneradas.", "Questions regenerated."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyKey(null);
    }
  };

  const persistQuestions = async (nextQuestions: DraftQuestion[], actionKey: string) => {
    setError(null);
    setBusyKey(actionKey);
    try {
      const updated = await updateDraftQuestions(draft.draft_id, nextQuestions);
      onDraftUpdated(updated);
      return true;
    } catch (err) {
      setError(parseAuthoringError(err, t));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleQuestionAccepted = async (qIndex: number, accepted: boolean) => {
    const next = questions.map((q, idx) => (idx === qIndex ? { ...q, accepted } : q));
    await persistQuestions(next, `toggle-q-${qIndex}`);
  };

  const startEditQuestion = (qIndex: number) => {
    const q = questions[qIndex];
    if (!q) return;
    const alts = [...(q.alternatives?.alternatives ?? ["", "", "", ""])];
    while (alts.length < 4) alts.push("");
    setEditingQuestionIdx(qIndex);
    setQuestionForm({
      ...q,
      alternatives: { alternatives: alts.slice(0, 4) }
    });
  };

  const handleSaveEditedQuestion = async () => {
    if (editingQuestionIdx === null || !questionForm) return;
    const cleanStatement = questionForm.statement.trim();
    const cleanAlts = questionForm.alternatives.alternatives.map((a) => a.trim());
    if (!cleanStatement || cleanAlts.some((a) => !a)) {
      setError({
        message: t(
          "Preencha o enunciado e as 4 alternativas da questão.",
          "Fill in the statement and all 4 alternatives for the question."
        ),
        details: []
      });
      return;
    }
    const cleanQuestion: DraftQuestion = {
      competency_ref: questionForm.competency_ref,
      statement: cleanStatement,
      alternatives: { alternatives: cleanAlts },
      answer: questionForm.answer,
      difficulty: questionForm.difficulty,
      rationale: questionForm.rationale?.trim() ?? "",
      judge: questionForm.judge,
      accepted: questionForm.accepted
    };
    const next = questions.map((q, idx) => (idx === editingQuestionIdx ? cleanQuestion : q));
    const ok = await persistQuestions(next, `save-q-${editingQuestionIdx}`);
    if (ok) {
      onMarkQuestionReviewed(editingQuestionIdx);
      setEditingQuestionIdx(null);
      setQuestionForm(null);
      toast.success(t("Questão atualizada.", "Question updated."));
    }
  };

  // --- Mídias ---
  const handleSearchMedia = async () => {
    setError(null);
    setBusyKey("search-media");
    try {
      const updated = await searchDraftMedia(draft.draft_id);
      onDraftUpdated(updated);
      toast.success(t("Busca de mídias concluída.", "Media search completed."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyKey(null);
    }
  };

  const persistMedia = async (nextMedia: DraftMedia[], actionKey: string) => {
    setError(null);
    setBusyKey(actionKey);
    try {
      const updated = await updateDraftMedia(draft.draft_id, nextMedia);
      onDraftUpdated(updated);
      return true;
    } catch (err) {
      setError(parseAuthoringError(err, t));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleMediaAccepted = async (mediaIdx: number, accepted: boolean) => {
    const next = mediaList.map((m, idx) => (idx === mediaIdx ? { ...m, accepted } : m));
    await persistMedia(next, `toggle-m-${mediaIdx}`);
  };

  const handleAddCustomMedia = async (e: FormEvent) => {
    e.preventDefault();
    const validUrl = safeHttpUrl(customUrl.trim());
    if (!validUrl) {
      setError({
        message: t(
          "Informe uma URL válida começando com https:// ou http://.",
          "Enter a valid URL starting with https:// or http://."
        ),
        details: []
      });
      return;
    }
    const parsedUrl = new URL(validUrl);
    const isYoutube =
      parsedUrl.hostname.includes("youtube.com") || parsedUrl.hostname.includes("youtu.be");
    const inferredKind =
      customKind === "link" && isYoutube ? "video" : customKind;
    const existingIds = new Set(mediaList.map((m) => m.id));
    let n = mediaList.length + 1;
    while (existingIds.has(`m${n}`)) n += 1;

    const newItem: DraftMedia = {
      id: `m${n}`,
      section_id: outline?.sections[0]?.id ?? null,
      competency_ref: outline?.competencies[0]?.ref ?? null,
      kind: inferredKind,
      title: customTitle.trim() || parsedUrl.hostname,
      url: validUrl,
      source: isYoutube ? "youtube" : "professor",
      accepted: true
    };

    const ok = await persistMedia([...mediaList, newItem], "add-custom-media");
    if (ok) {
      setCustomUrl("");
      setCustomTitle("");
      toast.success(t("Link adicionado e aceito.", "Link added and accepted."));
    }
  };

  const difficultyLabel = (d: number): string => {
    if (d <= 1) return t("Fácil (1)", "Easy (1)");
    if (d === 2) return t("Média (2)", "Medium (2)");
    return t("Difícil (3)", "Hard (3)");
  };

  const calloutLabel = (variant: "atencao" | "exemplo" | "dica" | "nota"): string => {
    switch (variant) {
      case "atencao":
        return t("Atenção", "Warning");
      case "exemplo":
        return t("Exemplo", "Example");
      case "dica":
        return t("Dica", "Tip");
      case "nota":
        return t("Nota", "Note");
    }
  };

  const renderBlockReadOnly = (block: AuthoringBlock, idx: number) => {
    switch (block.kind) {
      case "paragraph":
        return (
          <p key={idx} className="text-sm leading-relaxed text-slate-700">
            {block.text}
          </p>
        );
      case "list":
        return block.ordered ? (
          <ol key={idx} className="list-decimal space-y-1 pl-6 text-sm text-slate-700">
            {block.items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ol>
        ) : (
          <ul key={idx} className="list-disc space-y-1 pl-6 text-sm text-slate-700">
            {block.items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        );
      case "callout":
        return (
          <div
            key={idx}
            className="rounded-[8px] border border-indigo-200 bg-indigo-50/60 p-3.5 text-sm text-slate-800"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-900">
              <Info size={14} aria-hidden="true" />
              <span>{calloutLabel(block.variant)}</span>
              {block.title && <span>· {block.title}</span>}
            </div>
            <p className="mt-1">{block.text}</p>
          </div>
        );
      case "code":
        return (
          <div key={idx} className="overflow-hidden rounded-[8px] border border-slate-800 bg-slate-900">
            {block.language && (
              <div className="border-b border-slate-800 px-3 py-1 font-mono text-xs text-slate-400">
                {block.language}
              </div>
            )}
            <pre className="overflow-x-auto p-3.5 font-mono text-xs text-slate-100">
              <code>{block.text}</code>
            </pre>
          </div>
        );
      case "formula":
        return (
          <div
            key={idx}
            className="rounded-[8px] border border-line bg-slate-50 p-3 font-mono text-sm text-ink"
          >
            <span className="mr-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs font-bold">
              LaTeX
            </span>
            {block.latex}
          </div>
        );
      case "image":
        return (
          <figure key={idx} className="rounded-[8px] border border-line bg-slate-50 p-3">
            <img
              src={block.src}
              alt={block.alt ?? ""}
              className="max-h-60 rounded object-contain"
            />
            <figcaption className="mt-1.5 text-xs text-muted">
              {block.alt || block.src}
            </figcaption>
          </figure>
        );
      case "carousel":
        return (
          <div key={idx} className="space-y-2 rounded-[8px] border border-line bg-slate-50 p-3">
            <div className="text-xs font-bold uppercase text-muted">
              {t("Carrossel", "Carousel")}
            </div>
            {block.items.map((slide, i) => (
              <div key={i} className="rounded border border-line bg-white p-2.5 text-sm">
                {slide.title && <div className="font-bold text-ink">{slide.title}</div>}
                <p className="text-slate-700">{slide.text}</p>
              </div>
            ))}
          </div>
        );
      case "accordion":
        return (
          <div key={idx} className="space-y-2 rounded-[8px] border border-line bg-slate-50 p-3">
            <div className="text-xs font-bold uppercase text-muted">
              {t("Acordeão", "Accordion")}
            </div>
            {block.items.map((item, i) => (
              <div key={i} className="rounded border border-line bg-white p-2.5 text-sm">
                <div className="font-bold text-ink">{item.title}</div>
                <p className="mt-1 text-slate-700">{item.body}</p>
              </div>
            ))}
          </div>
        );
    }
  };

  // Agrupa questões por competência preservando índice global
  const compRefsInOutline = new Set((outline?.competencies ?? []).map((c) => c.ref));
  const groupedQuestions: { ref: string; title: string; items: { q: DraftQuestion; idx: number }[] }[] =
    (outline?.competencies ?? []).map((comp) => ({
      ref: comp.ref,
      title: competencyTitle(comp),
      items: questions
        .map((q, idx) => ({ q, idx }))
        .filter((entry) => entry.q.competency_ref === comp.ref)
    }));

  const orphanQuestions = questions
    .map((q, idx) => ({ q, idx }))
    .filter((entry) => !compRefsInOutline.has(entry.q.competency_ref));
  if (orphanQuestions.length > 0) {
    groupedQuestions.push({
      ref: "outras",
      title: t("Outras competências", "Other learning outcomes"),
      items: orphanQuestions
    });
  }

  return (
    <div className="space-y-8">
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

      {/* 1. Seções de conteúdo */}
      <section aria-labelledby="content-sections-heading" className="space-y-4">
        <div className="rounded-[8px] border border-line bg-white p-6 shadow-soft">
          <h2 id="content-sections-heading" className="text-xl font-bold text-ink">
            {t("3. Revisão de conteúdo, questões e mídias", "3. Review content, questions, and media")}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t(
              "Confira os blocos de cada seção, valide as questões avaliadas pelo juiz e escolha os materiais externos complementares.",
              "Check each section's blocks, validate judge-reviewed questions, and select supplementary external resources."
            )}
          </p>
        </div>

        {(outline?.sections ?? []).map((sec, secIdx) => {
          const secData = sectionsMap[sec.id];
          const blocks = secData?.blocks ?? [];
          const warnings = secData?.warnings ?? [];
          const isEditing = editingSectionId === sec.id;
          const isRegenBusy = busyKey === `regen-sec-${sec.id}`;
          const isSaveBusy = busyKey === `save-sec-${sec.id}`;

          return (
            <div
              key={sec.id}
              className="rounded-[8px] border border-line bg-white p-6 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="font-bold uppercase text-brand">
                      {t(`Seção ${secIdx + 1}`, `Section ${secIdx + 1}`)}
                    </span>
                    <span>· {sec.competency_ref}</span>
                    <span>· Bloom: {sec.bloom}</span>
                  </div>
                  <h3 className="mt-1 text-lg font-bold text-ink">{sec.heading}</h3>
                  {sec.goal && <p className="text-xs text-muted">{sec.goal}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRegenerateSection(sec.id)}
                    disabled={busy}
                    aria-busy={isRegenBusy}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line bg-white px-3 text-xs font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                  >
                    {isRegenBusy ? (
                      <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={14} aria-hidden="true" />
                    )}
                    {t("Regenerar", "Regenerate")}
                  </button>
                  {!isEditing && blocks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startEditSection(sec.id)}
                      disabled={busy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-indigo-50 px-3 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                    >
                      <Pencil size={14} aria-hidden="true" />
                      {t("Editar", "Edit")}
                    </button>
                  )}
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="mt-4 rounded-[8px] border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle size={16} className="shrink-0 text-amber-700" aria-hidden="true" />
                    <span>{t("Avisos da geração", "Generation warnings")}</span>
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-6 text-xs">
                    {warnings.map((w, wIdx) => (
                      <li key={wIdx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {blocks.length === 0 ? (
                <p className="mt-4 text-sm text-muted">
                  {t(
                    "Esta seção ainda não possui blocos gerados. Clique em “Regenerar”.",
                    "This section has no generated blocks yet. Click “Regenerate”."
                  )}
                </p>
              ) : isEditing ? (
                <div className="mt-4 space-y-4">
                  {editingBlocks.map((b, bIdx) => {
                    const fieldId = `edit-${sec.id}-block-${bIdx}`;
                    if (b.kind === "paragraph") {
                      return (
                        <div key={bIdx}>
                          <label htmlFor={fieldId} className="block text-xs font-bold text-ink">
                            {t(`Parágrafo #${bIdx + 1}`, `Paragraph #${bIdx + 1}`)}
                          </label>
                          <textarea
                            id={fieldId}
                            rows={3}
                            value={b.text}
                            disabled={busy}
                            onChange={(e) =>
                              updateEditedBlock(bIdx, { ...b, text: e.target.value })
                            }
                            className="mt-1 w-full rounded-[8px] border border-line bg-white p-2.5 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                          />
                        </div>
                      );
                    }
                    if (b.kind === "list") {
                      return (
                        <div key={bIdx}>
                          <label htmlFor={fieldId} className="block text-xs font-bold text-ink">
                            {t(
                              `Lista #${bIdx + 1} (um item por linha)`,
                              `List #${bIdx + 1} (one item per line)`
                            )}
                          </label>
                          <textarea
                            id={fieldId}
                            rows={4}
                            value={b.items.join("\n")}
                            disabled={busy}
                            onChange={(e) =>
                              updateEditedBlock(bIdx, {
                                ...b,
                                items: e.target.value.split(/\r?\n/)
                              })
                            }
                            className="mt-1 w-full rounded-[8px] border border-line bg-white p-2.5 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                          />
                        </div>
                      );
                    }
                    if (b.kind === "callout") {
                      return (
                        <div
                          key={bIdx}
                          className="space-y-2 rounded-[8px] border border-line bg-slate-50 p-3"
                        >
                          <div>
                            <label
                              htmlFor={`${fieldId}-title`}
                              className="block text-xs font-bold text-ink"
                            >
                              {t(
                                `Destaque (${calloutLabel(b.variant)}) — Título`,
                                `Callout (${calloutLabel(b.variant)}) — Title`
                              )}
                            </label>
                            <input
                              id={`${fieldId}-title`}
                              type="text"
                              value={b.title ?? ""}
                              disabled={busy}
                              onChange={(e) =>
                                updateEditedBlock(bIdx, {
                                  ...b,
                                  title: e.target.value || undefined
                                })
                              }
                              className="mt-1 h-9 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                            />
                          </div>
                          <div>
                            <label htmlFor={fieldId} className="block text-xs font-bold text-ink">
                              {t("Texto do destaque", "Callout text")}
                            </label>
                            <textarea
                              id={fieldId}
                              rows={3}
                              value={b.text}
                              disabled={busy}
                              onChange={(e) =>
                                updateEditedBlock(bIdx, { ...b, text: e.target.value })
                              }
                              className="mt-1 w-full rounded-[8px] border border-line bg-white p-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                            />
                          </div>
                        </div>
                      );
                    }
                    if (b.kind === "code") {
                      return (
                        <div key={bIdx}>
                          <label htmlFor={fieldId} className="block text-xs font-bold text-ink">
                            {t(`Código #${bIdx + 1}`, `Code #${bIdx + 1}`)}
                          </label>
                          <textarea
                            id={fieldId}
                            rows={4}
                            value={b.text}
                            disabled={busy}
                            onChange={(e) =>
                              updateEditedBlock(bIdx, { ...b, text: e.target.value })
                            }
                            className="mt-1 w-full rounded-[8px] border border-line bg-slate-900 p-2.5 font-mono text-xs text-slate-100 focus:border-brand focus:outline-none"
                          />
                        </div>
                      );
                    }
                    if (b.kind === "formula") {
                      return (
                        <div key={bIdx}>
                          <label htmlFor={fieldId} className="block text-xs font-bold text-ink">
                            {t(`Fórmula LaTeX #${bIdx + 1}`, `LaTeX formula #${bIdx + 1}`)}
                          </label>
                          <textarea
                            id={fieldId}
                            rows={2}
                            value={b.latex}
                            disabled={busy}
                            onChange={(e) =>
                              updateEditedBlock(bIdx, { ...b, latex: e.target.value })
                            }
                            className="mt-1 w-full rounded-[8px] border border-line bg-white p-2.5 font-mono text-sm text-ink focus:border-brand focus:outline-none"
                          />
                        </div>
                      );
                    }
                    if (b.kind === "image") {
                      return (
                        <div key={bIdx}>
                          <label htmlFor={fieldId} className="block text-xs font-bold text-ink">
                            {t(
                              `Texto alternativo da imagem (${b.src})`,
                              `Image alt text (${b.src})`
                            )}
                          </label>
                          <input
                            id={fieldId}
                            type="text"
                            value={b.alt ?? ""}
                            disabled={busy}
                            onChange={(e) =>
                              updateEditedBlock(bIdx, { ...b, alt: e.target.value })
                            }
                            className="mt-1 h-9 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                          />
                        </div>
                      );
                    }
                    if (b.kind === "carousel") {
                      return (
                        <div
                          key={bIdx}
                          className="space-y-2 rounded-[8px] border border-line bg-slate-50 p-3"
                        >
                          <div className="text-xs font-bold text-ink">
                            {t(`Carrossel #${bIdx + 1}`, `Carousel #${bIdx + 1}`)}
                          </div>
                          {b.items.map((slide, sIdx) => (
                            <div key={sIdx}>
                              <label
                                htmlFor={`${fieldId}-slide-${sIdx}`}
                                className="block text-xs text-muted"
                              >
                                {t(`Slide ${sIdx + 1}`, `Slide ${sIdx + 1}`)}
                              </label>
                              <textarea
                                id={`${fieldId}-slide-${sIdx}`}
                                rows={2}
                                value={slide.text}
                                disabled={busy}
                                onChange={(e) =>
                                  updateEditedBlock(bIdx, {
                                    ...b,
                                    items: b.items.map((it, i) =>
                                      i === sIdx ? { ...it, text: e.target.value } : it
                                    )
                                  })
                                }
                                className="mt-1 w-full rounded-[8px] border border-line bg-white p-2 text-sm text-ink"
                              />
                            </div>
                          ))}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={bIdx}
                        className="space-y-2 rounded-[8px] border border-line bg-slate-50 p-3"
                      >
                        <div className="text-xs font-bold text-ink">
                          {t(`Acordeão #${bIdx + 1}`, `Accordion #${bIdx + 1}`)}
                        </div>
                        {b.items.map((item, aIdx) => (
                          <div key={aIdx} className="space-y-1">
                            <label
                              htmlFor={`${fieldId}-acc-title-${aIdx}`}
                              className="block text-xs text-muted"
                            >
                              {t(`Item ${aIdx + 1} — Título`, `Item ${aIdx + 1} — Title`)}
                            </label>
                            <input
                              id={`${fieldId}-acc-title-${aIdx}`}
                              type="text"
                              value={item.title}
                              disabled={busy}
                              onChange={(e) =>
                                updateEditedBlock(bIdx, {
                                  ...b,
                                  items: b.items.map((it, i) =>
                                    i === aIdx ? { ...it, title: e.target.value } : it
                                  )
                                })
                              }
                              className="h-9 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink"
                            />
                            <label
                              htmlFor={`${fieldId}-acc-body-${aIdx}`}
                              className="block text-xs text-muted"
                            >
                              {t(`Item ${aIdx + 1} — Conteúdo`, `Item ${aIdx + 1} — Body`)}
                            </label>
                            <textarea
                              id={`${fieldId}-acc-body-${aIdx}`}
                              rows={2}
                              value={item.body}
                              disabled={busy}
                              onChange={(e) =>
                                updateEditedBlock(bIdx, {
                                  ...b,
                                  items: b.items.map((it, i) =>
                                    i === aIdx ? { ...it, body: e.target.value } : it
                                  )
                                })
                              }
                              className="w-full rounded-[8px] border border-line bg-white p-2 text-sm text-ink"
                            />
                          </div>
                        ))}
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingSectionId(null)}
                      disabled={busy}
                      className="h-9 rounded-[8px] border border-line bg-white px-4 text-xs font-bold text-ink transition hover:bg-slate-50"
                    >
                      {t("Cancelar", "Cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveSection(sec.id)}
                      disabled={busy}
                      aria-busy={isSaveBusy}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-brand px-4 text-xs font-bold text-white transition hover:opacity-95 disabled:bg-slate-300"
                    >
                      {isSaveBusy && (
                        <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                      )}
                      {t("Salvar seção", "Save section")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {blocks.map((block, bIdx) => renderBlockReadOnly(block, bIdx))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* 2. Questões agrupadas por competência */}
      <section
        aria-labelledby="content-questions-heading"
        className="space-y-4 rounded-[8px] border border-line bg-white p-6 shadow-soft"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div>
            <h3 id="content-questions-heading" className="text-lg font-bold text-ink">
              {t("Questões do quiz por competência", "Quiz questions by learning outcome")} (
              {questions.length})
            </h3>
            <p className="text-xs text-muted">
              {t(
                "Para publicar, cada competência exige ao menos 3 questões aceitas (≥ 2 fáceis/médias e ≥ 1 difícil).",
                "To publish, each learning outcome requires at least 3 accepted questions (≥ 2 easy/medium and ≥ 1 hard)."
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={handleRegenerateQuestions}
            disabled={busy}
            aria-busy={busyKey === "regen-questions"}
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line bg-white px-3.5 text-xs font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
          >
            {busyKey === "regen-questions" ? (
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={14} aria-hidden="true" />
            )}
            {t("Regenerar questões", "Regenerate questions")}
          </button>
        </div>

        {questions.length === 0 ? (
          <p className="text-sm text-muted">
            {t("Nenhuma questão gerada ainda.", "No questions generated yet.")}
          </p>
        ) : (
          <div className="space-y-6">
            {groupedQuestions.map((group) => (
              <div key={group.ref} className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-xs font-bold text-indigo-900">
                    {group.ref}
                  </span>
                  <h4 className="text-sm font-bold text-ink">{group.title}</h4>
                </div>

                {group.items.length === 0 ? (
                  <p className="text-xs text-muted">
                    {t(
                      "Nenhuma questão para esta competência.",
                      "No questions for this learning outcome."
                    )}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {group.items.map(({ q, idx }) => {
                      const judgeDisagrees = q.judge?.agrees === false;
                      const isReviewed = reviewedQuestions.has(idx);
                      const isEditingQ = editingQuestionIdx === idx && questionForm != null;
                      const alts = q.alternatives?.alternatives ?? [];

                      return (
                        <li
                          key={idx}
                          className="rounded-[8px] border border-line bg-slate-50/60 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-[8px] border border-line bg-white px-2.5 py-0.5 text-xs font-bold text-ink">
                                {difficultyLabel(q.difficulty)}
                              </span>

                              {judgeDisagrees ? (
                                <span className="inline-flex items-center gap-1 rounded-[8px] border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-950">
                                  {t("⚠ Conferir", "⚠ Check")}
                                  {q.judge?.answer
                                    ? ` (${t("juiz:", "judge:")} ${q.judge.answer.toUpperCase()})`
                                    : ""}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-[8px] border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                                  <CheckCircle2 size={13} aria-hidden="true" />
                                  {t("Confere", "Verified")}
                                </span>
                              )}

                              {judgeDisagrees && isReviewed && (
                                <span className="inline-flex items-center gap-1 rounded-[8px] border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-900">
                                  <Check size={12} aria-hidden="true" />
                                  {t("Revisada", "Reviewed")}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              {judgeDisagrees && !isReviewed && (
                                <button
                                  type="button"
                                  onClick={() => onMarkQuestionReviewed(idx)}
                                  disabled={busy}
                                  className="text-xs font-bold text-indigo-800 underline hover:text-indigo-950"
                                >
                                  {t("Marcar como conferida", "Mark as reviewed")}
                                </button>
                              )}

                              {!isEditingQ && (
                                <button
                                  type="button"
                                  onClick={() => startEditQuestion(idx)}
                                  disabled={busy}
                                  className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-line bg-white px-2.5 text-xs font-bold text-ink transition hover:bg-slate-50"
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                  {t("Editar", "Edit")}
                                </button>
                              )}

                              <label
                                htmlFor={`accept-q-${idx}`}
                                className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-ink"
                              >
                                <input
                                  id={`accept-q-${idx}`}
                                  type="checkbox"
                                  checked={q.accepted}
                                  disabled={busy}
                                  onChange={(e) =>
                                    handleToggleQuestionAccepted(idx, e.target.checked)
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-2 focus:ring-brand"
                                />
                                {t("Aceitar", "Accept")}
                              </label>
                            </div>
                          </div>

                          {isEditingQ && questionForm ? (
                            <div className="mt-4 space-y-3 border-t border-line pt-3">
                              <div>
                                <label
                                  htmlFor={`q-stmt-${idx}`}
                                  className="block text-xs font-bold text-ink"
                                >
                                  {t("Enunciado", "Statement")}
                                </label>
                                <textarea
                                  id={`q-stmt-${idx}`}
                                  rows={3}
                                  value={questionForm.statement}
                                  disabled={busy}
                                  onChange={(e) =>
                                    setQuestionForm({
                                      ...questionForm,
                                      statement: e.target.value
                                    })
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-line bg-white p-2.5 text-sm text-ink"
                                />
                              </div>

                              <div className="grid gap-2 md:grid-cols-2">
                                {LETTERS.map((letter, aIdx) => (
                                  <div key={letter}>
                                    <label
                                      htmlFor={`q-alt-${idx}-${letter}`}
                                      className="block text-xs font-bold text-ink"
                                    >
                                      {t(
                                        `Alternativa ${letter.toUpperCase()}`,
                                        `Option ${letter.toUpperCase()}`
                                      )}
                                    </label>
                                    <input
                                      id={`q-alt-${idx}-${letter}`}
                                      type="text"
                                      value={questionForm.alternatives.alternatives[aIdx] ?? ""}
                                      disabled={busy}
                                      onChange={(e) => {
                                        const copy = [...questionForm.alternatives.alternatives];
                                        copy[aIdx] = e.target.value;
                                        setQuestionForm({
                                          ...questionForm,
                                          alternatives: { alternatives: copy }
                                        });
                                      }}
                                      className="mt-1 h-9 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink"
                                    />
                                  </div>
                                ))}
                              </div>

                              <div className="grid gap-3 md:grid-cols-2">
                                <div>
                                  <label
                                    htmlFor={`q-ans-${idx}`}
                                    className="block text-xs font-bold text-ink"
                                  >
                                    {t("Alternativa correta", "Correct option")}
                                  </label>
                                  <select
                                    id={`q-ans-${idx}`}
                                    value={questionForm.answer}
                                    disabled={busy}
                                    onChange={(e) =>
                                      setQuestionForm({
                                        ...questionForm,
                                        answer: e.target.value as AnswerLetter
                                      })
                                    }
                                    className="mt-1 h-9 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink"
                                  >
                                    {LETTERS.map((l) => (
                                      <option key={l} value={l}>
                                        {l.toUpperCase()}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label
                                    htmlFor={`q-diff-${idx}`}
                                    className="block text-xs font-bold text-ink"
                                  >
                                    {t("Dificuldade", "Difficulty")}
                                  </label>
                                  <select
                                    id={`q-diff-${idx}`}
                                    value={questionForm.difficulty}
                                    disabled={busy}
                                    onChange={(e) =>
                                      setQuestionForm({
                                        ...questionForm,
                                        difficulty: Number(e.target.value)
                                      })
                                    }
                                    className="mt-1 h-9 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink"
                                  >
                                    <option value={1}>{t("1 — Fácil", "1 — Easy")}</option>
                                    <option value={2}>{t("2 — Média", "2 — Medium")}</option>
                                    <option value={3}>{t("3 — Difícil", "3 — Hard")}</option>
                                  </select>
                                </div>
                              </div>

                              <div>
                                <label
                                  htmlFor={`q-rat-${idx}`}
                                  className="block text-xs font-bold text-ink"
                                >
                                  {t("Justificativa", "Rationale")}
                                </label>
                                <textarea
                                  id={`q-rat-${idx}`}
                                  rows={2}
                                  value={questionForm.rationale ?? ""}
                                  disabled={busy}
                                  onChange={(e) =>
                                    setQuestionForm({
                                      ...questionForm,
                                      rationale: e.target.value
                                    })
                                  }
                                  className="mt-1 w-full rounded-[8px] border border-line bg-white p-2.5 text-sm text-ink"
                                />
                              </div>

                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingQuestionIdx(null);
                                    setQuestionForm(null);
                                  }}
                                  disabled={busy}
                                  className="h-9 rounded-[8px] border border-line bg-white px-3.5 text-xs font-bold text-ink"
                                >
                                  {t("Cancelar", "Cancel")}
                                </button>
                                <button
                                  type="button"
                                  onClick={handleSaveEditedQuestion}
                                  disabled={busy}
                                  aria-busy={busyKey === `save-q-${idx}`}
                                  className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-brand px-4 text-xs font-bold text-white disabled:bg-slate-300"
                                >
                                  {busyKey === `save-q-${idx}` && (
                                    <LoaderCircle
                                      size={14}
                                      className="animate-spin"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {t("Salvar questão", "Save question")}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-3 space-y-2">
                              <p className="text-sm font-semibold text-ink">{q.statement}</p>

                              <ul className="space-y-1.5">
                                {LETTERS.map((letter, aIdx) => {
                                  const isCorrect = q.answer === letter;
                                  return (
                                    <li
                                      key={letter}
                                      className={`flex flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-sm ${
                                        isCorrect
                                          ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                                          : "border-line bg-white text-slate-700"
                                      }`}
                                    >
                                      <span>
                                        <strong className="mr-1.5 uppercase">{letter})</strong>
                                        {alts[aIdx] ?? ""}
                                      </span>
                                      {isCorrect && (
                                        <span className="inline-flex items-center gap-1 rounded bg-emerald-200/80 px-2 py-0.5 text-xs font-bold text-emerald-950">
                                          <Check size={13} aria-hidden="true" />
                                          ✔ {t("correta", "correct")}
                                        </span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>

                              {q.rationale && (
                                <p className="pt-1 text-xs text-muted">
                                  <strong>{t("Justificativa:", "Rationale:")}</strong>{" "}
                                  {q.rationale}
                                </p>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Mídias complementares */}
      <section
        aria-labelledby="content-media-heading"
        className="space-y-4 rounded-[8px] border border-line bg-white p-6 shadow-soft"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div>
            <h3 id="content-media-heading" className="text-lg font-bold text-ink">
              {t("Mídias e materiais complementares", "Supplementary media and resources")} (
              {mediaList.length})
            </h3>
            <p className="text-xs text-muted">
              {t(
                "Selecione vídeos, leituras e links verificados ou adicione um link próprio.",
                "Select verified videos, readings, and links, or paste your own link."
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={handleSearchMedia}
            disabled={busy}
            aria-busy={busyKey === "search-media"}
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line bg-white px-3.5 text-xs font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
          >
            {busyKey === "search-media" ? (
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={14} aria-hidden="true" />
            )}
            {t("Buscar mídias", "Search media")}
          </button>
        </div>

        {mediaList.length === 0 ? (
          <p className="text-sm text-muted">
            {t("Nenhuma mídia encontrada até o momento.", "No media found yet.")}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {mediaList.map((item, mIdx) => {
              const href = safeHttpUrl(item.url);
              return (
                <li
                  key={item.id || mIdx}
                  className="flex flex-wrap items-start justify-between gap-4 py-3.5 first:pt-1 last:pb-1"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-bold uppercase text-slate-700">
                        {item.kind}
                      </span>
                      <span className="text-xs font-semibold text-muted">
                        {t("Fonte:", "Source:")} {item.source}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-ink">{item.title}</div>
                    {item.snippet && <p className="text-xs text-muted">{item.snippet}</p>}
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-brand underline hover:opacity-80"
                      >
                        <ExternalLink size={13} aria-hidden="true" />
                        {href}
                      </a>
                    )}
                  </div>

                  <label
                    htmlFor={`accept-media-${mIdx}`}
                    className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs font-bold text-ink"
                  >
                    <input
                      id={`accept-media-${mIdx}`}
                      type="checkbox"
                      checked={item.accepted}
                      disabled={busy}
                      onChange={(e) => handleToggleMediaAccepted(mIdx, e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-2 focus:ring-brand"
                    />
                    {t("Aceitar", "Accept")}
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        {/* Formulário para link próprio do professor */}
        <form
          onSubmit={handleAddCustomMedia}
          className="grid gap-3 rounded-[8px] border border-dashed border-line bg-slate-50 p-4 md:grid-cols-12"
        >
          <div className="md:col-span-5">
            <label htmlFor="custom-media-url" className="block text-xs font-bold text-ink">
              {t("Colar link próprio (URL)", "Paste your own link (URL)")}
            </label>
            <input
              id="custom-media-url"
              type="url"
              value={customUrl}
              disabled={busy}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="custom-media-title" className="block text-xs font-bold text-ink">
              {t("Título (opcional)", "Title (optional)")}
            </label>
            <input
              id="custom-media-title"
              type="text"
              value={customTitle}
              disabled={busy}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder={t("Ex.: Vídeo de apoio", "E.g., Reference video")}
              className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="custom-media-kind" className="block text-xs font-bold text-ink">
              {t("Tipo", "Type")}
            </label>
            <select
              id="custom-media-kind"
              value={customKind}
              disabled={busy}
              onChange={(e) =>
                setCustomKind(e.target.value as "link" | "video" | "leitura" | "podcast")
              }
              className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-2.5 text-sm text-ink focus:border-brand focus:outline-none"
            >
              <option value="link">{t("Link", "Link")}</option>
              <option value="video">{t("Vídeo", "Video")}</option>
              <option value="leitura">{t("Leitura", "Reading")}</option>
              <option value="podcast">{t("Podcast", "Podcast")}</option>
            </select>
          </div>

          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={busy || !customUrl.trim()}
              aria-busy={busyKey === "add-custom-media"}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[8px] bg-indigo-50 px-3 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
            >
              {busyKey === "add-custom-media" ? (
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Plus size={14} aria-hidden="true" />
              )}
              {t("Adicionar", "Add")}
            </button>
          </div>
        </form>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onGoToPublish}
          disabled={busy}
          className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-brand px-6 text-sm font-bold text-white transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:opacity-50"
        >
          {t("Ir para Publicar", "Proceed to Publish")}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

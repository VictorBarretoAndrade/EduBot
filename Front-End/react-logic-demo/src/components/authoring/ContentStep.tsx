import { ArrowRight, Check, ExternalLink, Pencil, Plus, RefreshCw } from "lucide-react";
import { FormEvent, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import { resourceTypeLabel } from "../../services/labels";
import {
  AnswerLetter,
  AuthoringBlock,
  AuthoringSubject,
  Draft,
  DraftMedia,
  DraftQuestion,
  ParsedAuthoringError,
  generateDraftQuestions,
  generateDraftSection,
  parseAuthoringError,
  searchDraftMedia,
  updateDraftMedia,
  updateDraftQuestions,
  updateDraftSection
} from "../../services/authoring";
import { Aviso } from "../entrada/Aviso";
import { useToast } from "../ui/Toast";
import { Formula } from "../ova/Formula";
import { OvaBlockView } from "../ova/OvaBlocks";
import { Botao, Caixa, ErroBloco, campo, nomeCompetencia, rotulo } from "./pecas";

interface ContentStepProps {
  draft: Draft;
  subject?: AuthoringSubject;
  reviewedQuestions: ReadonlySet<number>;
  onMarkQuestionReviewed: (index: number) => void;
  onDraftUpdated: (draft: Draft) => void;
  onGoToPublish: () => void;
}

const LETTERS: AnswerLetter[] = ["a", "b", "c", "d"];

// Rótulos PT/EN para os códigos internos de mídia.
const MEDIA_KIND_LABELS: Record<string, [pt: string, en: string]> = {
  link: ["Link", "Link"],
  video: ["Vídeo", "Video"],
  leitura: ["Leitura", "Reading"],
  podcast: ["Podcast", "Podcast"]
};

const MEDIA_SOURCE_LABELS: Record<string, [pt: string, en: string]> = {
  professor: ["Professor", "Teacher"],
  youtube: ["YouTube", "YouTube"],
  wikipedia: ["Wikipédia", "Wikipedia"],
  crossref: ["Crossref", "Crossref"],
  manual: ["Manual", "Manual"],
  ia: ["IA", "AI"]
};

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
  const { lang } = useLanguage();
  const toast = useToast();

  const mediaKindLabel = (kind: string): string => {
    const pair = MEDIA_KIND_LABELS[kind.toLowerCase()];
    return pair ? t(pair[0], pair[1]) : resourceTypeLabel(kind, lang);
  };

  const mediaSourceLabel = (source: string): string => {
    const pair = MEDIA_SOURCE_LABELS[source.toLowerCase()];
    return pair ? t(pair[0], pair[1]) : source.replace(/_/g, " ");
  };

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

  // Depois de publicado, a API recusa qualquer mudança: a tela vira só leitura.
  const publicado = draft.status !== "rascunho";

  // O erro aparece junto da ação que falhou (a página é longa).
  const [onde, setOnde] = useState("");
  const comeca = (acao: string) => {
    setError(null);
    setOnde(acao);
    setBusyKey(acao);
  };
  const erroEm = (...acoes: string[]) => (error && acoes.includes(onde) ? <ErroBloco erro={error} className="mt-3" /> : null);

  // --- Seções ---
  const handleRegenerateSection = async (sectionId: string) => {
    comeca(`regen-sec-${sectionId}`);
    try {
      const updated = await generateDraftSection(draft.draft_id, sectionId);
      onDraftUpdated(updated);
      if (editingSectionId === sectionId) {
        setEditingSectionId(null);
      }
      toast.success(t("Seção escrita de novo.", "Section rewritten."));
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
    comeca(`save-sec-${sectionId}`);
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
    comeca("regen-questions");
    try {
      const updated = await generateDraftQuestions(draft.draft_id);
      onDraftUpdated(updated);
      setEditingQuestionIdx(null);
      toast.success(t("Questões novas prontas.", "New questions ready."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyKey(null);
    }
  };

  const persistQuestions = async (nextQuestions: DraftQuestion[], actionKey: string) => {
    comeca(actionKey);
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
      setOnde(`save-q-${editingQuestionIdx}`);
      setError({
        message: t(
          "Preencha o enunciado e as 4 alternativas da questão.",
          "Fill in the question and all 4 options."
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
      accepted: questionForm.accepted,
      ...(questionForm.question_id != null && { question_id: questionForm.question_id })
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
    comeca("search-media");
    try {
      const updated = await searchDraftMedia(draft.draft_id);
      onDraftUpdated(updated);
      toast.success(t("Busca concluída.", "Search complete."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyKey(null);
    }
  };

  const persistMedia = async (nextMedia: DraftMedia[], actionKey: string) => {
    comeca(actionKey);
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
      setOnde("add-custom-media");
      document.getElementById("custom-media-url")?.focus();
      setError({
        message: t(
          "Cole o endereço completo, começando com https://.",
          "Paste the full address, starting with https://."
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
      toast.success(t("Link adicionado ao módulo.", "Link added to the module."));
    }
  };

  const difficultyLabel = (d: number): string => {
    if (d <= 1) return t("Fácil", "Easy");
    if (d === 2) return t("Média", "Medium");
    return t("Difícil", "Hard");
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

  // Agrupa questões por competência preservando índice global
  const compRefsInOutline = new Set((outline?.competencies ?? []).map((c) => c.ref));
  const groupedQuestions: { ref: string; title: string; items: { q: DraftQuestion; idx: number }[] }[] =
    (outline?.competencies ?? []).map((comp) => ({
      ref: comp.ref,
      title: nomeCompetencia(comp, subject, t),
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
      title: t("Outras questões", "Other questions"),
      items: orphanQuestions
    });
  }

  const aceitas = questions.filter((q) => q.accepted).length;
  const nomeBloco = (b: AuthoringBlock): string => {
    switch (b.kind) {
      case "paragraph":
        return t("Parágrafo", "Paragraph");
      case "list":
        return t("Lista (um item por linha)", "List (one item per line)");
      case "callout":
        return calloutLabel(b.variant);
      case "code":
        return t("Código", "Code");
      case "formula":
        return t("Fórmula em LaTeX", "LaTeX formula");
      case "image":
        return t("Descrição da imagem", "Image description");
      case "carousel":
        return t("Cartões em sequência", "Card sequence");
      default:
        return t("Itens que abrem e fecham", "Collapsible items");
    }
  };

  // Um campo por texto do bloco; o tipo do bloco não muda aqui.
  const editorDoBloco = (b: AuthoringBlock, bIdx: number, secId: string) => {
    const id = `edit-${secId}-block-${bIdx}`;
    const nome = nomeBloco(b);
    const area = (aId: string, titulo: string, valor: string, muda: (v: string) => void, linhas = 3, classe = "") => (
      <div key={aId}>
        <label htmlFor={aId} className={rotulo}>{titulo}</label>
        <textarea id={aId} rows={linhas} value={valor} disabled={busy} onChange={(e) => muda(e.target.value)} className={`${campo} ${classe}`} />
      </div>
    );
    const linha = (aId: string, titulo: string, valor: string, muda: (v: string) => void) => (
      <div key={aId}>
        <label htmlFor={aId} className={rotulo}>{titulo}</label>
        <input id={aId} type="text" value={valor} disabled={busy} onChange={(e) => muda(e.target.value)} className={campo} />
      </div>
    );
    switch (b.kind) {
      case "paragraph":
        return area(id, nome, b.text, (text) => updateEditedBlock(bIdx, { ...b, text }), 4);
      case "list":
        return area(id, nome, b.items.join("\n"), (v) => updateEditedBlock(bIdx, { ...b, items: v.split(/\r?\n/) }), 4);
      case "code":
        return area(id, nome, b.text, (text) => updateEditedBlock(bIdx, { ...b, text }), 5, "font-mono text-sm");
      case "formula":
        return (
          <div key={id} className="space-y-2">
            {area(id, nome, b.latex, (latex) => updateEditedBlock(bIdx, { ...b, latex }), 2, "font-mono text-sm")}
            {b.latex.trim() && <Formula latex={b.latex} />}
          </div>
        );
      case "image":
        return linha(id, nome, b.alt ?? "", (alt) => updateEditedBlock(bIdx, { ...b, alt }));
      case "callout":
        return (
          <div key={id} className="space-y-3">
            {linha(`${id}-title`, `${nome}: ${t("título", "title")}`, b.title ?? "", (v) => updateEditedBlock(bIdx, { ...b, title: v || undefined }))}
            {area(id, `${nome}: ${t("texto", "text")}`, b.text, (text) => updateEditedBlock(bIdx, { ...b, text }))}
          </div>
        );
      case "carousel":
        return (
          <div key={id} role="group" aria-label={nome} className="space-y-3">
            {b.items.map((slide, sIdx) =>
              area(`${id}-slide-${sIdx}`, t(`Cartão ${sIdx + 1}`, `Card ${sIdx + 1}`), slide.text, (text) =>
                updateEditedBlock(bIdx, { ...b, items: b.items.map((it, i) => (i === sIdx ? { ...it, text } : it)) }), 2)
            )}
          </div>
        );
      default:
        return (
          <div key={id} role="group" aria-label={nome} className="space-y-3">
            {b.items.map((item, aIdx) => (
              <div key={aIdx} className="space-y-3">
                {linha(`${id}-acc-title-${aIdx}`, t(`Item ${aIdx + 1}: título`, `Item ${aIdx + 1}: title`), item.title, (title) =>
                  updateEditedBlock(bIdx, { ...b, items: b.items.map((it, i) => (i === aIdx ? { ...it, title } : it)) }))}
                {area(`${id}-acc-body-${aIdx}`, t(`Item ${aIdx + 1}: texto`, `Item ${aIdx + 1}: text`), item.body, (body) =>
                  updateEditedBlock(bIdx, { ...b, items: b.items.map((it, i) => (i === aIdx ? { ...it, body } : it)) }), 2)}
              </div>
            ))}
          </div>
        );
    }
  };

  return (
    <div className="space-y-10">
      {/* 1. Leitura, seção por seção */}
      <section aria-labelledby="content-sections-heading">
        <h2 id="content-sections-heading" className="h-sec text-ink">{t("Leitura", "Reading")}</h2>
        {!publicado && (
          <p className="mt-1 max-w-[65ch] text-muted">
            {t("É assim que o aluno vai ver cada seção. Confira os fatos e edite o que precisar.", "This is how students will see each section. Check the facts and edit as needed.")}
          </p>
        )}

        <div className="mt-4 space-y-8">
          {(outline?.sections ?? []).map((sec, secIdx) => {
            const secData = sectionsMap[sec.id];
            const blocks = secData?.blocks ?? [];
            const warnings = secData?.warnings ?? [];
            const isEditing = editingSectionId === sec.id;

            return (
              <article key={sec.id} aria-labelledby={`sec-${sec.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  <div className="min-w-0 flex-1 basis-[280px]">
                    <h3 id={`sec-${sec.id}`} className="text-lg font-semibold text-ink">{secIdx + 1}. {sec.heading}</h3>
                    {sec.goal && <p className="text-sm text-muted">{sec.goal}</p>}
                  </div>
                  {!publicado && !isEditing && (
                    <div className="flex gap-2">
                      {blocks.length > 0 && (
                        <button type="button" onClick={() => startEditSection(sec.id)} disabled={busy} className="btn btn-gh btn-sm">
                          <Pencil size={16} aria-hidden="true" />
                          {t("Editar", "Edit")}
                          <span className="sr-only"> {sec.heading}</span>
                        </button>
                      )}
                      <Botao espera={busyKey === `regen-sec-${sec.id}`} disabled={busy} onClick={() => handleRegenerateSection(sec.id)} icone={<RefreshCw size={16} aria-hidden="true" />} className="btn-gh btn-sm">
                        {blocks.length > 0 ? t("Escrever de novo", "Rewrite") : t("Escrever a seção", "Write section")}
                        <span className="sr-only"> {sec.heading}</span>
                      </Botao>
                    </div>
                  )}
                </div>
                {erroEm(`regen-sec-${sec.id}`)}

                {warnings.length > 0 && (
                  <Aviso alerta={false} className="mt-3">
                    {t("A IA avisou sobre esta seção:", "The AI flagged this section:")}
                    <ul className="mt-1 list-disc space-y-1 pl-5 font-normal">
                      {warnings.map((w, wIdx) => (
                        <li key={wIdx}>{w.replace(/^\[[^\]]*\]\s*/, "")}</li>
                      ))}
                    </ul>
                  </Aviso>
                )}

                {blocks.length === 0 ? (
                  <p className="mt-3 text-muted">{t("Esta seção ainda está vazia.", "This section is still empty.")}</p>
                ) : isEditing ? (
                  <div className="mt-4 space-y-5">
                    {editingBlocks.map((b, bIdx) => editorDoBloco(b, bIdx, sec.id))}
                    {erroEm(`save-sec-${sec.id}`)}
                    <div className="flex flex-wrap gap-2">
                      <Botao espera={busyKey === `save-sec-${sec.id}`} disabled={busy} onClick={() => handleSaveSection(sec.id)} className="btn-pri">
                        {t("Salvar seção", "Save section")}
                      </Botao>
                      <button type="button" onClick={() => setEditingSectionId(null)} disabled={busy} className="btn btn-gh">
                        {t("Cancelar", "Cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="card mt-3 space-y-4 p-4 sm:p-6">
                    {/* Mesmo renderizador do leitor do aluno: a prévia fica igual ao que ele verá. */}
                    {blocks.map((block, bIdx) => (
                      <OvaBlockView key={bIdx} block={block} />
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* 2. Questões agrupadas por competência */}
      <section aria-labelledby="content-questions-heading">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-[280px]">
            <h2 id="content-questions-heading" className="h-sec text-ink">{t("Quiz", "Quiz")}</h2>
            {!publicado && <p className="mt-1 max-w-[65ch] text-muted">
              {t(
                "Marque as questões que entram. Para publicar, cada competência precisa de 3 ou mais, com pelo menos 2 fáceis ou médias e 1 difícil.",
                "Check the questions to include. To publish, each learning outcome needs 3 or more, with at least 2 easy or medium and 1 hard."
              )}
            </p>}
            {questions.length > 0 && (
              <p className="mt-1 text-sm text-muted">
                {t(`${aceitas} de ${questions.length} questões no quiz`, `${aceitas} of ${questions.length} questions in the quiz`)}
              </p>
            )}
          </div>
          {!publicado && (
            <Botao espera={busyKey === "regen-questions"} disabled={busy} onClick={handleRegenerateQuestions} icone={<RefreshCw size={16} aria-hidden="true" />} className="btn-gh btn-sm">
              {questions.length > 0 ? t("Escrever outras questões", "Write other questions") : t("Escrever as questões", "Write questions")}
            </Botao>
          )}
        </div>
        {erroEm("regen-questions")}

        {questions.length === 0 ? (
          <p className="mt-3 text-muted">{t("Nenhuma questão ainda.", "No questions yet.")}</p>
        ) : (
          <div className="mt-5 space-y-8">
            {groupedQuestions.map((group) => (
              <div key={group.ref}>
                <h3 className="font-semibold text-ink">{group.title}</h3>
                {group.items.length === 0 ? (
                  <p className="mt-1 text-muted">{t("Nenhuma questão para esta competência.", "No questions for this learning outcome.")}</p>
                ) : (
                  <ul className="mt-2 divide-y divide-line border-y border-line">
                    {group.items.map(({ q, idx }) => {
                      const discorda = q.judge?.agrees === false;
                      const isReviewed = reviewedQuestions.has(idx);
                      const isEditingQ = editingQuestionIdx === idx && questionForm != null;
                      const alts = q.alternatives?.alternatives ?? [];

                      return (
                        <li key={idx} className="py-5">
                          {discorda && (
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                              {isReviewed ? (
                                <span className="flex items-center gap-2 text-sm text-muted">
                                  <Check size={16} strokeWidth={2.4} className="text-mata" aria-hidden="true" />
                                  {t("Você conferiu o gabarito", "You checked the answer")}
                                </span>
                              ) : (
                                <>
                                  <Aviso alerta={false}>
                                    {q.judge?.answer
                                      ? t(`Confira o gabarito: uma segunda checagem respondeu ${q.judge.answer.toUpperCase()}.`, `Check the answer: a second review answered ${q.judge.answer.toUpperCase()}.`)
                                      : t("Confira o gabarito: uma segunda checagem discordou.", "Check the answer: a second review disagreed.")}
                                  </Aviso>
                                  {!publicado && (
                                    <button type="button" onClick={() => onMarkQuestionReviewed(idx)} disabled={busy} className="btn btn-gh btn-sm">
                                      {t("Já conferi", "I checked it")}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}

                          {isEditingQ && questionForm ? (
                            <div className="space-y-4">
                              <div>
                                <label htmlFor={`q-stmt-${idx}`} className={rotulo}>{t("Enunciado", "Question")}</label>
                                <textarea id={`q-stmt-${idx}`} rows={3} value={questionForm.statement} disabled={busy} onChange={(e) => setQuestionForm({ ...questionForm, statement: e.target.value })} className={campo} />
                              </div>

                              <div className="grid gap-4 md:grid-cols-2">
                                {LETTERS.map((letter, aIdx) => (
                                  <div key={letter}>
                                    <label htmlFor={`q-alt-${idx}-${letter}`} className={rotulo}>
                                      {t(`Alternativa ${letter.toUpperCase()}`, `Option ${letter.toUpperCase()}`)}
                                    </label>
                                    <input
                                      id={`q-alt-${idx}-${letter}`}
                                      type="text"
                                      value={questionForm.alternatives.alternatives[aIdx] ?? ""}
                                      disabled={busy}
                                      onChange={(e) => {
                                        const copy = [...questionForm.alternatives.alternatives];
                                        copy[aIdx] = e.target.value;
                                        setQuestionForm({ ...questionForm, alternatives: { alternatives: copy } });
                                      }}
                                      className={campo}
                                    />
                                  </div>
                                ))}
                                <div>
                                  <label htmlFor={`q-ans-${idx}`} className={rotulo}>{t("Alternativa correta", "Correct option")}</label>
                                  <select id={`q-ans-${idx}`} value={questionForm.answer} disabled={busy} onChange={(e) => setQuestionForm({ ...questionForm, answer: e.target.value as AnswerLetter })} className={campo}>
                                    {LETTERS.map((l) => (
                                      <option key={l} value={l}>{l.toUpperCase()}</option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label htmlFor={`q-diff-${idx}`} className={rotulo}>{t("Dificuldade", "Difficulty")}</label>
                                  <select id={`q-diff-${idx}`} value={questionForm.difficulty} disabled={busy} onChange={(e) => setQuestionForm({ ...questionForm, difficulty: Number(e.target.value) })} className={campo}>
                                    {[1, 2, 3].map((d) => (
                                      <option key={d} value={d}>{difficultyLabel(d)}</option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div>
                                <label htmlFor={`q-rat-${idx}`} className={rotulo}>{t("Explicação da resposta", "Answer explanation")}</label>
                                <textarea id={`q-rat-${idx}`} rows={2} value={questionForm.rationale ?? ""} disabled={busy} onChange={(e) => setQuestionForm({ ...questionForm, rationale: e.target.value })} className={campo} />
                              </div>

                              {erroEm(`save-q-${idx}`)}
                              <div className="flex flex-wrap gap-2">
                                <Botao espera={busyKey === `save-q-${idx}`} disabled={busy} onClick={handleSaveEditedQuestion} className="btn-pri">
                                  {t("Salvar questão", "Save question")}
                                </Botao>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingQuestionIdx(null);
                                    setQuestionForm(null);
                                  }}
                                  disabled={busy}
                                  className="btn btn-gh"
                                >
                                  {t("Cancelar", "Cancel")}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <p className="font-medium text-ink">{q.statement}</p>
                              <ul className="mt-2">
                                {LETTERS.map((letter, aIdx) => {
                                  const isCorrect = q.answer === letter;
                                  return (
                                    <li key={letter} className={`flex gap-2.5 py-1 text-ink ${isCorrect ? "font-semibold" : ""}`}>
                                      <span className="grid w-5 shrink-0 place-items-center self-start pt-0.5" aria-hidden="true">
                                        {isCorrect && <Check size={18} strokeWidth={2.4} className="text-mata" />}
                                      </span>
                                      <span className="min-w-0">
                                        {letter.toUpperCase()}. {alts[aIdx] ?? ""}
                                        {isCorrect && <span className="font-normal text-muted"> {t("(correta)", "(correct)")}</span>}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ul>
                              {q.rationale && <p className="mt-2 max-w-[72ch] text-sm text-muted">{q.rationale}</p>}

                              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
                                <Caixa id={`accept-q-${idx}`} checked={q.accepted} disabled={busy || publicado} onChange={(v) => handleToggleQuestionAccepted(idx, v)} className="font-medium">
                                  {t("Usar no quiz", "Use in the quiz")}
                                </Caixa>
                                <span className="text-sm text-muted">{difficultyLabel(q.difficulty)}</span>
                                {!publicado && (
                                  <button type="button" onClick={() => startEditQuestion(idx)} disabled={busy} className="btn btn-gh btn-sm ml-auto">
                                    <Pencil size={16} aria-hidden="true" />
                                    {t("Editar", "Edit")}
                                  </button>
                                )}
                              </div>
                              {erroEm(`toggle-q-${idx}`)}
                            </>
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

      {/* 3. Vídeos, leituras e links */}
      <section aria-labelledby="content-media-heading">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-[280px]">
            <h2 id="content-media-heading" className="h-sec text-ink">{t("Vídeos e leituras extras", "Extra videos and readings")}</h2>
            {!publicado && (
              <p className="mt-1 max-w-[65ch] text-muted">
                {t("Marque os que entram no módulo. Abra cada um antes: a busca é automática.", "Check the ones to include. Open each one first: the search is automatic.")}
              </p>
            )}
          </div>
          {!publicado && (
            <Botao espera={busyKey === "search-media"} disabled={busy} onClick={handleSearchMedia} icone={<RefreshCw size={16} aria-hidden="true" />} className="btn-gh btn-sm">
              {mediaList.length > 0 ? t("Buscar outros", "Search again") : t("Buscar", "Search")}
            </Botao>
          )}
        </div>
        {erroEm("search-media")}

        {mediaList.length === 0 ? (
          <p className="mt-3 text-muted">{t("Nenhum material ainda.", "No resources yet.")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {mediaList.map((item, mIdx) => {
              const href = safeHttpUrl(item.url);
              return (
                <li key={item.id || mIdx} className="flex flex-col gap-x-6 py-3.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block py-1 font-semibold text-ink underline underline-offset-4 hover:decoration-2">
                        {item.title}
                        <ExternalLink size={16} className="ml-1.5 inline align-[-2px]" aria-hidden="true" />
                        <span className="sr-only"> {t("(abre em outra aba)", "(opens in a new tab)")}</span>
                      </a>
                    ) : (
                      <p className="py-1 font-semibold text-ink">{item.title}</p>
                    )}
                    <p className="text-sm text-muted">{mediaKindLabel(item.kind)} · {mediaSourceLabel(item.source)}</p>
                    {item.snippet && <p className="mt-1 text-sm text-ink">{item.snippet}</p>}
                    {erroEm(`toggle-m-${mIdx}`)}
                  </div>
                  <Caixa id={`accept-media-${mIdx}`} checked={item.accepted} disabled={busy || publicado} onChange={(v) => handleToggleMediaAccepted(mIdx, v)} className="shrink-0 font-medium">
                    {t("Usar no módulo", "Use in the module")}
                  </Caixa>
                </li>
              );
            })}
          </ul>
        )}

        {/* Formulário para link próprio do professor */}
        {!publicado && (
          <form onSubmit={handleAddCustomMedia} noValidate className="mt-4 border-t border-line pt-5">
            <h3 className="font-semibold text-ink">{t("Adicionar um link seu", "Add your own link")}</h3>
            <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_140px_auto] md:items-end">
              <div>
                <label htmlFor="custom-media-url" className={rotulo}>{t("Endereço", "Address")}</label>
                <input id="custom-media-url" type="url" value={customUrl} disabled={busy} onChange={(e) => setCustomUrl(e.target.value)} placeholder="https://…" className={campo} aria-invalid={Boolean(error) && onde === "add-custom-media"} />
              </div>
              <div>
                <label htmlFor="custom-media-title" className={rotulo}>
                  {t("Título", "Title")}
                  <span className="font-normal text-muted"> {t("(opcional)", "(optional)")}</span>
                </label>
                <input id="custom-media-title" type="text" value={customTitle} disabled={busy} onChange={(e) => setCustomTitle(e.target.value)} className={campo} />
              </div>
              <div>
                <label htmlFor="custom-media-kind" className={rotulo}>{t("Tipo", "Type")}</label>
                <select id="custom-media-kind" value={customKind} disabled={busy} onChange={(e) => setCustomKind(e.target.value as "link" | "video" | "leitura" | "podcast")} className={campo}>
                  <option value="link">{t("Link", "Link")}</option>
                  <option value="video">{t("Vídeo", "Video")}</option>
                  <option value="leitura">{t("Leitura", "Reading")}</option>
                  <option value="podcast">{t("Podcast", "Podcast")}</option>
                </select>
              </div>
              <Botao type="submit" espera={busyKey === "add-custom-media"} disabled={busy} icone={<Plus size={18} aria-hidden="true" />} className="btn-gh min-h-[48px]">
                {t("Adicionar", "Add")}
              </Botao>
            </div>
            {erroEm("add-custom-media")}
          </form>
        )}
      </section>

      <div className="border-t border-line pt-6">
        <button type="button" onClick={onGoToPublish} disabled={busy} className="btn btn-acc w-full sm:w-auto">
          {publicado ? t("Ver a publicação", "View publishing") : t("Ir para a publicação", "Go to publishing")}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

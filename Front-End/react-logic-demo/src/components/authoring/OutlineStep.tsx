import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import {
  AuthoringSubject,
  Draft,
  Outline,
  OutlineCompetency,
  OutlineSection,
  ParsedAuthoringError,
  generateDraftOutline,
  generateDraftQuestions,
  generateDraftSection,
  parseAuthoringError,
  searchDraftMedia,
  uniqueSectionSlug,
  updateDraftOutline
} from "../../services/authoring";
import { useToast } from "../ui/Toast";

interface OutlineStepProps {
  draft: Draft;
  subject?: AuthoringSubject;
  onDraftUpdated: (draft: Draft) => void;
  onContentReady: (draft: Draft) => void;
}

const BLOOM_LEVELS: { value: string; pt: string; en: string }[] = [
  { value: "lembrar", pt: "Lembrar", en: "Remember" },
  { value: "compreender", pt: "Compreender", en: "Understand" },
  { value: "aplicar", pt: "Aplicar", en: "Apply" },
  { value: "analisar", pt: "Analisar", en: "Analyze" },
  { value: "avaliar", pt: "Avaliar", en: "Evaluate" },
  { value: "criar", pt: "Criar", en: "Create" }
];

const cloneOutline = (src?: Outline | null): Outline => ({
  title: src?.title ?? "",
  intro: src?.intro ?? "",
  competencies: (src?.competencies ?? []).map((c) =>
    c.existing_id != null
      ? { ref: c.ref, existing_id: c.existing_id }
      : { ref: c.ref, new: c.new ?? "" }
  ),
  sections: (src?.sections ?? []).map((s) => ({ ...s }))
});

export const OutlineStep = ({
  draft,
  subject,
  onDraftUpdated,
  onContentReady
}: OutlineStepProps) => {
  const t = useT();
  const toast = useToast();

  const [outline, setOutline] = useState<Outline>(() => cloneOutline(draft.package?.outline));
  const [newSectionHeading, setNewSectionHeading] = useState("");
  const [busyAction, setBusyAction] = useState<"regenerate" | "approve" | "save" | null>(null);
  const [progressText, setProgressText] = useState("");
  const [error, setError] = useState<ParsedAuthoringError | null>(null);

  // Rastreia índices de seções criadas localmente (ainda não fixadas no backend) cujo heading
  // nasceu em branco, permitindo recalcular o slug enquanto o professor digita antes de salvar.
  const unsavedAutoSlugIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    setOutline(cloneOutline(draft.package?.outline));
    unsavedAutoSlugIds.current.clear();
  }, [draft.draft_id]);

  const busy = busyAction !== null;

  const competencyLabel = (comp: OutlineCompetency): string => {
    if (comp.existing_id != null) {
      const found = subject?.competencies.find((c) => c.id === comp.existing_id);
      return found ? found.description : `#${comp.existing_id}`;
    }
    return comp.new || comp.ref;
  };

  const updateCompetencyNew = (ref: string, value: string) => {
    setOutline((prev) => ({
      ...prev,
      competencies: prev.competencies.map((c) =>
        c.ref === ref && c.existing_id == null ? { ref: c.ref, new: value } : c
      )
    }));
  };

  const updateSection = (index: number, patch: Partial<OutlineSection>) => {
    setOutline((prev) => {
      const nextSections = prev.sections.map((sec, idx) => {
        if (idx !== index) return sec;
        const updated = { ...sec, ...patch };
        if (patch.heading !== undefined && unsavedAutoSlugIds.current.has(sec.id)) {
          const otherIds = prev.sections.filter((_, i) => i !== index).map((s) => s.id);
          const nextId = uniqueSectionSlug(patch.heading, otherIds);
          unsavedAutoSlugIds.current.delete(sec.id);
          unsavedAutoSlugIds.current.add(nextId);
          updated.id = nextId;
        }
        return updated;
      });
      return { ...prev, sections: nextSections };
    });
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    setOutline((prev) => {
      if (target < 0 || target >= prev.sections.length) return prev;
      const copy = [...prev.sections];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return { ...prev, sections: copy };
    });
  };

  const removeSection = (index: number) => {
    setOutline((prev) => {
      if (prev.sections.length <= 1) return prev;
      const removed = prev.sections[index];
      if (removed) unsavedAutoSlugIds.current.delete(removed.id);
      return {
        ...prev,
        sections: prev.sections.filter((_, idx) => idx !== index)
      };
    });
  };

  const addSection = () => {
    const rawHeading = newSectionHeading.trim();
    const heading = rawHeading || t("Nova seção", "New section");
    const existingIds = outline.sections.map((s) => s.id);
    const id = uniqueSectionSlug(heading, existingIds);
    if (!rawHeading) {
      unsavedAutoSlugIds.current.add(id);
    }
    const defaultComp = outline.competencies[0]?.ref ?? "c1";
    const nextSection: OutlineSection = {
      id,
      heading,
      goal: "",
      bloom: "aplicar",
      competency_ref: defaultComp
    };
    setOutline((prev) => ({
      ...prev,
      sections: [...prev.sections, nextSection]
    }));
    setNewSectionHeading("");
  };

  const buildSanitizedOutline = (): Outline | null => {
    if (!outline.title.trim()) {
      setError({
        message: t("Informe o título do OVA no esboço.", "Enter the module title in the outline."),
        details: []
      });
      return null;
    }
    if (outline.competencies.length === 0) {
      setError({
        message: t(
          "O esboço precisa de ao menos uma competência. Regenere o esboço.",
          "The outline needs at least one learning outcome. Regenerate the outline."
        ),
        details: []
      });
      return null;
    }
    for (const comp of outline.competencies) {
      if (comp.existing_id == null && !(comp.new ?? "").trim()) {
        setError({
          message: t(
            `Preencha a descrição da nova competência (${comp.ref}).`,
            `Fill in the description for the new learning outcome (${comp.ref}).`
          ),
          details: []
        });
        return null;
      }
    }
    if (outline.sections.length === 0) {
      setError({
        message: t("Adicione ao menos uma seção ao esboço.", "Add at least one section to the outline."),
        details: []
      });
      return null;
    }
    for (const sec of outline.sections) {
      if (!sec.heading.trim()) {
        setError({
          message: t("Todas as seções precisam de um título.", "All sections require a heading."),
          details: []
        });
        return null;
      }
    }

    return {
      title: outline.title.trim(),
      intro: outline.intro.trim(),
      competencies: outline.competencies.map((c) =>
        c.existing_id != null
          ? { ref: c.ref, existing_id: c.existing_id }
          : { ref: c.ref, new: (c.new ?? "").trim() }
      ),
      sections: outline.sections.map((s) => ({
        id: s.id,
        heading: s.heading.trim(),
        goal: s.goal.trim(),
        bloom: s.bloom || "aplicar",
        competency_ref: s.competency_ref || outline.competencies[0].ref
      }))
    };
  };

  const handleRegenerate = async () => {
    setError(null);
    setBusyAction("regenerate");
    setProgressText(t("Regenerando esboço...", "Regenerating outline..."));
    try {
      const updated = await generateDraftOutline(draft.draft_id);
      setOutline(cloneOutline(updated.package?.outline));
      unsavedAutoSlugIds.current.clear();
      onDraftUpdated(updated);
      toast.success(t("Esboço regenerado.", "Outline regenerated."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyAction(null);
      setProgressText("");
    }
  };

  const handleApproveAndGenerate = async () => {
    setError(null);
    const clean = buildSanitizedOutline();
    if (!clean) return;

    setBusyAction("approve");
    try {
      setProgressText(t("Aprovando esboço...", "Approving outline..."));
      let latest = await updateDraftOutline(draft.draft_id, { outline: clean, approve: true });
      unsavedAutoSlugIds.current.clear();
      setOutline(cloneOutline(latest.package?.outline ?? clean));
      onDraftUpdated(latest);

      const total = clean.sections.length;
      for (let i = 0; i < total; i += 1) {
        setProgressText(t(`Seção ${i + 1} de ${total}`, `Section ${i + 1} of ${total}`));
        latest = await generateDraftSection(draft.draft_id, clean.sections[i].id);
        onDraftUpdated(latest);
      }

      setProgressText(t("Gerando questões...", "Generating questions..."));
      latest = await generateDraftQuestions(draft.draft_id);
      onDraftUpdated(latest);

      setProgressText(t("Buscando mídias reais...", "Searching real media..."));
      latest = await searchDraftMedia(draft.draft_id);
      onDraftUpdated(latest);

      toast.success(
        t("Conteúdo, questões e mídias gerados!", "Content, questions, and media generated!")
      );
      onContentReady(latest);
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyAction(null);
      setProgressText("");
    }
  };

  return (
    <div className="space-y-6 rounded-[8px] border border-line bg-white p-6 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink">
            {t("2. Esboço do módulo", "2. Module outline")}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t(
              "Revise e ajuste título, introdução, competências e a estrutura de seções antes de gerar o conteúdo completo.",
              "Review and adjust the title, introduction, learning outcomes, and section structure before generating full content."
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRegenerate}
          disabled={busy}
          aria-busy={busyAction === "regenerate"}
          className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-line bg-white px-4 text-sm font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
        >
          {busyAction === "regenerate" ? (
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={16} aria-hidden="true" />
          )}
          {t("Regenerar esboço", "Regenerate outline")}
        </button>
      </div>

      {/* Região aria-live sempre montada no DOM para anúncio confiável do progresso */}
      <div
        aria-live="polite"
        role="status"
        className={
          progressText
            ? "flex items-center gap-3 rounded-[8px] border border-indigo-200 bg-indigo-50 p-4 text-sm font-bold text-indigo-900"
            : "sr-only"
        }
      >
        {progressText && <LoaderCircle size={18} className="animate-spin text-brand" aria-hidden="true" />}
        <span>{progressText}</span>
      </div>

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

      {/* Título e Introdução */}
      <div className="space-y-4">
        <div>
          <label htmlFor="outline-title" className="block text-sm font-bold text-ink">
            {t("Título do módulo", "Module title")}
          </label>
          <input
            id="outline-title"
            type="text"
            value={outline.title}
            disabled={busy}
            onChange={(e) => setOutline((prev) => ({ ...prev, title: e.target.value }))}
            className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
          />
        </div>

        <div>
          <label htmlFor="outline-intro" className="block text-sm font-bold text-ink">
            {t("Introdução", "Introduction")}
          </label>
          <textarea
            id="outline-intro"
            rows={3}
            value={outline.intro}
            disabled={busy}
            onChange={(e) => setOutline((prev) => ({ ...prev, intro: e.target.value }))}
            className="mt-1.5 w-full rounded-[8px] border border-line bg-white p-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
          />
        </div>
      </div>

      {/* Competências */}
      <div className="space-y-3 border-t border-line pt-5">
        <h3 className="text-base font-bold text-ink">
          {t("Competências vinculadas", "Linked learning outcomes")}
        </h3>

        {outline.competencies.length === 0 ? (
          <p className="text-sm text-muted">
            {t("Nenhuma competência no esboço.", "No learning outcomes in the outline.")}
          </p>
        ) : (
          <ul className="space-y-3">
            {outline.competencies.map((comp) => {
              const isExisting = comp.existing_id != null;
              const inputId = `outline-comp-${comp.ref}`;
              return (
                <li
                  key={comp.ref}
                  className="rounded-[8px] border border-line bg-slate-50/70 p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-ink">
                      {comp.ref}
                    </span>
                    {isExisting ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-bold text-slate-700">
                        <BookOpen size={12} aria-hidden="true" />
                        {t("Competência existente", "Existing learning outcome")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                        <Sparkles size={12} aria-hidden="true" />
                        {t("Nova competência", "New learning outcome")}
                      </span>
                    )}
                  </div>

                  {isExisting ? (
                    <p className="mt-2 text-sm text-ink">{competencyLabel(comp)}</p>
                  ) : (
                    <div className="mt-2">
                      <label htmlFor={inputId} className="block text-xs font-bold text-muted">
                        {t("Descrição da nova competência", "New learning outcome description")}
                      </label>
                      <input
                        id={inputId}
                        type="text"
                        value={comp.new ?? ""}
                        disabled={busy}
                        onChange={(e) => updateCompetencyNew(comp.ref, e.target.value)}
                        className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Seções */}
      <div className="space-y-4 border-t border-line pt-5">
        <h3 className="text-base font-bold text-ink">
          {t("Seções do módulo", "Module sections")} ({outline.sections.length})
        </h3>

        <ol className="space-y-4">
          {outline.sections.map((sec, idx) => {
            const knownBloom = BLOOM_LEVELS.some((b) => b.value === sec.bloom);
            return (
              <li key={sec.id} className="rounded-[8px] border border-line bg-slate-50/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-900">
                      {idx + 1}
                    </span>
                    <span className="font-mono text-xs text-muted">id: {sec.id}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moveSection(idx, -1)}
                      disabled={busy || idx === 0}
                      aria-label={t(`Subir seção ${idx + 1}`, `Move section ${idx + 1} up`)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line bg-white text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40"
                    >
                      <ArrowUp size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSection(idx, 1)}
                      disabled={busy || idx === outline.sections.length - 1}
                      aria-label={t(`Descer seção ${idx + 1}`, `Move section ${idx + 1} down`)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line bg-white text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40"
                    >
                      <ArrowDown size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSection(idx)}
                      disabled={busy || outline.sections.length <= 1}
                      aria-label={t(`Remover seção ${idx + 1}`, `Remove section ${idx + 1}`)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-rose-200 bg-white text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-40"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`sec-heading-${idx}`}
                      className="block text-xs font-bold text-ink"
                    >
                      {t("Título da seção", "Section heading")}
                    </label>
                    <input
                      id={`sec-heading-${idx}`}
                      type="text"
                      value={sec.heading}
                      disabled={busy}
                      onChange={(e) => updateSection(idx, { heading: e.target.value })}
                      className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
                    />
                  </div>

                  <div>
                    <label htmlFor={`sec-goal-${idx}`} className="block text-xs font-bold text-ink">
                      {t("Objetivo da seção", "Section goal")}
                    </label>
                    <input
                      id={`sec-goal-${idx}`}
                      type="text"
                      value={sec.goal}
                      disabled={busy}
                      onChange={(e) => updateSection(idx, { goal: e.target.value })}
                      className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`sec-bloom-${idx}`}
                      className="block text-xs font-bold text-ink"
                    >
                      {t("Nível de Bloom", "Bloom level")}
                    </label>
                    <select
                      id={`sec-bloom-${idx}`}
                      value={sec.bloom}
                      disabled={busy}
                      onChange={(e) => updateSection(idx, { bloom: e.target.value })}
                      className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
                    >
                      {!knownBloom && sec.bloom && (
                        <option value={sec.bloom}>{sec.bloom}</option>
                      )}
                      {BLOOM_LEVELS.map((lvl) => (
                        <option key={lvl.value} value={lvl.value}>
                          {t(lvl.pt, lvl.en)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`sec-comp-${idx}`} className="block text-xs font-bold text-ink">
                      {t("Competência", "Learning outcome")}
                    </label>
                    <select
                      id={`sec-comp-${idx}`}
                      value={sec.competency_ref}
                      disabled={busy}
                      onChange={(e) => updateSection(idx, { competency_ref: e.target.value })}
                      className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
                    >
                      {outline.competencies.map((comp) => (
                        <option key={comp.ref} value={comp.ref}>
                          {comp.ref} — {competencyLabel(comp)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        {/* Adicionar nova seção */}
        <div className="flex flex-wrap items-end gap-3 rounded-[8px] border border-dashed border-line bg-slate-50 p-4">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="new-section-heading" className="block text-xs font-bold text-ink">
              {t("Título da nova seção", "New section heading")}
            </label>
            <input
              id="new-section-heading"
              type="text"
              value={newSectionHeading}
              disabled={busy}
              onChange={(e) => setNewSectionHeading(e.target.value)}
              placeholder={t("Ex.: Aplicações industriais", "E.g., Industrial applications")}
              className="mt-1 h-10 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={addSection}
            disabled={busy}
            className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-line bg-white px-4 text-sm font-bold text-ink transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
          >
            <Plus size={16} aria-hidden="true" />
            {t("Adicionar seção", "Add section")}
          </button>
        </div>
      </div>

      {/* Rodapé de aprovação */}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
        <button
          type="button"
          onClick={handleApproveAndGenerate}
          disabled={busy}
          aria-busy={busyAction === "approve"}
          className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-emerald-600 px-6 text-sm font-bold text-white transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:bg-slate-300"
        >
          {busyAction === "approve" ? (
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} aria-hidden="true" />
          )}
          {t("Aprovar e gerar conteúdo", "Approve and generate content")}
        </button>
      </div>
    </div>
  );
};

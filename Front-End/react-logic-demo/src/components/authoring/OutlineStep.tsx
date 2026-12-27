import { ArrowDown, ArrowRight, ArrowUp, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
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
import { Aviso } from "../entrada/Aviso";
import { useToast } from "../ui/Toast";
import { Botao, ErroBloco, Girando, ajuda, campo, iconeBtn, nomeCompetencia, rotulo } from "./pecas";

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

  // Depois de publicado, a API recusa qualquer mudança: os campos ficam só para leitura.
  const publicado = draft.status !== "rascunho";
  const parado = busy || publicado;
  const temConteudo = Object.keys(draft.package?.sections ?? {}).length > 0;
  // Quem mexeu no esboço ainda não aprovou a mudança: "Ver o conteúdo" a perderia.
  const mudou = JSON.stringify(outline) !== JSON.stringify(cloneOutline(draft.package?.outline));
  const competencyLabel = (comp: OutlineCompetency): string => nomeCompetencia(comp, subject, t);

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
        message: t("Escreva o título do módulo.", "Enter the module title."),
        details: []
      });
      return null;
    }
    if (outline.competencies.length === 0) {
      setError({
        message: t(
          "O esboço precisa de ao menos uma competência. Gere o esboço de novo.",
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
            "Descreva a competência nova.",
            "Describe the new learning outcome."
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
    setProgressText(t("Gerando outro esboço…", "Generating another outline…"));
    try {
      const updated = await generateDraftOutline(draft.draft_id);
      setOutline(cloneOutline(updated.package?.outline));
      unsavedAutoSlugIds.current.clear();
      onDraftUpdated(updated);
      toast.success(t("Esboço novo pronto.", "New outline ready."));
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
      setProgressText(t("Salvando o esboço…", "Saving the outline…"));
      let latest = await updateDraftOutline(draft.draft_id, { outline: clean, approve: true });
      unsavedAutoSlugIds.current.clear();
      setOutline(cloneOutline(latest.package?.outline ?? clean));
      onDraftUpdated(latest);

      const total = clean.sections.length;
      for (let i = 0; i < total; i += 1) {
        setProgressText(t(`Escrevendo a seção ${i + 1} de ${total}…`, `Writing section ${i + 1} of ${total}…`));
        latest = await generateDraftSection(draft.draft_id, clean.sections[i].id);
        onDraftUpdated(latest);
      }

      setProgressText(t("Escrevendo as questões do quiz…", "Writing the quiz questions…"));
      latest = await generateDraftQuestions(draft.draft_id);
      onDraftUpdated(latest);

      setProgressText(t("Buscando vídeos e leituras…", "Searching for videos and readings…"));
      latest = await searchDraftMedia(draft.draft_id);
      onDraftUpdated(latest);
      onContentReady(latest);
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyAction(null);
      setProgressText("");
    }
  };

  const progresso = (
    <p role="status" aria-live="polite" className={progressText ? "flex items-center gap-2.5 text-ink" : "sr-only"}>
      {progressText && <Girando />}
      {progressText}
    </p>
  );

  return (
    <div className="space-y-10">
      <section aria-labelledby="outline-heading" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-[280px]">
            <h2 id="outline-heading" className="h-sec text-ink">{t("Esboço do módulo", "Module outline")}</h2>
            {!publicado && (
              <p className="mt-1 max-w-[65ch] text-muted">
                {t("Ajuste o que quiser. A IA só escreve o conteúdo depois que você aprovar.", "Change anything you like. The AI only writes the content after you approve.")}
              </p>
            )}
          </div>
          {!publicado && !draft.plan_changed_after_outline && (
            <Botao espera={busyAction === "regenerate"} disabled={busy} onClick={handleRegenerate} icone={<RefreshCw size={16} aria-hidden="true" />} className="btn-gh btn-sm">
              {t("Gerar outro esboço", "Generate another outline")}
            </Botao>
          )}
        </div>

        {!publicado && draft.plan_changed_after_outline && (
          <div data-testid="plan-changed-notice" className="flex flex-wrap items-center justify-between gap-3">
            <Aviso alerta={false} className="max-w-[56ch]">
              {t("Este esboço é do plano anterior. Gere outro para ele seguir o plano que você salvou.", "This outline is from the previous plan. Generate another one to match the plan you saved.")}
            </Aviso>
            <Botao espera={busyAction === "regenerate"} disabled={busy} onClick={handleRegenerate} icone={<RefreshCw size={16} aria-hidden="true" />} className="btn-gh btn-sm">
              {t("Gerar outro esboço", "Generate another outline")}
            </Botao>
          </div>
        )}
        {busyAction === "regenerate" && progresso}

        <div>
          <label htmlFor="outline-title" className={rotulo}>{t("Título do módulo", "Module title")}</label>
          <input
            id="outline-title"
            type="text"
            value={outline.title}
            disabled={parado}
            onChange={(e) => setOutline((prev) => ({ ...prev, title: e.target.value }))}
            className={campo}
          />
        </div>
        <div>
          <label htmlFor="outline-intro" className={rotulo}>{t("Introdução", "Introduction")}</label>
          <textarea
            id="outline-intro"
            rows={3}
            value={outline.intro}
            disabled={parado}
            onChange={(e) => setOutline((prev) => ({ ...prev, intro: e.target.value }))}
            className={campo}
          />
        </div>
      </section>

      <section aria-labelledby="outline-comps">
        <h3 id="outline-comps" className="h-sec text-ink">{t("O que o aluno vai aprender", "What students will learn")}</h3>
        <p className={ajuda}>
          {t("Cada competência vira um grupo de questões no quiz.", "Each learning outcome becomes a group of quiz questions.")}
        </p>
        {outline.competencies.length === 0 ? (
          <p className="mt-3 text-muted">{t("Nenhuma competência no esboço.", "No learning outcomes in the outline.")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {outline.competencies.map((comp) => {
              const inputId = `outline-comp-${comp.ref}`;
              return (
                <li key={comp.ref} className="py-3.5">
                  {comp.existing_id != null ? (
                    <>
                      <p className="text-ink">{competencyLabel(comp)}</p>
                      <p className="mt-0.5 text-sm text-muted">{t("Já existe na matéria", "Already in the course")}</p>
                    </>
                  ) : (
                    <>
                      <label htmlFor={inputId} className={rotulo}>
                        {t("Competência nova", "New learning outcome")}
                        <span className="font-normal text-muted"> {t("(entra na matéria ao publicar)", "(added to the course when you publish)")}</span>
                      </label>
                      <input
                        id={inputId}
                        type="text"
                        value={comp.new ?? ""}
                        disabled={parado}
                        onChange={(e) => updateCompetencyNew(comp.ref, e.target.value)}
                        className={campo}
                      />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="outline-secs">
        <h3 id="outline-secs" className="h-sec text-ink">{t("Seções da leitura", "Reading sections")}</h3>
        <ol className="mt-2 divide-y divide-line">
          {outline.sections.map((sec, idx) => {
            const knownBloom = BLOOM_LEVELS.some((b) => b.value === sec.bloom);
            return (
              <li key={sec.id} className="py-5">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="font-semibold text-ink">{t(`Seção ${idx + 1}`, `Section ${idx + 1}`)}</h4>
                  {!publicado && (
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => moveSection(idx, -1)} disabled={busy || idx === 0} aria-label={t(`Subir a seção ${idx + 1}`, `Move section ${idx + 1} up`)} className={iconeBtn}>
                        <ArrowUp size={18} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => moveSection(idx, 1)} disabled={busy || idx === outline.sections.length - 1} aria-label={t(`Descer a seção ${idx + 1}`, `Move section ${idx + 1} down`)} className={iconeBtn}>
                        <ArrowDown size={18} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => removeSection(idx)} disabled={busy || outline.sections.length <= 1} aria-label={t(`Tirar a seção ${idx + 1}`, `Remove section ${idx + 1}`)} className={iconeBtn}>
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <label htmlFor={`sec-heading-${idx}`} className={rotulo}>{t("Título", "Heading")}</label>
                    <input id={`sec-heading-${idx}`} type="text" value={sec.heading} disabled={parado} onChange={(e) => updateSection(idx, { heading: e.target.value })} className={campo} />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor={`sec-goal-${idx}`} className={rotulo}>{t("Objetivo", "Goal")}</label>
                    <textarea id={`sec-goal-${idx}`} rows={2} value={sec.goal} disabled={parado} onChange={(e) => updateSection(idx, { goal: e.target.value })} className={campo} />
                  </div>
                  <div>
                    <label htmlFor={`sec-comp-${idx}`} className={rotulo}>{t("Competência", "Learning outcome")}</label>
                    <select id={`sec-comp-${idx}`} value={sec.competency_ref} disabled={parado} onChange={(e) => updateSection(idx, { competency_ref: e.target.value })} className={campo}>
                      {outline.competencies.map((comp) => (
                        <option key={comp.ref} value={comp.ref}>{competencyLabel(comp)}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`sec-bloom-${idx}`} className={rotulo}>{t("Nível de Bloom", "Bloom level")}</label>
                    <select id={`sec-bloom-${idx}`} value={sec.bloom} disabled={parado} onChange={(e) => updateSection(idx, { bloom: e.target.value })} className={campo}>
                      {!knownBloom && sec.bloom && <option value={sec.bloom}>{sec.bloom}</option>}
                      {BLOOM_LEVELS.map((lvl) => (
                        <option key={lvl.value} value={lvl.value}>{t(lvl.pt, lvl.en)}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        {!publicado && (
          <div className="flex flex-wrap items-end gap-3 border-t border-line pt-5">
            <div className="min-w-[220px] flex-1">
              <label htmlFor="new-section-heading" className={rotulo}>{t("Outra seção", "Another section")}</label>
              <input
                id="new-section-heading"
                type="text"
                value={newSectionHeading}
                disabled={busy}
                onChange={(e) => setNewSectionHeading(e.target.value)}
                placeholder={t("Ex.: Aplicações na indústria", "E.g., Industrial applications")}
                className={campo}
              />
            </div>
            <button type="button" onClick={addSection} disabled={busy} className="btn btn-gh min-h-[48px] w-full sm:w-auto">
              <Plus size={18} aria-hidden="true" />
              {t("Adicionar", "Add")}
            </button>
          </div>
        )}
      </section>

      {!publicado && (
        <div className="space-y-3 border-t border-line pt-6">
          <ErroBloco erro={error} />
          <div className="flex flex-wrap gap-3">
            {temConteudo && !mudou && (
              <button type="button" onClick={() => onContentReady(draft)} disabled={busy} className="btn btn-acc w-full sm:w-auto">
                {t("Ver o conteúdo", "View the content")}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            )}
            <Botao espera={busyAction === "approve"} disabled={busy} onClick={handleApproveAndGenerate} icone={<Sparkles size={18} aria-hidden="true" />} className={`w-full sm:w-auto ${temConteudo && !mudou ? "btn-gh" : "btn-acc"}`}>
              {temConteudo ? (mudou ? t("Aprovar e escrever tudo de novo", "Approve and rewrite everything") : t("Escrever tudo de novo", "Rewrite everything")) : t("Aprovar e gerar conteúdo", "Approve and generate content")}
            </Botao>
          </div>
          {busyAction !== "regenerate" && progresso}
          {!busy && temConteudo && (
            <p className="text-sm text-muted">
              {t("Escrever de novo troca as seções e as questões atuais, inclusive o que você editou.", "Rewriting replaces the current sections and questions, including your edits.")}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

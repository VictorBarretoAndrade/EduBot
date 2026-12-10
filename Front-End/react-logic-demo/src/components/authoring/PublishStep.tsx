import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Info,
  Languages,
  LoaderCircle,
  Send,
  XCircle
} from "lucide-react";
import { useState } from "react";
import { useT } from "../../i18n";
import {
  AuthoringSubject,
  Draft,
  OutlineCompetency,
  ParsedAuthoringError,
  parseAuthoringError,
  publishAuthoringDraft,
  translateAuthoringDraft
} from "../../services/authoring";
import { useToast } from "../ui/Toast";

interface PublishStepProps {
  draft: Draft;
  subject?: AuthoringSubject;
  reviewedQuestions: ReadonlySet<number>;
  onDraftUpdated: (draft: Draft) => void;
  onPublished?: () => Promise<void> | void;
  onBackToContent: () => void;
}

export const PublishStep = ({
  draft,
  subject,
  reviewedQuestions,
  onDraftUpdated,
  onPublished,
  onBackToContent
}: PublishStepProps) => {
  const t = useT();
  const toast = useToast();

  const outline = draft.package?.outline;
  const sectionsMap = draft.package?.sections ?? {};
  const questions = draft.package?.questions ?? [];
  const enStatus = draft.package?.en?.status ?? "pendente";

  const [quizGatePerc, setQuizGatePerc] = useState<string>(() =>
    String(draft.package?.quiz_gate_perc ?? 70)
  );
  const [busyAction, setBusyAction] = useState<"translate" | "publish" | null>(null);
  const [error, setError] = useState<ParsedAuthoringError | null>(null);
  const [publishedOvaId, setPublishedOvaId] = useState<number | null>(
    () => draft.published_ova_id ?? null
  );

  const busy = busyAction !== null;

  const competencyLabel = (comp: OutlineCompetency): string => {
    if (comp.existing_id != null) {
      const found = subject?.competencies.find((c) => c.id === comp.existing_id);
      return found ? found.description : `#${comp.existing_id}`;
    }
    return comp.new || comp.ref;
  };

  // 1. Checklist: seções geradas
  const outlineSections = outline?.sections ?? [];
  const missingSections = outlineSections.filter(
    (sec) => (sectionsMap[sec.id]?.blocks?.length ?? 0) === 0
  );
  const allSectionsGenerated = outlineSections.length > 0 && missingSections.length === 0;

  // 2. Checklist: cobertura por competência (regras de ova_schema.py::coverage_errors)
  const competencies = outline?.competencies ?? [];
  const competencyChecks = competencies.map((comp) => {
    const accepted = questions.filter((q) => q.accepted && q.competency_ref === comp.ref);
    const total = accepted.length;
    const easyMed = accepted.filter((q) => q.difficulty <= 2).length;
    const hard = accepted.filter((q) => q.difficulty >= 3).length;
    const ok = total >= 3 && easyMed >= 2 && hard >= 1;
    return {
      comp,
      label: competencyLabel(comp),
      total,
      easyMed,
      hard,
      ok
    };
  });

  // 3. Aviso (não bloqueia): questões com judge.agrees === false aceitas sem revisão
  const unreviewedDisagreedCount = questions.filter(
    (q, idx) => q.accepted && q.judge?.agrees === false && !reviewedQuestions.has(idx)
  ).length;

  const handleTranslate = async () => {
    setError(null);
    setBusyAction("translate");
    try {
      const updated = await translateAuthoringDraft(draft.draft_id);
      onDraftUpdated(updated);
      toast.success(t("Tradução para inglês concluída.", "English translation completed."));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublish = async () => {
    setError(null);
    const parsedGate = Number(quizGatePerc);
    const gate =
      quizGatePerc.trim() !== "" && Number.isFinite(parsedGate)
        ? Math.min(100, Math.max(0, Math.round(parsedGate)))
        : 70;

    setBusyAction("publish");
    try {
      const res = await publishAuthoringDraft(draft.draft_id, gate);
      setPublishedOvaId(res.ova_id);
      onDraftUpdated(res.draft);
      await onPublished?.();
      toast.success(t("Módulo publicado com sucesso!", "Module published successfully!"));
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyAction(null);
    }
  };

  const enStatusBadge = () => {
    if (enStatus === "pronto") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
          <CheckCircle2 size={14} aria-hidden="true" />
          {t("Pronto", "Ready")}
        </span>
      );
    }
    if (enStatus === "desatualizado") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-950">
          <AlertTriangle size={14} aria-hidden="true" />
          {t("Desatualizado", "Outdated")}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
        <Info size={14} aria-hidden="true" />
        {t("Pendente", "Pending")}
      </span>
    );
  };

  return (
    <div className="space-y-6 rounded-[8px] border border-line bg-white p-6 shadow-soft">
      <div>
        <h2 className="text-xl font-bold text-ink">
          {t("4. Checklist e publicação", "4. Checklist and publishing")}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {t(
            "Verifique os requisitos mínimos de cobertura, traduza opcionalmente para inglês e publique o módulo na matéria.",
            "Verify minimum coverage requirements, optionally translate to English, and publish the module to the course."
          )}
        </p>
      </div>

      {publishedOvaId != null && (
        <div
          role="status"
          className="rounded-[8px] border border-emerald-300 bg-emerald-50 p-5 text-emerald-950"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2
                size={22}
                className="mt-0.5 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <div>
                <div className="font-bold">
                  {t(
                    "OVA publicado com sucesso e disponível para os alunos!",
                    "Module published successfully and available to students!"
                  )}
                </div>
                <p className="mt-0.5 text-sm">
                  {t(
                    `Identificador do módulo publicado: #${publishedOvaId}.`,
                    `Published module ID: #${publishedOvaId}.`
                  )}
                </p>
              </div>
            </div>

            <a
              href={`#/modulo/${publishedOvaId}`}
              className="inline-flex h-10 items-center gap-2 rounded-[8px] bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
            >
              <ExternalLink size={16} aria-hidden="true" />
              {t("Abrir módulo publicado", "Open published module")}
            </a>
          </div>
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
              {error.details.map((detail, idx) => (
                <li key={idx}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Checklist */}
      <div className="space-y-4 rounded-[8px] border border-line bg-slate-50/70 p-5">
        <h3 className="text-base font-bold text-ink">
          {t("Checklist de validação", "Validation checklist")}
        </h3>

        <ul className="space-y-3 text-sm">
          {/* Seções */}
          <li className="flex items-start gap-3 rounded-[8px] border border-line bg-white p-3.5">
            {allSectionsGenerated ? (
              <CheckCircle2
                size={19}
                className="mt-0.5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
            ) : (
              <XCircle size={19} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
            )}
            <div>
              <div className="font-bold text-ink">
                {allSectionsGenerated
                  ? t(
                      `Concluído: todas as ${outlineSections.length} seções foram geradas.`,
                      `Ready: all ${outlineSections.length} sections have been generated.`
                    )
                  : t(
                      "Pendente: há seções sem conteúdo gerado.",
                      "Missing: some sections do not have generated content yet."
                    )}
              </div>
              {missingSections.length > 0 && (
                <p className="mt-1 text-xs text-rose-700">
                  {t("Faltando:", "Missing:")}{" "}
                  {missingSections.map((s) => s.heading).join(", ")}
                </p>
              )}
            </div>
          </li>

          {/* Cobertura de questões por competência */}
          {competencyChecks.map((chk) => (
            <li
              key={chk.comp.ref}
              className="flex items-start gap-3 rounded-[8px] border border-line bg-white p-3.5"
            >
              {chk.ok ? (
                <CheckCircle2
                  size={19}
                  className="mt-0.5 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
              ) : (
                <XCircle size={19} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
              )}
              <div className="flex-1">
                <div className="font-bold text-ink">
                  [{chk.comp.ref}] {chk.label} —{" "}
                  {chk.ok ? t("Cobertura OK", "Coverage OK") : t("Cobertura insuficiente", "Insufficient coverage")}
                </div>
                <div className="mt-1 text-xs text-muted">
                  {t(
                    `Aceitas: ${chk.total}/3 · Fáceis/médias: ${chk.easyMed}/2 · Difíceis: ${chk.hard}/1`,
                    `Accepted: ${chk.total}/3 · Easy/medium: ${chk.easyMed}/2 · Hard: ${chk.hard}/1`
                  )}
                </div>
              </div>
            </li>
          ))}

          {/* Aviso do juiz (não bloqueia) */}
          <li className="flex items-start gap-3 rounded-[8px] border border-line bg-white p-3.5">
            {unreviewedDisagreedCount === 0 ? (
              <CheckCircle2
                size={19}
                className="mt-0.5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                size={19}
                className="mt-0.5 shrink-0 text-amber-600"
                aria-hidden="true"
              />
            )}
            <div>
              <div className="font-bold text-ink">
                {unreviewedDisagreedCount === 0
                  ? t(
                      "Nenhuma questão sinalizada pelo juiz (“⚠ Conferir”) aceita sem revisão.",
                      "No judge-flagged question (“⚠ Check”) accepted without review."
                    )
                  : t(
                      `Aviso (não bloqueia): ${unreviewedDisagreedCount} questão(ões) marcada(s) com “⚠ Conferir” está(ão) aceita(s) sem revisão.`,
                      `Warning (non-blocking): ${unreviewedDisagreedCount} question(s) flagged with “⚠ Check” are accepted without review.`
                    )}
              </div>
            </div>
          </li>
        </ul>
      </div>

      {/* Tradução EN */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-line bg-white p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-ink">
              {t("Versão em inglês (EN)", "English version (EN)")}
            </span>
            {enStatusBadge()}
          </div>
          <p className="text-xs text-muted">
            {t(
              "Gera a tradução do título, seções, competências novas e questões aceitas para alunos com interface em inglês.",
              "Translates the title, sections, new learning outcomes, and accepted questions for students browsing in English."
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleTranslate}
          disabled={busy}
          aria-busy={busyAction === "translate"}
          className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-line bg-white px-4 text-sm font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
        >
          {busyAction === "translate" ? (
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          ) : (
            <Languages size={16} className="text-brand" aria-hidden="true" />
          )}
          {t("Traduzir para inglês", "Translate to English")}
        </button>
      </div>

      {/* % de leitura para liberar o quiz */}
      <div className="max-w-sm">
        <label htmlFor="publish-quiz-gate" className="block text-sm font-bold text-ink">
          {t(
            "% mínima de leitura para liberar o quiz",
            "Minimum reading % required to unlock the quiz"
          )}
        </label>
        <input
          id="publish-quiz-gate"
          type="number"
          min={0}
          max={100}
          step={5}
          value={quizGatePerc}
          disabled={busy}
          onChange={(e) => setQuizGatePerc(e.target.value)}
          className="mt-1.5 h-11 w-full rounded-[8px] border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:bg-slate-100"
        />
        <p className="mt-1 text-xs text-muted">
          {t("Padrão: 70%. Use 0 para liberar sem trava.", "Default: 70%. Use 0 for no lock.")}
        </p>
      </div>

      {/* Ações */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <button
          type="button"
          onClick={onBackToContent}
          disabled={busy}
          className="inline-flex h-11 items-center gap-2 rounded-[8px] border border-line bg-white px-4 text-sm font-bold text-ink transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t("Voltar ao conteúdo", "Back to content")}
        </button>

        <button
          type="button"
          onClick={handlePublish}
          disabled={busy}
          aria-busy={busyAction === "publish"}
          className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-emerald-600 px-6 text-sm font-bold text-white transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:bg-slate-300"
        >
          {busyAction === "publish" ? (
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          ) : (
            <Send size={18} aria-hidden="true" />
          )}
          {t("Publicar", "Publish")}
        </button>
      </div>
    </div>
  );
};

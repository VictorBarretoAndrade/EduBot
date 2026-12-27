import { ArrowLeft, ArrowRight, Languages, Send } from "lucide-react";
import { useState } from "react";
import { useLanguage } from "../../i18n";
import { plural } from "../../services/format";
import {
  AuthoringSubject,
  Draft,
  ParsedAuthoringError,
  parseAuthoringError,
  publishAuthoringDraft,
  translateAuthoringDraft
} from "../../services/authoring";
import { Aviso } from "../entrada/Aviso";
import { BandeiraMini, Marca } from "../ui/Relevo";
import { ReceivingClasses } from "./ReceivingClasses";
import { Botao, ErroBloco, ajuda, campo, cobertura, nomeCompetencia, rotulo } from "./pecas";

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
  const { t, lang } = useLanguage();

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


  // 1. Checklist: seções geradas
  const outlineSections = outline?.sections ?? [];
  const missingSections = outlineSections.filter(
    (sec) => (sectionsMap[sec.id]?.blocks?.length ?? 0) === 0
  );
  const allSectionsGenerated = outlineSections.length > 0 && missingSections.length === 0;

  // 2. Checklist: cobertura por competência (regras de ova_schema.py::coverage_errors)
  const competencies = outline?.competencies ?? [];
  const competencyChecks = competencies.map((comp) => {
    return {
      comp,
      label: nomeCompetencia(comp, subject, t),
      ...cobertura(questions, comp.ref)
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
    } catch (err) {
      setError(parseAuthoringError(err, t));
    } finally {
      setBusyAction(null);
    }
  };

  // O que falta em cada competência, em palavras (a regra é a mesma do servidor).
  const falta = (chk: (typeof competencyChecks)[number]): string => {
    const partes = [
      chk.easyMed < 2 && plural(2 - chk.easyMed, lang, ["fácil ou média", "fáceis ou médias"], ["easy or medium", "easy or medium"]),
      chk.hard < 1 && plural(1, lang, ["difícil", "difíceis"], ["hard", "hard"])
    ].filter(Boolean);
    if (partes.length === 0)
      return t(`Falta marcar mais ${plural(3 - chk.total, "pt", ["questão", "questões"], ["", ""])}.`, `Add ${plural(3 - chk.total, "en", ["", ""], ["more question", "more questions"])}.`);
    return t(`Faltam questões: ${partes.join(" e ")}.`, `Questions missing: ${partes.join(" and ")}.`);
  };

  const publicado = publishedOvaId != null;
  const pronto = allSectionsGenerated && competencyChecks.every((c) => c.ok);
  const itens: { id: string; ok: boolean; texto: string; detalhe?: string }[] = [
    {
      id: "secoes",
      ok: allSectionsGenerated,
      texto: t("Leitura escrita em todas as seções", "Reading written for every section"),
      detalhe: missingSections.length > 0 ? t(`Falta: ${missingSections.map((s) => s.heading).join(", ")}.`, `Missing: ${missingSections.map((s) => s.heading).join(", ")}.`) : undefined
    },
    ...competencyChecks.map((chk) => ({
      id: chk.comp.ref,
      ok: chk.ok,
      texto: t(`Questões de “${chk.label}”`, `Questions on “${chk.label}”`),
      detalhe: chk.ok ? undefined : falta(chk)
    }))
  ];

  return (
    <div className="space-y-10">
      {publicado && (
        <section role="status">
          <div className="flex items-start gap-3">
            <BandeiraMini estado="feita" className="h-8 w-8" />
            <div className="min-w-0">
              <h2 className="h-sec text-ink">{t("Publicado", "Published")}</h2>
              <p className="mt-1 text-ink">{t("O módulo já está na matéria dos alunos.", "The module is now in your students' course.")}</p>
              <ReceivingClasses subject={subject} published />
            </div>
          </div>
          <a href={`#/modulo/${publishedOvaId}`} className="btn btn-acc mt-4 w-full sm:w-auto">
            {t("Abrir o módulo", "Open module")}
            <ArrowRight size={18} aria-hidden="true" />
          </a>
        </section>
      )}

      {!publicado && (
        <section aria-labelledby="publish-heading">
          <h2 id="publish-heading" className="h-sec text-ink">
            {pronto ? t("Pronto para publicar", "Ready to publish") : t("Antes de publicar", "Before you publish")}
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {itens.map((item) => (
              <li key={item.id} className="flex items-start gap-3 py-3">
                <Marca estado={item.ok ? "feita" : "falta"} className="mt-[3px] h-[18px] w-[18px]" />
                <div className="min-w-0 text-ink">
                  {item.texto}
                  <span className="sr-only">: {item.ok ? t("pronto", "done") : t("falta", "missing")}</span>
                  {item.detalhe && <p className="text-sm text-muted">{item.detalhe}</p>}
                </div>
              </li>
            ))}
          </ul>
          {/* Aviso da segunda checagem (não bloqueia) */}
          {unreviewedDisagreedCount > 0 && (
            <Aviso alerta={false} className="mt-3">
              {t(
                `${plural(unreviewedDisagreedCount, "pt", ["questão está", "questões estão"], ["", ""])} no quiz com o gabarito em dúvida. Você pode publicar assim, mas vale conferir antes.`,
                `${plural(unreviewedDisagreedCount, "en", ["", ""], ["question is", "questions are"])} in the quiz with an answer in doubt. You can still publish, but it's worth checking first.`
              )}
            </Aviso>
          )}
          {(!pronto || unreviewedDisagreedCount > 0) && (
            <button type="button" onClick={onBackToContent} disabled={busy} className={`btn mt-4 ${pronto ? "btn-gh" : "btn-acc"}`}>
              <ArrowLeft size={18} aria-hidden="true" />
              {t("Voltar ao conteúdo", "Back to content")}
            </button>
          )}
        </section>
      )}

      {!publicado && (
        <section aria-labelledby="publish-en">
          <h2 id="publish-en" className="h-sec text-ink">
            {t("Versão em inglês", "English version")}
            <span className="font-normal text-muted"> {t("(opcional)", "(optional)")}</span>
          </h2>
          <p role="status" className="mt-1 max-w-[65ch] text-muted">
            {enStatus === "pronto"
              ? t("Pronta. Quem usa a Learnia em inglês vê o módulo traduzido.", "Ready. Anyone using Learnia in English sees the translated module.")
              : enStatus === "desatualizado"
                ? t("A tradução é de antes das suas últimas mudanças. Traduza de novo.", "The translation is older than your latest changes. Translate again.")
                : t("Sem ela, quem usa a Learnia em inglês vê o módulo em português.", "Without it, anyone using Learnia in English sees the module in Portuguese.")}
          </p>
          <Botao espera={busyAction === "translate"} disabled={busy} onClick={handleTranslate} icone={<Languages size={18} aria-hidden="true" />} className="btn-gh mt-3">
            {enStatus === "pendente" ? t("Traduzir para inglês", "Translate to English") : t("Traduzir de novo", "Translate again")}
          </Botao>
        </section>
      )}

      {!publicado && (
        <section aria-labelledby="publish-final" className="border-t border-line pt-8">
          <h2 id="publish-final" className="h-sec text-ink">{t("Publicar", "Publish")}</h2>
          <ReceivingClasses subject={subject} />
          <div className="mt-4 max-w-[420px]">
            <label htmlFor="publish-quiz-gate" className={rotulo}>
              {t("Quanto ler antes de abrir o quiz, em %", "How much to read before the quiz opens, in %")}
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
              aria-describedby="publish-quiz-gate-ajuda"
              className={`${campo} max-w-[140px]`}
            />
            <p id="publish-quiz-gate-ajuda" className={ajuda}>{t("Com 0, o quiz já começa aberto.", "With 0, the quiz is open from the start.")}</p>
          </div>
          <ErroBloco erro={error} className="mt-4" />
          <Botao espera={busyAction === "publish"} disabled={busy} onClick={handlePublish} icone={<Send size={18} aria-hidden="true" />} className={`mt-5 w-full sm:w-auto ${pronto ? "btn-acc" : "btn-gh"}`}>
            {t("Publicar módulo", "Publish module")}
          </Botao>
        </section>
      )}
    </div>
  );
};

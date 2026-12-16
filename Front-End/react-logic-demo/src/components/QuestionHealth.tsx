/*
Saúde das questões — questões do banco com comportamento estranho: fáceis ou
difíceis demais e distratores que ninguém escolhe. Dica para o professor revisar
a questão; nunca mostra o gabarito. Texto + ícone, nunca só cor.
*/
import { AlertTriangle, ArrowDown, ArrowUp, CircleOff } from "lucide-react";
import { useEffect, useState } from "react";
import { QuestionHealthItem, getQuestionHealth } from "../services/api";
import { useT } from "../i18n";
import { RelevoLoader } from "./brand/RelevoLoader";

export const QuestionHealth = () => {
  const t = useT();
  const [items, setItems] = useState<QuestionHealthItem[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    getQuestionHealth()
      .then((r) => setItems(r.questoes ?? []))
      .catch(() => setError(true));
  }, []);

  const label = (a: string) => {
    if (a === "facil_demais") return { icon: <ArrowUp size={12} aria-hidden="true" />, text: t("Fácil demais", "Too easy") };
    if (a === "dificil_demais") return { icon: <ArrowDown size={12} aria-hidden="true" />, text: t("Difícil demais", "Too hard") };
    return { icon: <CircleOff size={12} aria-hidden="true" />, text: t("Alternativa que ninguém escolhe", "Distractor nobody picks") };
  };

  return (
    <div className="card p-6">
      <h2 className="lab">
        <span>{t("Saúde das questões", "Question health")}</span>
      </h2>
      <p className="mt-1 text-sm text-muted">
        {t("Questões com pelo menos 5 respostas que merecem uma revisão.",
           "Questions with at least 5 answers that deserve a review.")}
      </p>

      {error ? (
        <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-trail-text">
          <AlertTriangle size={16} aria-hidden="true" />
          {t("Não foi possível carregar a saúde das questões.", "Couldn't load question health.")}
        </p>
      ) : items === null ? (
        <div className="flex justify-center py-6"><RelevoLoader size={32} /></div>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          {t("Nenhuma questão com comportamento estranho por enquanto.",
             "No questions behaving oddly for now.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((q) => (
            <li key={q.question_id} className="rounded border border-line p-4">
              <p className="font-semibold text-ink">{q.enunciado}</p>
              <p className="mt-1 text-xs text-muted">{q.ova_nome}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                {q.anomalias.map((a) => {
                  const l = label(a);
                  return (
                    <span key={a} className="tag inline-flex items-center gap-1">
                      {l.icon}
                      {l.text}
                    </span>
                  );
                })}
                <span>{t("respostas", "answers")}: {q.respostas}</span>
                <span>{t("acerto", "correct")}: {Math.round(q.taxa_acerto * 100)}%</span>
                {q.alternativas_nunca_escolhidas.length > 0 && (
                  <span>
                    {t("nunca escolhidas", "never picked")}: {q.alternativas_nunca_escolhidas.map((l) => l.toUpperCase()).join(", ")}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

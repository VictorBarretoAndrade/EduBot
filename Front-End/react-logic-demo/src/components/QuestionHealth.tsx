/*
Questões que merecem revisão: fáceis ou difíceis demais e alternativas que ninguém escolhe
(só com 5 respostas ou mais). Dica para quem escreve a questão; nunca mostra o gabarito.
*/
import { useEffect, useState } from "react";
import { QuestionHealthItem, getQuestionHealth } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { RelevoLoader } from "./brand/RelevoLoader";
import { ErroDeCarga, useCorte } from "./professor/comum";
import { enumera } from "./professor/situacao";

export const QuestionHealth = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [items, setItems] = useState<QuestionHealthItem[] | null>(null);
  const [error, setError] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [visiveis, mais] = useCorte(items ?? [], 8, (n) => t(`Mostrar as outras ${n}`, `Show the other ${n}`));

  useEffect(() => {
    let ativo = true;
    setError(false);
    getQuestionHealth()
      .then((r) => ativo && setItems(r.questoes ?? []))
      .catch(() => ativo && setError(true));
    return () => { ativo = false; };
  }, [lang, tentativa]);

  const problema = (a: string, q: QuestionHealthItem) => {
    if (a === "facil_demais") return t("Fácil demais", "Too easy");
    if (a === "dificil_demais") return t("Difícil demais", "Too hard");
    const letras = q.alternativas_nunca_escolhidas.map((l) => l.toUpperCase());
    return letras.length > 1
      ? t(`Ninguém escolhe as alternativas ${enumera(letras, t)}`, `Nobody picks options ${enumera(letras, t)}`)
      : t(`Ninguém escolhe a alternativa ${letras[0] ?? ""}`, `Nobody picks option ${letras[0] ?? ""}`);
  };
  const col = { acerto: t("Acerto", "Correct"), respostas: t("Respostas", "Answers") };

  return (
    <section aria-labelledby="questoes">
      <h2 id="questoes" className="h-sec text-ink">{t("Questões para revisar", "Questions to review")}</h2>
      {error ? (
        <div className="mt-2"><ErroDeCarga tentar={() => setTentativa((n) => n + 1)}>{t("Não foi possível carregar as questões.", "Couldn't load the questions.")}</ErroDeCarga></div>
      ) : items === null ? (
        <div className="flex justify-center py-8"><RelevoLoader size={40} hint={t("Carregando", "Loading")} /></div>
      ) : items.length === 0 ? (
        <p className="mt-1 text-muted">{t("Nenhuma questão com 5 respostas ou mais parece fácil ou difícil demais.", "No question with 5 or more answers looks too easy or too hard.")}</p>
      ) : (
        <>
          <p className="mb-5 mt-1 text-muted">{t("Quase todos acertam, quase ninguém acerta ou uma alternativa nunca é escolhida.", "Almost everyone gets it right, almost no one does, or an option is never picked.")}</p>
          <table className="tab-lista prof-questoes">
            <thead>
              <tr>
                <th scope="col">{t("Questão", "Question")}</th>
                <th scope="col">{t("O que chama atenção", "What stands out")}</th>
                <th scope="col" className="dir">{col.acerto}</th>
                <th scope="col" className="dir">{col.respostas}</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((q) => (
                <tr key={q.question_id}>
                  <th scope="row">
                    {q.enunciado}
                    <span className="block text-sm font-normal text-muted">{q.ova_nome}</span>
                  </th>
                  <td className="largo">{q.anomalias.map((a) => <span key={a} className="block">{problema(a, q)}</span>)}</td>
                  <td className="dir" data-col={col.acerto}>{Math.round(q.taxa_acerto * 100)}%</td>
                  <td className="dir" data-col={col.respostas}>{q.respostas}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {mais}
        </>
      )}
    </section>
  );
};

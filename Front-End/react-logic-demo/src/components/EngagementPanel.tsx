/*
E.4 (Plano 2) — engajamento das turmas para a coordenação: dias ativos (com a comparação
antes × depois em duas janelas de 28 dias, o teste honesto da gamificação), pontos e
ranking, dias seguidos de estudo e quem perde a sequência se não estudar hoje.
*/
import { useEffect, useState } from "react";
import { TutorEngagement, getTutorEngagement } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { formatNumber, plural } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";
import { ErroDeCarga, Numeros } from "./professor/comum";
import { enumera, semQuebra } from "./professor/situacao";

export const EngagementPanel = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [data, setData] = useState<TutorEngagement | null>(null);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    setErro(false);
    getTutorEngagement()
      .then((d) => ativo && setData(d))
      .catch(() => ativo && setErro(true));
    return () => { ativo = false; };
  }, [tentativa]);

  if (erro) return <ErroDeCarga tentar={() => setTentativa((n) => n + 1)}>{t("Não foi possível carregar o engajamento.", "Couldn't load engagement.")}</ErroDeCarga>;
  if (!data) return <div className="flex justify-center py-10"><RelevoLoader size={40} hint={t("Carregando", "Loading")} /></div>;

  const { antes_depois: ad, companheiro: comp } = data;
  const delta = Math.round((ad.dias_ativos_depois - ad.dias_ativos_antes) * 10) / 10;
  const mudou = delta === 0
    ? t("igual às 4 semanas anteriores", "same as the previous 4 weeks")
    : delta > 0
      ? t(`${formatNumber(delta, lang, 1)} a mais que nas 4 semanas anteriores`, `up ${formatNumber(delta, lang, 1)} from the previous 4 weeks`)
      : t(`${formatNumber(-delta, lang, 1)} a menos que nas 4 semanas anteriores`, `down ${formatNumber(-delta, lang, 1)} from the previous 4 weeks`);
  const de = (n: number, total: number) => t(`${n} de ${total}`, `${n} of ${total}`);
  const faixas: [string, string][] = [
    ["0", t("Nenhum", "None")],
    ["1-2", t("1 a 2 dias", "1 to 2 days")],
    ["3-6", t("3 a 6 dias", "3 to 6 days")],
    ["7+", t("7 ou mais", "7 or more")]
  ];
  const maior = Math.max(1, ...faixas.map(([k]) => data.distribuicao_sequencia[k] ?? 0));

  return (
    <>
      <section aria-labelledby="participacao">
        <h2 id="participacao" className="h-sec text-ink">{t("Participação", "Participation")}</h2>
        <p className="mb-5 mt-1 text-muted">
          {t(`Cada aluno estudou em média ${formatNumber(ad.dias_ativos_depois, lang, 1)} dias nas últimas 4 semanas, ${mudou}.`,
             `Each student studied ${formatNumber(ad.dias_ativos_depois, lang, 1)} days on average in the last 4 weeks, ${mudou}.`)}
        </p>
        <Numeros
          itens={[
            { valor: formatNumber(data.xp_medio_semana, lang), rotulo: t("XP por aluno na semana", "XP per student this week") },
            { valor: de(data.participacao_ranking.opt_in, data.participacao_ranking.total), rotulo: t("alunos no ranking", "students on the leaderboard") },
            comp && { valor: de(comp.alunos_ativos, comp.total_alunos), rotulo: t("usaram o tutor em 4\u00a0semanas", "used the tutor in 4\u00a0weeks") }
          ]}
        />
        {comp && (
          <p className="mt-4 text-sm text-muted">
            {t("Uso do tutor nesta semana: ", "Tutor use this week: ")}
            {semQuebra(enumera([
              plural(comp.explicacoes_semana, lang, ["explicação pedida", "explicações pedidas"], ["explanation requested", "explanations requested"]),
              plural(comp.secoes_ouvidas_semana, lang, ["seção ouvida", "seções ouvidas"], ["section listened to", "sections listened to"]),
              plural(comp.falas_ouvidas_semana, lang, ["fala ouvida", "falas ouvidas"], ["voice clip played", "voice clips played"])
            ], t))}.
          </p>
        )}
      </section>

      <section aria-labelledby="sequencias">
        <h2 id="sequencias" className="h-sec mb-4 text-ink">{t("Dias seguidos de estudo", "Study streaks")}</h2>
        <dl className="prof-dist">
          {faixas.map(([k, nome]) => {
            const n = data.distribuicao_sequencia[k] ?? 0;
            return (
              <div key={k} className="contents">
                <dt className="text-ink">{nome}</dt>
                <dd className="contents">
                  <i style={{ width: `${(100 * n) / maior}%`, visibility: n ? undefined : "hidden" }} aria-hidden="true" />
                  <span className="text-right text-ink">{plural(n, lang, ["aluno", "alunos"], ["student", "students"])}</span>
                </dd>
              </div>
            );
          })}
        </dl>
        {data.em_risco.length > 0 && (
          <>
            <h3 className="mt-6 font-semibold text-ink">{t("Perdem a sequência se não estudarem hoje", "Will lose their streak if they don't study today")}</h3>
            <ul className="mt-1 max-w-[560px] divide-y divide-line">
              {[...data.em_risco].sort((a, b) => b.sequencia - a.sequencia).map((s) => (
                <li key={s.student_id}>
                  <a href={`#/aluno/${s.student_id}`} className="flex min-h-[44px] items-center justify-between gap-6 py-2 text-ink hover:underline">
                    <span className="min-w-0">{s.nome}</span>
                    <span className="shrink-0 text-muted">{plural(s.sequencia, lang, ["dia", "dias"], ["day", "days"])}</span>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
};

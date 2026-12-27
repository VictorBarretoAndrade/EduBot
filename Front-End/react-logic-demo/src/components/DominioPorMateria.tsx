/*
O que o aluno já sabe, em lista: por matéria, cada competência com o domínio (0 a 100), o
risco da meta e o estado. É a mesma informação da maquete, para ler e comparar; o aluno a
vê em "Meu progresso" e o professor, na ficha do aluno.

Acertos = questões distintas já acertadas; erros = tentativas erradas (o reenvio de uma
questão certa não conta), então acertos + erros = respostas (student_context.py).
*/
import { ReactNode, useMemo } from "react";
import type { CompetencyState, OvaState } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { ListaDominio, estadoDe, kindOf, masteryOf } from "./ui/Dominio";

interface Grupo {
  id: number;
  nome: string;
  itens: CompetencyState[];
}

export const DominioPorMateria = ({ competencias, revisar, acao }: {
  competencias: CompetencyState[];
  /** competency_id com revisão vencida. */
  revisar?: ReadonlySet<number>;
  /** Botão no fim da linha (o professor não usa). */
  acao?: (c: CompetencyState) => ReactNode;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const grupos = useMemo(() => {
    const mapa = new Map<number, Grupo>();
    for (const c of competencias) {
      const id = c.subject_id ?? 0;
      const g = mapa.get(id) ?? { id, nome: c.subject_nome || t("Competências", "Learning outcomes"), itens: [] };
      g.itens.push(c);
      mapa.set(id, g);
    }
    return [...mapa.values()];
  }, [competencias, t]);

  if (!grupos.length) return <p className="text-muted">{t("Ainda não há competências para mostrar.", "There are no learning outcomes to show yet.")}</p>;

  return (
    <div className="space-y-8">
      {grupos.map((g) => {
        const certas = g.itens.reduce((s, c) => s + (c.acertos || 0), 0);
        const respostas = certas + g.itens.reduce((s, c) => s + (c.erros || 0), 0);
        const naMeta = g.itens.filter((c) => kindOf(c) === "ok").length;
        return (
          <section key={g.id} aria-labelledby={`dom-${g.id}`}>
            <div className="mb-1 flex flex-col gap-x-6 gap-y-1 sm:flex-row sm:items-baseline sm:justify-between">
              <h3 id={`dom-${g.id}`} className="text-lg font-semibold text-ink">{g.nome}</h3>
              <p className="text-sm text-muted">
                {t(`${naMeta} de ${g.itens.length} na meta`, `${naMeta} of ${g.itens.length} at goal`)}
                {respostas > 0 && `, ${t(`${certas} ${certas === 1 ? "certa" : "certas"} em ${plural(respostas, lang, ["resposta", "respostas"], ["answer", "answers"])}`, `${certas} correct out of ${plural(respostas, lang, ["resposta", "respostas"], ["answer", "answers"])}`)}`}
              </p>
            </div>
            <ListaDominio
              rotulo={g.nome}
              itens={g.itens.map((c) => {
                const kind = kindOf(c);
                const n = (c.acertos || 0) + (c.erros || 0);
                return {
                  id: c.competency_id,
                  nome: c.nome,
                  valor: kind ? masteryOf(c) : 0,
                  estado: estadoDe(kind, revisar?.has(c.competency_id)),
                  apoio: n > 0 ? t(`${c.acertos || 0} ${c.acertos === 1 ? "certa" : "certas"} em ${plural(n, lang, ["resposta", "respostas"], ["answer", "answers"])}`, `${c.acertos || 0} correct out of ${plural(n, lang, ["resposta", "respostas"], ["answer", "answers"])}`) : undefined,
                  acao: acao?.(c)
                };
              })}
            />
          </section>
        );
      })}
    </div>
  );
};

/** O que foi lido e feito em cada módulo, em tabela (no celular, cada módulo vira um bloco). */
export const AtividadePorModulo = ({ ovas }: { ovas: OvaState[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const tempo = (s: number) => {
    const min = Math.round((s || 0) / 60);
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ""}`.trim();
  };
  return (
    <table className="tab-lista">
      <thead>
        <tr>
          <th scope="col">{t("Módulo", "Module")}</th>
          <th scope="col" className="dir">{t("Lido", "Read")}</th>
          <th scope="col" className="dir">{t("Tempo", "Time")}</th>
          <th scope="col" className="dir">{t("Atividades", "Activities")}</th>
          <th scope="col" className="dir">Quiz</th>
        </tr>
      </thead>
      <tbody>
        {ovas.map((o) => {
          const ativ = o.recursos.filter((r) => r.tipo === "atividade" || r.tipo === "curso_externo");
          const feitas = ativ.filter((r) => r.concluido).length;
          const nada = <span className="text-muted">{t("não tem", "none")}</span>;
          return (
            <tr key={o.ova_id}>
              <th scope="row">
                {o.ova_name}
                {o.subject_nome && <span className="block text-sm font-normal text-muted">{o.subject_nome}</span>}
              </th>
              <td className="dir" data-col={t("Lido", "Read")}>{o.completed ? 100 : Math.round(o.perc_scrolled || 0)}%</td>
              <td className="dir" data-col={t("Tempo", "Time")}>{tempo(o.read_time)}</td>
              <td className="dir" data-col={t("Atividades", "Activities")}>{ativ.length ? t(`${feitas} de ${ativ.length}`, `${feitas} of ${ativ.length}`) : nada}</td>
              <td className="dir" data-col="Quiz">
                {!o.quiz
                  ? nada
                  : o.quiz.respondidas > 0
                    ? t(`${o.quiz.acertos} de ${plural(o.quiz.respondidas, lang, ["certa", "certas"], ["correct", "correct"])}`, `${o.quiz.acertos} of ${o.quiz.respondidas} correct`)
                    : t("não fez", "not taken")}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

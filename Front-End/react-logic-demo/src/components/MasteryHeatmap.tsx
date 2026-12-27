/*
"Onde a turma trava": aluno × competência, com os mesmos estados e ícones que o aluno vê
(ui/Dominio). As competências mais fracas vêm primeiro (à esquerda) e os alunos com menor
domínio, no alto. No celular a tabela vira uma lista por competência, com a média e quem
está abaixo da meta: é a mesma resposta, sem rolar para o lado.
*/
import { ChevronDown } from "lucide-react";
import { useMemo } from "react";
import { MasteryColumn, MasteryRow, TurmaStudent } from "../services/api";
import { useT } from "../i18n";
import { BarraDominio, Estado, IconeEstado, META, estadoDoValor, nomeEstado } from "./ui/Dominio";
import { useCorte } from "./professor/comum";
import { enumera, nomesCurtos } from "./professor/situacao";

const pct = (p: number | null | undefined) => (p == null ? null : Math.round(p * 100));

const Celula = ({ valor }: { valor: number | null }) => {
  const t = useT();
  const estado = estadoDoValor(valor);
  return (
    <span className="prof-celula" title={nomeEstado(estado, t)}>
      <IconeEstado estado={estado} />
      {valor}
      <span className="sr-only">{nomeEstado(estado, t)}</span>
    </span>
  );
};

export const MasteryHeatmap = ({ mastery, alunos }: {
  /** null = a consulta falhou. */
  mastery: { competencias: MasteryColumn[]; matriz: MasteryRow[] } | null;
  alunos: TurmaStudent[];
}) => {
  const t = useT();
  const { colunas, linhas, curtos, semResposta } = useMemo(() => {
    const comps = mastery?.competencias ?? [];
    const matriz = mastery?.matriz ?? [];
    // Sem nenhuma resposta na turma a competência vai para o fim: não é a mais fraca, é a que falta.
    const cols = [...comps].sort((a, b) => (a.media ?? 9) - (b.media ?? 9));
    const media = (r: MasteryRow) => {
      const v = r.celulas.flatMap((c) => (c.p_mastery != null ? [c.p_mastery] : []));
      return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 9;
    };
    const comDado = new Set(matriz.filter((r) => r.celulas.some((c) => c.p_mastery != null)).map((r) => r.student_id));
    const nomes = nomesCurtos([...matriz, ...alunos.filter((a) => !matriz.some((r) => r.student_id === a.student_id))]);
    return {
      colunas: cols,
      linhas: matriz
        .filter((r) => comDado.has(r.student_id))
        .map((r) => ({ id: r.student_id, nome: r.nome, media: media(r), valor: new Map(r.celulas.map((c) => [c.competency_id, pct(c.p_mastery)])) }))
        .sort((a, b) => a.media - b.media || a.nome.localeCompare(b.nome)),
      curtos: nomes,
      semResposta: alunos.filter((a) => !comDado.has(a.student_id))
    };
  }, [mastery, alunos]);
  const [visiveis, mais] = useCorte(linhas, 12, (n) => t(`Mostrar os outros ${n}`, `Show the other ${n}`));

  const comMedia = colunas.filter((c) => c.media != null);
  const pior = comMedia[0];
  const resumo = !pior
    ? ""
    : pct(pior.media)! >= META
      ? t("A média da turma está na meta em todas as competências respondidas.", "The class average is at goal in every learning outcome answered so far.")
      : t(`${pior.nome} é a competência mais fraca, com média ${pct(pior.media)}. A meta é ${META}.`, `${pior.nome} is the weakest learning outcome, averaging ${pct(pior.media)}. The goal is ${META}.`);

  return (
    <section aria-labelledby="trava">
      <h2 id="trava" className="h-sec text-ink">{t("Onde a turma trava", "Where the class gets stuck")}</h2>
      {!mastery ? (
        <p role="alert" className="mt-1 text-ink">{t("Não foi possível carregar o domínio da turma. Recarregue a página para tentar de novo.", "Couldn't load class mastery. Reload the page to try again.")}</p>
      ) : linhas.length === 0 ? (
        <p className="mt-1 text-muted">{t("Aparece aqui quando os alunos responderem os primeiros quizzes.", "This fills in once students answer their first quizzes.")}</p>
      ) : (
        <>
          <p className="mt-1 text-muted">{resumo}</p>

          <div className="mt-5 hidden overflow-x-auto sm:block" tabIndex={0} role="region" aria-labelledby="trava">
            <table className="prof-matriz">
              <thead>
                <tr>
                  <th scope="col">{t("Aluno", "Student")}</th>
                  {colunas.map((c) => <th key={c.competency_id} scope="col">{c.nome}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr className="media">
                  <th scope="row">{t("Média da turma", "Class average")}</th>
                  {colunas.map((c) => <td key={c.competency_id}><Celula valor={pct(c.media)} /></td>)}
                </tr>
                {visiveis.map((r) => (
                  <tr key={r.id}>
                    <th scope="row"><a href={`#/aluno/${r.id}`} title={r.nome}>{curtos.get(r.id) ?? r.nome}</a></th>
                    {colunas.map((c) => <td key={c.competency_id}><Celula valor={r.valor.get(c.competency_id) ?? null} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="hidden sm:block">{mais}</div>

          <ul className="mt-3 divide-y divide-line sm:hidden">
            {colunas.map((c) => {
              const media = pct(c.media);
              const estado = estadoDoValor(media);
              const abaixo = linhas
                .flatMap((r) => { const v = r.valor.get(c.competency_id); return v != null && v < META ? [{ ...r, v }] : []; })
                .sort((a, b) => a.v - b.v);
              return (
                <li key={c.competency_id} className="py-3">
                  <p className="text-ink">{c.nome}</p>
                  <div className="mt-1.5 flex items-center gap-3">
                    {media != null && <BarraDominio valor={media} estado={estado} className="min-w-0 flex-1" />}
                    {media != null && <span className="w-7 text-right font-semibold text-ink">{media}</span>}
                    <Estado estado={estado} className="min-w-[8.5rem]" />
                  </div>
                  {abaixo.length > 0 && (
                    <details className="group">
                      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
                        {abaixo.length === 1 ? t("1 aluno abaixo da meta", "1 student below goal") : t(`${abaixo.length} alunos abaixo da meta`, `${abaixo.length} students below goal`)}
                        <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden="true" />
                      </summary>
                      <ul className="hidden group-open:block">
                        {abaixo.map((r) => (
                          <li key={r.id}>
                            <a href={`#/aluno/${r.id}`} className="flex min-h-[44px] items-center justify-between gap-4 text-ink">
                              <span className="min-w-0">{curtos.get(r.id) ?? r.nome}</span>
                              <Celula valor={r.v} />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>

          {semResposta.length > 0 && (
            <p className="mt-4 text-sm text-muted">
              {t("Ainda sem respostas nesta matéria: ", "No answers in this course yet: ")}
              {enumera(semResposta.slice(0, semResposta.length > 7 ? 6 : 7).map((a) => curtos.get(a.student_id) ?? a.nome).concat(semResposta.length > 7 ? [t(`mais ${semResposta.length - 6}`, `${semResposta.length - 6} more`)] : []), t)}.
            </p>
          )}
        </>
      )}
    </section>
  );
};

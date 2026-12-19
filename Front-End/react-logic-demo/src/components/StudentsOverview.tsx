/*
Visão operacional aluno a aluno da tela "Minha turma" (#/tutor).

Coloca cada estudante em primeiro plano com situação (atenção / acompanhar / no
caminho), indicadores essenciais, próximo passo sugerido ao professor e domínio
por competência expansível no próprio card.
*/
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { useT } from "../i18n";
import { MasteryColumn, MasteryRow, TurmaStudent, TutorAlert } from "../services/api";
import { motivoLabel, riscoDetalhe } from "./TutorPanel";
import { StatusIcon, StatusKind } from "./ui/Relevo";

export interface TutorMasteryData {
  competencias: MasteryColumn[];
  matriz: MasteryRow[];
}

export interface StudentsOverviewProps {
  alunos: TurmaStudent[];
  mastery: TutorMasteryData | null;
  alertas: TutorAlert[];
}

type Situacao = "atencao" | "acompanhar" | "no_caminho";
type Filtro = "todos" | Situacao;
type Translate = (pt: string, en: string) => string;

interface CompetencyItem {
  competency_id: number;
  nome: string;
  p: number | null;
}

interface SubjectGroup {
  key: string;
  nome: string;
  itens: CompetencyItem[];
}

function classificarSituacao(a: TurmaStudent): Situacao {
  const emRisco = a.risco ? a.risco.em_risco : (a.taxa_erro ?? 0) > 0.5;
  if (emRisco) return "atencao";
  if ((a.risco?.score ?? 0) > 0) return "acompanhar";
  return "no_caminho";
}

function scoreOrdenacao(a: TurmaStudent): number {
  if (a.risco) return a.risco.score;
  return (a.taxa_erro ?? 0) > 0.5 ? 50 : 0;
}

function extrairIniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function formatarUltimoAcesso(dias: number | null, t: Translate): string {
  if (dias == null) return "—";
  if (dias <= 0) return t("hoje", "today");
  return t(`há ${dias}d`, `${dias}d ago`);
}

function sugerirProximoPasso(a: TurmaStudent, situacao: Situacao, mediaAluno: number | null, t: Translate): string {
  const principal = situacao !== "no_caminho" ? a.risco?.principal : null;

  if (principal === "inatividade") {
    return a.dias_sem_acesso != null
      ? t(`Entrar em contato: está há ${a.dias_sem_acesso}d sem acessar`, `Reach out: inactive for ${a.dias_sem_acesso}d`)
      : t("Entrar em contato: sem acesso recente", "Reach out: no recent access");
  }
  if (principal === "erro_quiz" || (!a.risco && situacao === "atencao" && a.taxa_erro != null)) {
    const pct = a.taxa_erro != null ? Math.round(a.taxa_erro * 100) : null;
    return pct != null
      ? t(`Revisar o conteúdo: erra ${pct}% no quiz`, `Review content: ${pct}% quiz error rate`)
      : t("Revisar o conteúdo: taxa de erro alta no quiz", "Review content: high quiz error rate");
  }
  if (principal === "dominio_caindo") {
    return t("Propor revisão: o domínio está caindo", "Suggest a review: mastery is dropping");
  }
  if (principal === "revisoes_vencidas") {
    const rev = a.revisoes_vencidas ?? 0;
    if (rev === 1) return t("Lembrar de 1 revisão vencida", "Remind about 1 overdue review");
    if (rev > 1) return t(`Lembrar das ${rev} revisões vencidas`, `Remind about ${rev} overdue reviews`);
    return t("Lembrar das revisões vencidas", "Remind about overdue reviews");
  }
  if (principal === "consumo_baixo") {
    return t("Incentivar o estudo: pouco conteúdo consumido", "Encourage study: little content completed");
  }
  if (principal) {
    return t(`Acompanhar sinal: ${motivoLabel(principal, t)}`, `Check signal: ${motivoLabel(principal, t)}`);
  }

  if (mediaAluno != null && mediaAluno >= 0.8) {
    return t("Propor o modo desafio", "Suggest challenge mode");
  }
  return t("Manter o ritmo", "Keep up the pace");
}

const situacaoVisual: Record<Situacao, { kind: StatusKind; tagClass: string }> = {
  atencao: { kind: "low", tagClass: "tag-low" },
  acompanhar: { kind: "mid", tagClass: "tag-mid" },
  no_caminho: { kind: "ok", tagClass: "tag-ok" }
};

const situacaoPeso: Record<Situacao, number> = {
  atencao: 2,
  acompanhar: 1,
  no_caminho: 0
};

export const StudentsOverview = ({ alunos, mastery, alertas }: StudentsOverviewProps) => {
  const t = useT();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [expandidos, setExpandidos] = useState<Set<number>>(() => new Set());

  // Reflete imediatamente alertas marcados como tratados no painel lateral,
  // mantendo fallback para `alertas_abertos` quando a lista de alertas não cobre o aluno.
  const alertasPorAluno = useMemo(() => {
    const presentes = new Set<number>();
    const abertos = new Map<number, number>();
    // /tutor/alerts devolve só os 50 mais recentes: com a lista cheia, um aluno pode ter
    // alerta aberto mais antigo fora dela. Aí vale a contagem completa do backend.
    if (alertas.length >= 50) return { presentes, abertos };
    for (const al of alertas) {
      presentes.add(al.student_id);
      if (!al.read) {
        abertos.set(al.student_id, (abertos.get(al.student_id) ?? 0) + 1);
      }
    }
    return { presentes, abertos };
  }, [alertas]);

  const matrizPorAluno = useMemo(() => {
    const mapa = new Map<number, Map<number, number | null>>();
    if (!mastery) return mapa;
    for (const row of mastery.matriz) {
      const celulas = new Map<number, number | null>();
      for (const cell of row.celulas) {
        celulas.set(cell.competency_id, cell.p_mastery);
      }
      mapa.set(row.student_id, celulas);
    }
    return mapa;
  }, [mastery]);

  const enriquecidos = useMemo(() => {
    const cols = mastery?.competencias ?? [];
    const temMaterias = cols.some((c) => Boolean(c.subject_nome?.trim()));

    return alunos
      .map((aluno) => {
        const situacao = classificarSituacao(aluno);
        const alertasAbertos = alertasPorAluno.presentes.has(aluno.student_id)
          ? (alertasPorAluno.abertos.get(aluno.student_id) ?? 0)
          : aluno.alertas_abertos;

        const celulas = matrizPorAluno.get(aluno.student_id);
        const valoresValidos: number[] = [];
        if (celulas) {
          for (const val of celulas.values()) {
            if (val != null) valoresValidos.push(val);
          }
        }
        const mediaAluno =
          valoresValidos.length > 0
            ? valoresValidos.reduce((acc, v) => acc + v, 0) / valoresValidos.length
            : null;
        const naMeta = valoresValidos.filter((p) => p >= 0.8).length;

        // Agrupa as competências por matéria (subject_nome) preservando a ordem das disciplinas.
        const gruposMap = new Map<string, SubjectGroup>();
        for (const col of cols) {
          const nomeMateria = temMaterias ? (col.subject_nome?.trim() || t("Outras", "Other")) : "";
          const chave = nomeMateria || "__geral__";
          let grupo = gruposMap.get(chave);
          if (!grupo) {
            grupo = { key: chave, nome: nomeMateria, itens: [] };
            gruposMap.set(chave, grupo);
          }
          grupo.itens.push({
            competency_id: col.competency_id,
            nome: col.nome,
            p: celulas?.get(col.competency_id) ?? null
          });
        }

        return {
          aluno,
          situacao,
          alertasAbertos,
          mediaAluno,
          naMeta,
          totalComDado: valoresValidos.length,
          grupos: Array.from(gruposMap.values())
        };
      })
      .sort((a, b) => {
        const diffSituacao = situacaoPeso[b.situacao] - situacaoPeso[a.situacao];
        if (diffSituacao !== 0) return diffSituacao;
        const diffScore = scoreOrdenacao(b.aluno) - scoreOrdenacao(a.aluno);
        if (diffScore !== 0) return diffScore;
        if (b.alertasAbertos !== a.alertasAbertos) return b.alertasAbertos - a.alertasAbertos;
        return a.aluno.nome.localeCompare(b.aluno.nome);
      });
  }, [alunos, mastery, alertasPorAluno, matrizPorAluno, t]);

  const contagens = useMemo(() => {
    let atencao = 0;
    let acompanhar = 0;
    let noCaminho = 0;
    for (const item of enriquecidos) {
      if (item.situacao === "atencao") atencao += 1;
      else if (item.situacao === "acompanhar") acompanhar += 1;
      else noCaminho += 1;
    }
    return { atencao, acompanhar, noCaminho };
  }, [enriquecidos]);

  const filtrados = useMemo(
    () => (filtro === "todos" ? enriquecidos : enriquecidos.filter((item) => item.situacao === filtro)),
    [enriquecidos, filtro]
  );

  const alternarCompetencias = (studentId: number) => {
    setExpandidos((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(studentId)) proximo.delete(studentId);
      else proximo.add(studentId);
      return proximo;
    });
  };

  const opcoesFiltro: { id: Filtro; label: string; count: number }[] = [
    { id: "todos", label: t("Todos", "All"), count: enriquecidos.length },
    { id: "atencao", label: t("Precisam de atenção", "Need attention"), count: contagens.atencao },
    { id: "acompanhar", label: t("Para acompanhar", "To monitor"), count: contagens.acompanhar },
    { id: "no_caminho", label: t("No caminho", "On track"), count: contagens.noCaminho }
  ];

  const resumoAtencao =
    contagens.atencao === 1
      ? t("1 precisa de atenção", "1 needs attention")
      : t(`${contagens.atencao} precisam de atenção`, `${contagens.atencao} need attention`);
  const resumoAcompanhar = t(`${contagens.acompanhar} para acompanhar`, `${contagens.acompanhar} to monitor`);
  const resumoNoCaminho = t(`${contagens.noCaminho} no caminho`, `${contagens.noCaminho} on track`);

  const situacaoTexto = (situacao: Situacao): string => {
    if (situacao === "atencao") return t("Precisa de atenção", "Needs attention");
    if (situacao === "acompanhar") return t("Acompanhar", "Monitor");
    return t("No caminho", "On track");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">{t("Seus alunos", "Your students")}</h2>
          <p className="num mt-1 text-sm text-muted">
            {`${resumoAtencao} · ${resumoAcompanhar} · ${resumoNoCaminho}`}
          </p>
          <p className="mt-1 text-xs text-muted">
            {t(
              "Consumo, erros e domínio são desta matéria; risco e alertas consideram o aluno em todas.",
              "Progress, error rate, and mastery are for this course; risk and alerts cover all of the student's courses."
            )}
          </p>
        </div>

        <div
          role="group"
          aria-label={t("Filtrar alunos por situação", "Filter students by status")}
          className="flex flex-wrap gap-2"
        >
          {opcoesFiltro.map((op) => {
            const ativo = filtro === op.id;
            return (
              <button
                key={op.id}
                type="button"
                aria-pressed={ativo}
                onClick={() => setFiltro(op.id)}
                className={`btn btn-sm ${ativo ? "btn-pri" : "btn-gh"}`}
              >
                <span>{op.label}</span>
                <span className="num text-xs opacity-80">({op.count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {alunos.length === 0 ? (
        <div className="card p-6 text-sm text-muted">
          {t("Nenhum aluno com atividade ainda nesta turma.", "No students with activity in this class yet.")}
        </div>
      ) : filtrados.length === 0 ? (
        <div className="card p-6 text-sm text-muted">
          {t("Nenhum aluno nesta situação.", "No students in this status.")}
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtrados.map(({ aluno, situacao, alertasAbertos, mediaAluno, naMeta, totalComDado, grupos }) => {
            const visual = situacaoVisual[situacao];
            const aberto = expandidos.has(aluno.student_id);
            const panelId = `student-outcomes-${aluno.student_id}`;
            const abrirDetalhe = () => {
              window.location.hash = `#/aluno/${aluno.student_id}`;
            };
            const proximoPasso = sugerirProximoPasso(aluno, situacao, mediaAluno, t);

            return (
              <article
                key={aluno.student_id}
                className={`card flex flex-col gap-3.5 p-4 ${situacao === "atencao" ? "border-l-2 border-l-trail" : ""}`}
              >
                {/* Identificação do aluno */}
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface-2 text-xs font-bold text-ink"
                  >
                    {extrairIniciais(aluno.nome)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold leading-snug text-ink">
                      <button
                        type="button"
                        onClick={abrirDetalhe}
                        aria-label={t(`Ver desempenho de ${aluno.nome}`, `View ${aluno.nome}'s performance`)}
                        className="rounded text-left font-semibold text-ink underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      >
                        {aluno.nome}
                      </button>
                    </h3>
                    <p className="num text-xs text-muted">
                      {t("RA", "ID")} {aluno.ra}
                    </p>
                  </div>
                </div>

                {/* Selo de situação (ícone + texto) e alertas abertos */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`tag ${visual.tagClass}`}
                    title={aluno.risco ? riscoDetalhe(aluno.risco, t) : undefined}
                  >
                    <StatusIcon kind={visual.kind} />
                    <span>{situacaoTexto(situacao)}</span>
                  </span>

                  {alertasAbertos > 0 && (
                    <span className="tag tag-low">
                      <StatusIcon kind="low" />
                      <span>
                        {alertasAbertos === 1
                          ? t("1 alerta aberto", "1 open alert")
                          : t(`${alertasAbertos} alertas abertos`, `${alertasAbertos} open alerts`)}
                      </span>
                    </span>
                  )}
                </div>

                {/* 3 indicadores lado a lado */}
                <dl className="grid grid-cols-3 gap-2 rounded border border-line bg-bg p-2.5">
                  <div className="flex flex-col justify-between">
                    <dt className="k k-muted text-[10px]">{t("Progresso", "Progress")}</dt>
                    <dd className="num mt-1 text-sm font-semibold text-ink">
                      {Math.round(aluno.consumo_percentual)}%
                    </dd>
                  </div>
                  <div className="flex flex-col justify-between">
                    <dt className="k k-muted text-[10px]">{t("Domínio médio", "Avg. mastery")}</dt>
                    <dd className="num mt-1 text-sm font-semibold text-ink">
                      {mediaAluno != null ? `${Math.round(mediaAluno * 100)}%` : "—"}
                    </dd>
                  </div>
                  <div className="flex flex-col justify-between">
                    <dt className="k k-muted text-[10px]">{t("Último acesso", "Last access")}</dt>
                    <dd className="num mt-1 text-sm font-semibold text-ink">
                      {formatarUltimoAcesso(aluno.dias_sem_acesso, t)}
                    </dd>
                  </div>
                </dl>

                {/* Competências na meta */}
                <p className="num text-xs text-muted">
                  {totalComDado > 0
                    ? t(
                        `${naMeta} de ${totalComDado} competências na meta`,
                        `${naMeta} of ${totalComDado} learning outcomes at goal`
                      )
                    : t("Sem dados de competências ainda", "No learning outcome data yet")}
                </p>

                {/* Próximo passo sugerido */}
                <div className="rounded border border-line bg-surface-2 px-3 py-2 text-xs">
                  <span className="k k-muted block text-[10px]">
                    {t("Próximo passo sugerido", "Suggested next step")}
                  </span>
                  <p className="mt-0.5 font-medium text-ink">{proximoPasso}</p>
                </div>

                {/* Expansão das competências por matéria */}
                <div className="mt-auto">
                  <button
                    type="button"
                    onClick={() => alternarCompetencias(aluno.student_id)}
                    aria-expanded={aberto}
                    aria-controls={panelId}
                    className="btn btn-gh btn-sm w-full justify-between"
                  >
                    <span>{t("Ver competências", "Show outcomes")}</span>
                    <ChevronDown
                      size={15}
                      aria-hidden="true"
                      className={`transition-transform ${aberto ? "rotate-180" : ""}`}
                    />
                  </button>

                  <div
                    id={panelId}
                    hidden={!aberto}
                    className="mt-3 space-y-3 border-t border-line pt-3"
                  >
                    {aberto && (
                      <>
                        {grupos.length === 0 ? (
                          <p className="text-xs text-muted">
                            {t("Ainda não há competências cadastradas.", "No learning outcomes available yet.")}
                          </p>
                        ) : (
                          grupos.map((grupo) => (
                            <div key={grupo.key} className="space-y-2">
                              {grupo.nome && (
                                <h4 className="k k-muted text-[10.5px]">{grupo.nome}</h4>
                              )}
                              <ul className="space-y-2">
                                {grupo.itens.map((item) => {
                                  const pct = item.p != null ? Math.round(item.p * 100) : null;
                                  const marca = item.p == null ? "" : item.p >= 0.8 ? "✓ " : item.p < 0.4 ? "▲ " : "";
                                  const corValor =
                                    item.p == null
                                      ? "text-muted"
                                      : item.p >= 0.8
                                        ? "font-semibold text-mata"
                                        : item.p < 0.4
                                          ? "font-semibold text-trail-text"
                                          : "font-medium text-ink";
                                  const corBarra =
                                    item.p != null && item.p >= 0.8
                                      ? "bg-mata"
                                      : item.p != null && item.p < 0.4
                                        ? "bg-trail"
                                        : "bg-ink";

                                  return (
                                    <li key={item.competency_id} className="space-y-1">
                                      <div className="flex items-baseline justify-between gap-2 text-xs">
                                        <span className="min-w-0 flex-1 leading-snug text-ink">
                                          {item.nome}
                                        </span>
                                        <span className={`num shrink-0 text-[11px] ${corValor}`}>
                                          {pct != null ? (
                                            <>
                                              {marca}
                                              {pct}%
                                              {item.p != null && item.p >= 0.8 && (
                                                <span className="sr-only"> {t("(na meta)", "(at goal)")}</span>
                                              )}
                                              {item.p != null && item.p < 0.4 && (
                                                <span className="sr-only">
                                                  {" "}
                                                  {t("(precisa de atenção)", "(needs attention)")}
                                                </span>
                                              )}
                                            </>
                                          ) : (
                                            t("sem dados", "no data")
                                          )}
                                        </span>
                                      </div>
                                      <div
                                        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
                                        aria-hidden="true"
                                      >
                                        {pct != null && (
                                          <div
                                            className={`h-full rounded-full ${corBarra}`}
                                            style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                                          />
                                        )}
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          ))
                        )}

                        <div className="border-t border-line pt-2.5">
                          <a
                            href={`#/aluno/${aluno.student_id}`}
                            className="inline-flex items-center rounded text-xs font-semibold text-ink underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            {t("Ver desempenho completo →", "View full performance →")}
                          </a>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

/*
Visão do programa (#/gestor) — painel estratégico do coordenador com dados
agregados da turma (sem olhar aluno por aluno, papel de "Minha turma"):
  - 5 KPIs do programa (alunos ativos, em risco, progresso médio, quiz e competências na meta);
  - saúde por matéria em cards (aproveitamento, acertos/erros, domínio médio e competências na meta);
  - competências da turma agrupadas por matéria (OutcomesOverview);
  - engajamento, eficácia do agente Learnia e saúde das questões;
  - vídeo (consumo real), onde a turma trava, lacunas de conteúdo e catálogo de rastreamento recolhido.

A11y: cada bloco é uma região com heading em ordem; os números aparecem sempre
em texto; nada depende só de cor.
*/
import { AlertTriangle, CheckCircle2, ChevronDown, Gauge, Target, Users, XCircle } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { MasteryColumn, SubjectRollup, TutorOverview, getTutorMastery, getTutorOverview } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { resourceTypeLabel } from "../services/labels";
import { formatNumber } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";
import { EngagementPanel } from "./EngagementPanel";
import { OutcomesOverview } from "./OutcomesOverview";
import { AgentKpi } from "./AgentKpi";
import { QuestionHealth } from "./QuestionHealth";

// Catálogo: chave vinda do backend (rastreamento) -> rótulo amigável.
const CATALOGO: { key: string; pt: string; en: string }[] = [
  { key: "interacoes", pt: "Interações (scroll, clique, vídeo)", en: "Interactions (scroll, click, video)" },
  { key: "ova_progress", pt: "Progresso por módulo (tempo e % de leitura)", en: "Module progress (time and % read)" },
  { key: "progresso_recursos", pt: "Consumo de recursos (vídeo/podcast/atividade)", en: "Resource progress (video/podcast/activity)" },
  { key: "tentativas_quiz", pt: "Tentativas de quiz (certas e erradas)", en: "Quiz attempts (correct and incorrect)" },
  { key: "eventos_aprendizado", pt: "Eventos de aprendizado (login, tutor, mídia)", en: "Learning events (sign-in, AI chat, media)" },
  { key: "linhas_mastery", pt: "Domínio estimado por competência (BKT)", en: "Estimated mastery per learning outcome (BKT)" },
  { key: "leitura_por_secao", pt: "Leitura por seção do módulo (onde o aluno travou)", en: "Reading by module section (where students get stuck)" },
  { key: "consentimentos", pt: "Consentimentos LGPD", en: "GDPR/LGPD consents" }
];

// O que ainda NÃO é rastreado (transparência com a coordenação).
const NAO_RASTREADO: { pt: string; en: string }[] = [
  { pt: "Submissão e correção de atividades práticas", en: "Hands-on activity submission and grading" }
];

interface KpiProps {
  icon: ReactNode;
  label: string;
  value: string;
  alerta?: boolean;
}
const Kpi = ({ icon, label, value, alerta }: KpiProps) => (
  <div className="card p-5">
    <div className="k k-muted flex items-center justify-between gap-2">
      {label}
      <span className="[&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{icon}</span>
    </div>
    <div
      className={`num mt-3 text-[34px] font-bold leading-none tracking-[-0.04em] [font-variant-numeric:tabular-nums] ${
        alerta ? "text-trail-text" : "text-ink"
      }`}
    >
      {value}
    </div>
  </div>
);

function competenciasDaMateria(s: SubjectRollup, competencias: MasteryColumn[]): MasteryColumn[] {
  return competencias.filter((c) => {
    if (c.subject_id != null) return c.subject_id === s.subject_id;
    if (c.subject_nome) return c.subject_nome.trim().toLowerCase() === s.subject_nome.trim().toLowerCase();
    return false;
  });
}

export const ManagerDashboard = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [data, setData] = useState<TutorOverview | null>(null);
  const [competencias, setCompetencias] = useState<MasteryColumn[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let ativo = true;
    Promise.all([
      getTutorOverview(),
      getTutorMastery()
        .then((r) => r.competencias ?? [])
        .catch(() => [] as MasteryColumn[])
    ])
      .then(([overview, comps]) => {
        if (!ativo) return;
        setData(overview);
        setCompetencias(comps);
      })
      .catch(() => {
        if (ativo) setError(true);
      });
    return () => {
      ativo = false;
    };
  }, []);

  if (error) {
    return (
      <div className="rounded border border-trail/40 bg-trail/10 p-6 text-trail-text" role="alert">
        {t("Não foi possível carregar a visão do programa.", "Couldn't load the program overview.")}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <RelevoLoader size={44} />
        <span className="sr-only" role="status">{t("Carregando", "Loading")}</span>
      </div>
    );
  }

  const totalRespostasQuiz = data.quiz.acertos + data.quiz.erros;
  const aproveitamento =
    totalRespostasQuiz > 0 ? Math.round((100 * data.quiz.acertos) / totalRespostasQuiz) : null;

  const compsComDado = competencias.filter((c) => c.n > 0);
  const compsNaMeta = compsComDado.filter((c) => c.media != null && c.media >= 0.8);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="k k-muted">{t("Coordenação", "Program coordination")}</p>
          <h1 className="h-display mt-2 text-ink">{t("Visão do programa", "Program overview")}</h1>
          <p className="mt-2 max-w-3xl text-muted">
            {t(
              "Como vão as matérias, as competências e a própria Learnia. Para ver aluno por aluno, use Minhas turmas.",
              "How courses, learning outcomes, and Learnia itself are performing. To inspect individual students, use My classes."
            )}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-gh shrink-0"
          onClick={() => {
            window.location.hash = "#/tutor";
          }}
        >
          {t("Ver alunos", "View students")}
        </button>
      </div>

      {/* KPIs do programa (5) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Kpi
          icon={<Users size={18} />}
          label={t("Alunos ativos", "Active students")}
          value={String(data.turma.alunos_ativos)}
        />
        <Kpi
          icon={<AlertTriangle size={18} />}
          label={t("Em risco", "At risk")}
          value={String(data.turma.em_risco)}
          alerta={data.turma.em_risco > 0}
        />
        <Kpi
          icon={<Gauge size={18} />}
          label={t("Progresso médio", "Average progress")}
          value={`${data.consumo.percentual_medio}%`}
        />
        <Kpi
          icon={<CheckCircle2 size={18} />}
          label={t("Aproveitamento no quiz", "Quiz accuracy")}
          value={aproveitamento !== null ? `${aproveitamento}%` : "—"}
        />
        <Kpi
          icon={<Target size={18} />}
          label={t("Competências na meta", "Outcomes on target")}
          value={`${compsNaMeta.length}/${compsComDado.length}`}
        />
      </div>

      {/* Saúde por matéria — cards agregados em grid 1/2/3 colunas */}
      <div className="card p-6">
        <h2 className="lab">{t("Saúde por matéria", "Course health")}</h2>
        <p className="mt-1 text-sm text-muted">
          {t(
            "Aproveitamento nos quizzes, domínio médio estimado e competências que já atingiram a meta (≥ 80%).",
            "Quiz accuracy, average estimated mastery, and learning outcomes on target (≥ 80%)."
          )}
        </p>
        {data.por_assunto.length === 0 ? (
          <p className="mt-4 rounded bg-bg p-4 text-sm text-muted">
            {t("Ainda não há respostas registradas nesta turma.", "No answers recorded in this class yet.")}
          </p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.por_assunto.map((s) => {
              const resp = s.acertos + s.erros;
              const perc = resp > 0 ? Math.round((100 * s.acertos) / resp) : null;
              const dominio = s.dominio_medio != null ? Math.round(s.dominio_medio * 100) : null;
              const colsMateria = competenciasDaMateria(s, competencias);
              const colsMateriaComDado = colsMateria.filter((c) => c.n > 0);
              const colsMateriaNaMeta = colsMateriaComDado.filter((c) => c.media != null && c.media >= 0.8);

              return (
                <div
                  key={s.subject_id}
                  className="flex flex-col justify-between rounded border border-line bg-bg p-4"
                >
                  <div>
                    <h3 className="text-base font-bold text-ink">{s.subject_nome}</h3>
                    <div className="mt-3 flex items-baseline justify-between gap-2">
                      <div>
                        <span className="num text-2xl font-bold text-ink">
                          {perc != null ? `${perc}%` : "—"}
                        </span>
                        <span className="ml-1.5 text-xs text-muted">
                          {t("no quiz", "quiz accuracy")}
                        </span>
                      </div>
                      <span className="text-xs text-muted num">
                        <span className="text-mata font-medium">
                          {s.acertos} {s.acertos === 1 ? t("acerto", "correct") : t("acertos", "correct")}
                        </span>
                        {" · "}
                        <span className="text-trail-text font-medium">
                          {s.erros} {s.erros === 1 ? t("erro", "incorrect") : t("erros", "incorrect")}
                        </span>
                      </span>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
                    <div>
                      <dt className="text-xs text-muted">{t("Domínio médio", "Avg. mastery")}</dt>
                      <dd className="num mt-0.5 font-semibold text-ink">
                        {dominio != null ? `${dominio}%` : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">{t("Competências na meta", "Outcomes on target")}</dt>
                      <dd className="num mt-0.5 font-semibold text-ink">
                        {colsMateriaComDado.length > 0
                          ? `${colsMateriaNaMeta.length}/${colsMateriaComDado.length}`
                          : "—"}
                      </dd>
                    </div>
                  </dl>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Competências agregadas, engajamento, eficácia do agente e saúde das questões */}
      <OutcomesOverview competencias={competencias} />
      <EngagementPanel />
      <AgentKpi />
      <QuestionHealth />

      {/* Fase 1 — consumo REAL de vídeo */}
      {data.video && data.video.segundos_assistidos > 0 && (
        <div className="card p-6">
          <h2 className="lab">{t("Vídeo — consumo real", "Video — actual watch time")}</h2>
          <p className="mt-1 text-sm text-muted">
            {t(
              "Cobertura é o trecho do vídeo efetivamente percorrido (pular à frente não conta).",
              "Coverage is the portion of the video actually played through (skipping ahead doesn't count)."
            )}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <div className="num text-2xl font-bold text-ink">{data.video.cobertura_media}%</div>
              <div className="k k-muted">{t("cobertura média", "average coverage")}</div>
            </div>
            <div>
              <div className="num text-2xl font-bold text-ink">
                {Math.round(data.video.segundos_assistidos / 60)} min
              </div>
              <div className="k k-muted">{t("assistidos pela turma", "watched by the class")}</div>
            </div>
            {data.video.ponto_abandono_medio != null && (
              <div>
                <div className="num text-2xl font-bold text-ink">
                  {Math.floor(data.video.ponto_abandono_medio / 60)}m
                  {String(data.video.ponto_abandono_medio % 60).padStart(2, "0")}s
                </div>
                <div className="k k-muted">{t("ponto médio de abandono", "average drop-off point")}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fase 2 — onde a turma trava */}
      {data.secoes_dificeis && data.secoes_dificeis.length > 0 && (
        <div className="card p-6">
          <h2 className="lab">{t("Onde a turma trava", "Where the class gets stuck")}</h2>
          <p className="mt-1 text-sm text-muted">
            {t(
              "Seções com maior tempo de leitura e mais releituras — candidatas a revisão do conteúdo.",
              "Sections with the longest reading time and most re-reads — candidates for content revision."
            )}
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-bg text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">{t("Seção", "Section")}</th>
                  <th className="px-3 py-2 font-semibold">{t("Módulo", "Module")}</th>
                  <th className="px-3 py-2 font-semibold">{t("Alunos", "Students")}</th>
                  <th className="px-3 py-2 font-semibold">{t("Tempo médio", "Avg. time")}</th>
                  <th className="px-3 py-2 font-semibold">{t("Releituras", "Re-reads")}</th>
                </tr>
              </thead>
              <tbody>
                {data.secoes_dificeis.map((s) => (
                  <tr key={`${s.ova_id}-${s.section_id}`} className="border-t border-line">
                    <td className="px-4 py-2 font-semibold text-ink">{s.section_id}</td>
                    <td className="px-3 py-2 text-muted">{s.ova_nome}</td>
                    <td className="num px-3 py-2">{s.alunos}</td>
                    <td className="num px-3 py-2">
                      {Math.floor(s.segundos_medios / 60)}m{String(s.segundos_medios % 60).padStart(2, "0")}s
                    </td>
                    <td className="num px-3 py-2">
                      <span className={s.releituras_por_aluno > 1 ? "font-bold text-ink" : "text-ink"}>
                        {s.releituras_por_aluno}×
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Fase 4 (§6.2) — lacunas de conteúdo */}
      {data.lacunas_conteudo && data.lacunas_conteudo.length > 0 && (
        <div className="rounded border border-line-strong bg-surface-2 p-6">
          <h2 className="flex items-center gap-2 text-xl font-bold text-ink">
            <XCircle size={20} className="text-ink" aria-hidden="true" />
            {t("Lacunas de conteúdo para o reforço", "Content gaps for personalized practice")}
          </h2>
          <p className="mt-1 text-sm text-ink">
            {t(
              "Estas competências não têm material suficiente para a Learnia montar um reforço eficaz: são necessárias ao menos 3 questões e 2 formatos de material.",
              "These learning outcomes don't have enough material for Learnia to build effective practice paths: at least 3 questions and 2 resource formats are needed."
            )}
          </p>
          <ul className="mt-4 space-y-2">
            {data.lacunas_conteudo.map((c) => (
              <li key={c.competency_id} className="rounded border border-line-strong bg-surface p-3 text-sm">
                <span className="font-semibold text-ink">{c.nome}</span>
                <span className="text-muted"> · {c.assunto}</span>
                <div className="mt-1 text-muted">
                  {c.questoes} {c.questoes === 1 ? t("questão", "question") : t("questões", "questions")}
                  {" · "}
                  {c.formatos.length > 0
                    ? `${t("formatos", "formats")}: ${c.formatos.map((f) => resourceTypeLabel(f, lang)).join(", ")}`
                    : t("nenhum material de reforço", "no practice material")}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Catálogo de rastreamento — fechado por padrão em <details> */}
      <details className="card group p-6">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink [&::-webkit-details-marker]:hidden">
          <h2 className="lab">{t("O que a plataforma rastreia", "What the platform tracks")}</h2>
          <ChevronDown
            size={18}
            className="shrink-0 text-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <div className="mt-3">
          <p className="text-sm text-muted">
            {t(
              "Cada sinal com a contagem real de registros da turma. Tudo abaixo persiste no banco.",
              "Each learning signal and its live record count for this class."
            )}
          </p>
          <ul className="mt-4 divide-y divide-line">
            {CATALOGO.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-3 py-3">
                <span className="flex items-center gap-2 text-sm text-ink">
                  <CheckCircle2 size={16} className="text-mata" aria-hidden="true" />
                  {t(c.pt, c.en)}
                </span>
                <span className="num shrink-0 text-sm">
                  <strong className="text-ink">{formatNumber(data.rastreamento[c.key] ?? 0, lang)}</strong>{" "}
                  <span className="text-muted">{t("registros", "records")}</span>
                </span>
              </li>
            ))}
          </ul>

          <h3 className="k mt-6 text-muted">
            {t("Ainda não rastreado", "Not tracked yet")}
          </h3>
          <ul className="mt-2 space-y-2">
            {NAO_RASTREADO.map((c) => (
              <li key={c.pt} className="flex items-center gap-2 text-sm text-muted">
                <XCircle size={16} className="text-muted" aria-hidden="true" />
                {t(c.pt, c.en)}
              </li>
            ))}
          </ul>
        </div>
      </details>
    </section>
  );
};

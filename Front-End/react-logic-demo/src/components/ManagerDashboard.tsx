/*
"Visão do programa" (#/gestor), para a coordenação: como vão as matérias, o conteúdo e a
Learnia, sem olhar aluno por aluno (isso é da página da turma). Os números gerais ficam
sempre à vista; o resto se divide em três abas, uma pergunta em cada:

  Aprendizagem   como vai cada matéria e que competências estão abaixo da meta?
  Conteúdo       o que precisa ser reescrito ou completado?
  Engajamento    os alunos estão vindo, e as sugestões da Learnia funcionam?
*/
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ContentGap, HardSection, MasteryColumn, SubjectRollup, TutorOverview, VideoDaTurma, getTutorMastery, getTutorOverview } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { resourceTypeLabel } from "../services/labels";
import { duracao, formatNumber, plural, relogio } from "../services/format";
import { useTitulosDeSecao } from "../hooks/useTitulosDeSecao";
import { RelevoLoader } from "./brand/RelevoLoader";
import { EngagementPanel } from "./EngagementPanel";
import { OutcomesOverview } from "./OutcomesOverview";
import { AgentKpi } from "./AgentKpi";
import { QuestionHealth } from "./QuestionHealth";
import { Abas, ErroDeCarga, Numeros, useCorte } from "./professor/comum";
import { MarcaMateria } from "./professor/Relevo";
import { enumera, maiuscula } from "./professor/situacao";
import { IconeEstado, META, estadoDoValor } from "./ui/Dominio";
import { StatusIcon } from "./ui/Relevo";

// Catálogo: chave vinda do backend (rastreamento) -> rótulo amigável.
const CATALOGO: { key: string; pt: string; en: string }[] = [
  { key: "interacoes", pt: "Interações com a página (rolagem, clique, vídeo)", en: "Page interactions (scroll, click, video)" },
  { key: "ova_progress", pt: "Progresso por módulo (tempo e quanto foi lido)", en: "Module progress (time and how much was read)" },
  { key: "progresso_recursos", pt: "Uso de vídeo, podcast e atividade", en: "Use of videos, podcasts, and activities" },
  { key: "tentativas_quiz", pt: "Respostas de quiz, certas e erradas", en: "Quiz answers, correct and incorrect" },
  { key: "eventos_aprendizado", pt: "Eventos de estudo (entrada, tutor, mídia)", en: "Study events (sign-in, tutor, media)" },
  { key: "linhas_mastery", pt: "Domínio estimado por competência", en: "Estimated mastery per learning outcome" },
  { key: "leitura_por_secao", pt: "Leitura por seção do módulo", en: "Reading by module section" },
  { key: "sessoes_estudo", pt: "Sessões de estudo com tempo medido", en: "Study sessions with measured time" },
  { key: "consentimentos", pt: "Consentimentos de privacidade", en: "Privacy consents" }
];

type Aba = "aprendizagem" | "conteudo" | "engajamento";

const acertoDe = (acertos: number, erros: number) => (acertos + erros > 0 ? Math.round((100 * acertos) / (acertos + erros)) : null);
const naMeta = (c: MasteryColumn) => c.media != null && Math.round(c.media * 100) >= META;
const competenciasDaMateria = (s: SubjectRollup, competencias: MasteryColumn[]) =>
  competencias.filter((c) => c.n > 0 && (c.subject_id != null ? c.subject_id === s.subject_id : c.subject_nome?.trim().toLowerCase() === s.subject_nome.trim().toLowerCase()));

const PorMateria = ({ materias, competencias }: { materias: SubjectRollup[]; competencias: MasteryColumn[] }) => {
  const t = useT();
  const semDado = <span className="text-muted">{t("sem respostas", "no answers")}</span>;
  const col = { acerto: t("Acerto no quiz", "Quiz accuracy"), dominio: t("Domínio médio", "Avg. mastery"), meta: t("Competências na meta", "Outcomes at goal") };
  return (
    <section aria-labelledby="materias">
      <h2 id="materias" className="h-sec mb-4 text-ink">{t("Por matéria", "By course")}</h2>
      {materias.length === 0 ? (
        <p className="text-muted">{t("Ainda não há respostas de quiz.", "There are no quiz answers yet.")}</p>
      ) : (
        <table className="tab-lista prof-uma prof-meio">
          <thead>
            <tr>
              <th scope="col">{t("Matéria", "Course")}</th>
              {Object.values(col).map((c) => <th key={c} scope="col" className="dir">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {materias.map((s) => {
              const acerto = acertoDe(s.acertos, s.erros);
              const dominio = s.dominio_medio != null ? Math.round(s.dominio_medio * 100) : null;
              const comps = competenciasDaMateria(s, competencias);
              return (
                <tr key={s.subject_id}>
                  <th scope="row">
                    <span className="flex items-center gap-3">
                      <MarcaMateria subjectId={s.subject_id} tamanho="selo" />
                      {s.subject_nome}
                    </span>
                  </th>
                  <td className="dir" data-col={col.acerto}>{acerto != null ? `${acerto}%` : semDado}</td>
                  <td className="dir" data-col={col.dominio}>
                    {dominio != null ? <span className="inline-flex items-center gap-2"><IconeEstado estado={estadoDoValor(dominio)} />{dominio}</span> : semDado}
                  </td>
                  <td className="dir" data-col={col.meta}>
                    {comps.length > 0 ? t(`${comps.filter(naMeta).length} de ${comps.length}`, `${comps.filter(naMeta).length} of ${comps.length}`) : semDado}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
};

const SecoesDificeis = ({ secoes }: { secoes: HardSection[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const titulo = useTitulosDeSecao(secoes);
  const [visiveis, mais] = useCorte(secoes, 5, (n) => t(`Mostrar as outras ${n}`, `Show the other ${n}`));
  const col = { tempo: t("Tempo médio", "Avg. time"), corrida: t("Leitura corrida", "Straight read"), vezes: t("Leituras por aluno", "Reads per student"), alunos: t("Alunos", "Students") };
  return (
    <section aria-labelledby="secoes">
      <h2 id="secoes" className="h-sec text-ink">{t("Onde a leitura demora mais", "Where reading takes longest")}</h2>
      <p className="mb-5 mt-1 text-muted">{t("Compara o tempo da turma com o de uma leitura corrida. Demorar bem mais e voltar várias vezes costuma indicar um texto difícil.", "Compares class time with a straight read. Taking much longer and coming back often usually points to a hard text.")}</p>
      <table className="tab-lista prof-uma">
        <thead>
          <tr>
            <th scope="col">{t("Seção", "Section")}</th>
            {Object.values(col).map((c) => <th key={c} scope="col" className="dir">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {visiveis.map((s) => (
            <tr key={`${s.ova_id}-${s.section_id}`}>
              <th scope="row">
                {titulo(s)}
                <span className="block text-sm font-normal text-muted">{s.ova_nome}</span>
              </th>
              <td className="dir" data-col={col.tempo}>{duracao(s.segundos_medios)}</td>
              <td className="dir" data-col={col.corrida}>{s.segundos_esperados != null ? duracao(s.segundos_esperados) : <span className="text-muted">{t("sem dado", "no data")}</span>}</td>
              <td className="dir" data-col={col.vezes}>{formatNumber(s.releituras_por_aluno, lang, 1)}</td>
              <td className="dir" data-col={col.alunos}>{s.alunos}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {mais}
    </section>
  );
};

const Videos = ({ videos }: { videos: VideoDaTurma[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [visiveis, mais] = useCorte(videos, 8, (n) => t(`Mostrar os outros ${n}`, `Show the other ${n}`));
  const col = { visto: t("Assistido", "Watched"), param: t("Onde param", "Where they stop"), alunos: t("Alunos", "Students") };
  const quebrados = videos.filter((v) => v.nao_abriu > 0).length;
  return (
    <section aria-labelledby="videos">
      <h2 id="videos" className="h-sec text-ink">{t("Vídeos", "Videos")}</h2>
      <p className="mb-5 mt-1 text-muted">{t("Conta só o que tocou com a página à vista; pular para a frente não conta. A barra mostra que partes a turma viu: quanto mais escura, mais alunos.", "Counts only what played with the page visible; skipping ahead doesn't count. The bar shows which parts the class watched: the darker, the more students.")}</p>
      {quebrados > 0 && (
        <p className="mb-4 font-semibold text-ink">{plural(quebrados, lang, ["vídeo não abriu para algum aluno: confira o link", "vídeos não abriram para algum aluno: confira os links"], ["video failed to open for a student: check the link", "videos failed to open for a student: check the links"])}</p>
      )}
      <table className="tab-lista prof-uma">
        <thead>
          <tr>
            <th scope="col">{t("Vídeo", "Video")}</th>
            {Object.values(col).map((c) => <th key={c} scope="col" className="dir">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {visiveis.map((v) => (
            <tr key={v.resource_id}>
              <th scope="row">
                {v.titulo}
                <span className="block text-sm font-normal text-muted">
                  {v.ova_nome}{v.nao_abriu > 0 && `, ${t("não abriu para", "failed to open for")} ${plural(v.nao_abriu, lang, ["aluno", "alunos"], ["student", "students"])}`}
                </span>
                {v.retencao.length > 0 && (
                  <span role="img" aria-label={t(`Alunos que viram cada parte, do começo ao fim: ${v.retencao.filter((_, i) => i % 5 === 0).join("%, ")}%`, `Students who watched each part, start to end: ${v.retencao.filter((_, i) => i % 5 === 0).join("%, ")}%`)} className="mt-2 flex h-2 max-w-sm overflow-hidden rounded-sm bg-surface-2">
                    {v.retencao.map((p, i) => <span key={i} className="h-full flex-1 bg-ink" style={{ opacity: p / 100 }} />)}
                  </span>
                )}
              </th>
              <td className="dir" data-col={col.visto}>{v.alunos ? `${v.assistido_perc}%` : <span className="text-muted">{t("ninguém", "no one")}</span>}</td>
              <td className="dir" data-col={col.param}>
                {v.param_em != null
                  ? <>{relogio(v.param_em)}{v.duracao && <span className="text-muted">{t(` de ${relogio(v.duracao)}`, ` of ${relogio(v.duracao)}`)}</span>}</>
                  : v.alunos ? t("vão até o fim", "they finish it") : <span className="text-muted">{t("sem dado", "no data")}</span>}
              </td>
              <td className="dir" data-col={col.alunos}>{v.alunos}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {mais}
    </section>
  );
};

// A prática personalizada só funciona com 3 questões e 2 formatos por competência (Fase 4, §6.2).
const MIN_QUESTOES = 3;
const MIN_FORMATOS = 2;

const Lacunas = ({ lacunas }: { lacunas: ContentGap[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [visiveis, mais] = useCorte(lacunas, 6, (n) => t(`Mostrar as outras ${n}`, `Show the other ${n}`));
  const col = { questoes: t("Questões", "Questions"), formatos: t("Formatos de material", "Resource formats") };
  const quanto = (falta: boolean, texto: string) => (
    <span className="inline-flex items-center gap-2 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0">
      {falta && <StatusIcon kind="low" />}
      {texto}
      {falta && <span className="sr-only">{t("(falta)", "(missing)")}</span>}
    </span>
  );
  return (
    <section aria-labelledby="lacunas">
      <h2 id="lacunas" className="h-sec text-ink">{t("Falta material para a prática personalizada", "Personalized practice needs more material")}</h2>
      <p className="mb-5 mt-1 text-muted">
        {t(`Cada competência precisa de ${MIN_QUESTOES} questões e ${MIN_FORMATOS} formatos (texto, vídeo, podcast ou atividade).`,
           `Each learning outcome needs ${MIN_QUESTOES} questions and ${MIN_FORMATOS} formats (reading, video, podcast, or activity).`)}
      </p>
      <table className="tab-lista prof-uma">
        <thead>
          <tr>
            <th scope="col">{t("Competência", "Learning outcome")}</th>
            <th scope="col" className="dir">{col.questoes}</th>
            <th scope="col" className="dir">{col.formatos}</th>
          </tr>
        </thead>
        <tbody>
          {visiveis.map((c) => (
            <tr key={c.competency_id}>
              <th scope="row">
                {c.nome}
                <span className="block text-sm font-normal text-muted">{c.assunto}</span>
              </th>
              <td className="dir" data-col={col.questoes}>{quanto(c.questoes < MIN_QUESTOES, String(c.questoes))}</td>
              <td className="dir" data-col={col.formatos}>
                {quanto(c.formatos.length < MIN_FORMATOS, c.formatos.length ? t(`só ${enumera(c.formatos.map((f) => resourceTypeLabel(f, lang)), t)}`, `only ${enumera(c.formatos.map((f) => resourceTypeLabel(f, lang)), t)}`) : t("nenhum", "none"))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {mais}
    </section>
  );
};

export const ManagerDashboard = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [data, setData] = useState<TutorOverview | null>(null);
  const [competencias, setCompetencias] = useState<MasteryColumn[]>([]);
  const [error, setError] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [aba, setAba] = useState<Aba>("aprendizagem");

  useEffect(() => {
    let ativo = true;
    setError(false);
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
  }, [lang, tentativa]);

  const respondidas = useMemo(() => competencias.filter((c) => c.n > 0), [competencias]);

  if (error) {
    return <ErroDeCarga tentar={() => setTentativa((n) => n + 1)}>{t("Não foi possível carregar a visão do programa.", "Couldn't load the program overview.")}</ErroDeCarga>;
  }
  if (!data) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
      </div>
    );
  }

  const acerto = acertoDe(data.quiz.acertos, data.quiz.erros);
  const { alunos_ativos: ativos, em_risco: emRisco } = data.turma;
  const videos = data.video?.videos ?? [];

  return (
    <div className="space-y-8">
      <header className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <h1 className="h-display text-ink">{t("Visão do programa", "Program overview")}</h1>
          <a href="#/tutor" className="btn btn-gh">{t("Ver as turmas", "View classes")}</a>
        </div>
        <Numeros
          guia="programa-numeros"
          itens={[
            { valor: ativos, rotulo: ativos === 1 ? t("aluno ativo", "active student") : t("alunos ativos", "active students") },
            emRisco > 0 && { valor: emRisco, rotulo: emRisco === 1 ? t("precisa de atenção", "needs attention") : t("precisam de atenção", "need attention") },
            { valor: `${data.consumo.percentual_medio}%`, rotulo: t("lido dos módulos abertos", "read of opened modules") },
            acerto != null && { valor: `${acerto}%`, rotulo: t("de acerto no quiz", "quiz accuracy") },
            respondidas.length > 0 && { valor: t(`${respondidas.filter(naMeta).length} de ${respondidas.length}`, `${respondidas.filter(naMeta).length} of ${respondidas.length}`), rotulo: t("competências na meta", "outcomes at goal") }
          ]}
        />
      </header>

      <Abas
        rotulo={t("Seções da visão do programa", "Program overview sections")}
        aba={aba}
        muda={setAba}
        abas={[
          { id: "aprendizagem", nome: t("Aprendizagem", "Learning") },
          { id: "conteudo", nome: t("Conteúdo", "Content") },
          { id: "engajamento", nome: t("Engajamento", "Engagement") }
        ]}
      >
        {aba === "aprendizagem" && (
          <>
            <PorMateria materias={data.por_assunto} competencias={competencias} />
            <OutcomesOverview competencias={competencias} />
          </>
        )}

        {aba === "conteudo" && (
          <>
            {data.secoes_dificeis && data.secoes_dificeis.length > 0 && <SecoesDificeis secoes={data.secoes_dificeis} />}
            <QuestionHealth />
            {data.lacunas_conteudo && data.lacunas_conteudo.length > 0 && <Lacunas lacunas={data.lacunas_conteudo} />}
            {videos.length > 0 && <Videos videos={videos} />}
          </>
        )}

        {aba === "engajamento" && (
          <>
            <EngagementPanel />
            <AgentKpi />
            <details className="group border-y border-line">
              <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 font-semibold text-ink hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                {t("O que a plataforma registra", "What the platform records")}
                <ChevronDown size={20} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ul className="divide-y divide-line pb-2">
                {CATALOGO.map((c) => (
                  <li key={c.key} className="flex items-baseline justify-between gap-6 py-2.5">
                    <span className="min-w-0 text-ink">{t(c.pt, c.en)}</span>
                    <span className="shrink-0 text-muted">{plural(data.rastreamento[c.key] ?? 0, lang, ["registro", "registros"], ["record", "records"])}</span>
                  </li>
                ))}
              </ul>
              {/* O que ainda NÃO é registrado (transparência com a coordenação). */}
              <p className="border-t border-line py-3 text-sm text-muted">{t("Ainda não registra a entrega e a correção de atividades práticas.", "Hands-on activity submission and grading aren't recorded yet.")}</p>
            </details>
          </>
        )}
      </Abas>
    </div>
  );
};

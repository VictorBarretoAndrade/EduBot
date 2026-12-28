/*
"Prática personalizada": o aluno escolhe uma competência que está abaixo da meta e o agente
monta uma prática com leituras, vídeos e questões sobre ela.
  - montar: POST /edubot/personalized-ova (sem competência, o agente escolhe a mais fraca);
  - rever as que já montou: GET /personalized-ova;
  - abrir: GET /personalized-ova/<id>, com os mesmos players e o mesmo quiz dos módulos.
O consumo vai para resource_progress e attempts, e volta para o perfil e para o agente.
*/
import { ChevronRight, ExternalLink, Pause, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  ExternalResource,
  OvaResource,
  PersonalizedOVAContent,
  PersonalizedOVASummary,
  StudentProfile,
  createPersonalizedOVA,
  getExternalResources,
  getPersonalizedOVA,
  listPersonalizedOVAs,
  saveResourceProgress,
  ExternalCourse,
  getExternalCourses,
} from "../services/api";
import { ExternalCourseCard } from "./ExternalCourseCard";
import { REFORCO_COMP_KEY } from "../services/reinforcementTarget";
import { AudioPlayer } from "./players/AudioPlayer";
import { VideoPlayer } from "./players/VideoPlayer";
import { useToast } from "./ui/Toast";
import { useLanguage, useT } from "../i18n";
import { useSpeech } from "../hooks/useSpeech";
import { CompanionAvatar } from "./brand/CompanionAvatar";
import { RelevoLoader } from "./brand/RelevoLoader";
import { abriuLeitura } from "../services/leituraExterna";
import { safeGet, safeRemove } from "../services/storage";
import { formatDate } from "../services/format";
import { OvaQuiz } from "./ova/OvaQuiz";
import { Marca } from "./ui/Relevo";
import { type ItemDominio, ListaDominio, estadoDe, kindOf, masteryOf } from "./ui/Dominio";
import { Voltar } from "./ui/Voltar";

interface ReforcoProps {
  profile: StudentProfile;
  /** Prática aberta (#/pratica/12); sem ela, a tela mostra a lista. */
  praticaId?: number;
  onNavigate: (hash: string) => void;
  onTracked: () => void;
}

/** O agente grava "Reforço: Limites" / "Practice: Limits"; na tela, só o assunto. */
const semPrefixo = (titulo: string) => titulo.replace(/^(Reforço|Prática|Practice)\s*:\s*/i, "");
const QUANTAS = 5;

export const Reforco = ({ profile, praticaId, onNavigate, onTracked }: ReforcoProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const { speak, stop, speaking, supported, visemeRef } = useSpeech();
  const persona = profile.estudante.persona;
  const [ovas, setOvas] = useState<PersonalizedOVASummary[]>([]);
  const [active, setActive] = useState<PersonalizedOVAContent | null>(null);
  // Qual linha está sendo montada: id da competência, ou 0 quando o agente escolhe.
  const [montando, setMontando] = useState<number | null>(null);
  // Chegou por um convite do tutor ("Praticar"): essa competência vem primeiro.
  const [pedida] = useState(() => Number(safeGet("session", REFORCO_COMP_KEY)) || null);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Plano 6: cursos externos com certificado (Cisco) — lista e estado do envio.
  const [externalCourses, setExternalCourses] = useState<ExternalCourse[]>([]);
  const toast = useToast();

  useEffect(() => {
    getExternalCourses().then(setExternalCourses).catch(() => setExternalCourses([]));
  }, [lang]);

  const refreshList = () =>
    listPersonalizedOVAs().then(setOvas).catch(() => setError(t("Não deu para carregar suas práticas.", "Couldn't load your practice sets.")));

  useEffect(() => {
    refreshList();
  }, []);

  // O que está abaixo da meta, do mais fraco ao mais forte.
  const treinar = useMemo(
    () =>
      profile.competencias
        .filter((c) => { const k = kindOf(c); return k === "low" || k === "mid" || c.competency_id === pedida; })
        .sort((a, b) => Number(b.competency_id === pedida) - Number(a.competency_id === pedida) || masteryOf(a) - masteryOf(b))
        .slice(0, QUANTAS),
    [profile.competencias, pedida]
  );

  const montar = async (competencia: number | null) => {
    setMontando(competencia ?? 0);
    setError(null);
    try {
      safeRemove("session", REFORCO_COMP_KEY);
      const created = await createPersonalizedOVA(competencia ?? undefined);
      onTracked();
      if (!naTela.current) return;
      await refreshList();
      if (naTela.current) onNavigate(`#/pratica/${created.personalized_ova_id}`);
    } catch (err) {
      const msg = (err as { message?: string }).message ?? "";
      const body = err instanceof ApiError ? err.body ?? "" : "";
      setError(
        body.includes("consent_required")
          ? t(
              "Para montar a prática, ative “IA sobre os seus dados” em Privacidade e dados.",
              "To build a practice set, turn on “AI-powered personalization” in Privacy & data."
            )
          : body.includes("budget_exceeded")
            ? t("O tutor chegou ao limite de hoje. Tente de novo amanhã.", "Your tutor reached today's limit. Try again tomorrow.")
            : msg.includes("conteúdo de reforço")
              ? t("Ainda não há material para praticar isto. Escolha outra competência.", "There's no practice material for this yet. Pick another learning outcome.")
              : t("Não deu para montar a prática agora. Tente de novo.", "Couldn't build your practice set right now. Try again.")
      );
    } finally {
      setMontando(null);
    }
  };

  // A prática aberta vem do endereço: voltar do navegador e o menu levam à lista. Trocar o
  // idioma atualiza os textos e mantém as questões, para não apagar o que já foi respondido.
  const abertaRef = useRef<number | null>(null);
  useEffect(() => {
    const mesma = praticaId !== undefined && abertaRef.current === praticaId;
    setError(null);
    if (!mesma) {
      stop(); // a leitura em voz alta não continua ao trocar de prática
      setActive(null);
      abertaRef.current = null;
    }
    if (praticaId === undefined) return;
    let vivo = true;
    if (!mesma) setLoadingId(praticaId);
    getPersonalizedOVA(praticaId)
      .then((p) => {
        if (!vivo) return;
        abertaRef.current = praticaId;
        setActive((antes) => (mesma && antes ? { ...p, questoes: antes.questoes } : p));
      })
      .catch(() => vivo && !mesma && setError(t("Não deu para abrir a prática. Tente de novo.", "Couldn't open this practice set. Try again.")))
      .finally(() => vivo && setLoadingId(null));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [praticaId, lang]);

  // Quem saiu da tela enquanto a prática era montada não é puxado de volta.
  const naTela = useRef(true);
  useEffect(() => {
    naTela.current = true;
    return () => {
      naTela.current = false;
    };
  }, []);

  // A matéria da prática aberta: dá a cor da parede e a montanha do fim do quiz.
  const materiaDaPratica = active?.competencia
    ? profile.competencias.find((c) => c.competency_id === active.competencia?.competency_id)
    : undefined;

  // Guarda o ponto novo na prática aberta: refazer a lista não pode devolver o player ao antigo.
  const midiaSalva = (id: number) => (novo: Partial<OvaResource>, concluiu: boolean) => {
    atualiza(id, novo);
    if (concluiu) onTracked();
  };

  const atualiza = (id: number, novo: Partial<OvaResource>) =>
    setActive((p) => p && { ...p, recursos: p.recursos.map((r) => (r.resource_id === id ? { ...r, ...novo } : r)) });

  /** Conclusão dita pelo aluno (atividade feita, leitura de fora). */
  const conclui = (resource: OvaResource): Promise<boolean> =>
    saveResourceProgress({ resource_id: resource.resource_id, perc_consumed: 100, completed: true }).then(
      () => {
        atualiza(resource.resource_id, { completed: true });
        return true;
      },
      () => {
        toast.error(t("Não deu para salvar seu progresso. Verifique a conexão.", "Couldn't save your progress. Check your connection."));
        return false;
      }
    );
  // Leituras abertas nesta visita: só então faz sentido perguntar se já leu.
  const [abertas, setAbertas] = useState<ReadonlySet<number>>(new Set());

  // ----- Uma prática aberta --------------------------------------------------
  if (active) {
    const temMaterial = active.recursos.length > 0;
    return (
      <section>
        <Voltar href="#/pratica">{t("Prática personalizada", "Personalized practice")}</Voltar>
        <h1 className="h-display text-ink">{semPrefixo(active.titulo)}</h1>

        {active.mensagem_aluno && (
          <div className="mt-6 flex max-w-[820px] items-start gap-4">
            <CompanionAvatar personaId={persona} size={64} speaking={speaking} visemeRef={visemeRef} estado="encorajando" />
            <div className="min-w-0">
              <p className="msg-a text-ink">{active.mensagem_aluno}</p>
              {supported && (
                <button
                  type="button"
                  onClick={() => (speaking ? stop() : speak(active.mensagem_aluno as string, lang, persona))}
                  className="btn-quieto ml-1.5 mt-1"
                >
                  {speaking ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                  {speaking ? t("Parar", "Stop") : t("Ouvir", "Listen")}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-10 space-y-10">
          {temMaterial && (
            <section aria-labelledby="pratica-material">
              <h2 id="pratica-material" className="h-sec mb-4 text-ink">{t("Material", "Material")}</h2>
              <div className="space-y-4">
                {active.recursos.map((resource) => {
                  if (resource.resource_type === "video") {
                    return (
                      <VideoPlayer key={resource.resource_id} recurso={resource} titulo={semPrefixo(resource.resource_title)} aoSalvar={midiaSalva(resource.resource_id)} />
                    );
                  }
                  if (resource.resource_type === "podcast") {
                    return (
                      <AudioPlayer key={resource.resource_id} recurso={resource} titulo={semPrefixo(resource.resource_title)} aoSalvar={midiaSalva(resource.resource_id)} />
                    );
                  }
                  if (resource.resource_type === "texto") {
                    return (
                      <div key={resource.resource_id} className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                        <Marca estado={resource.completed ? "feita" : "falta"} />
                        <span className="min-w-0 flex-1 basis-[200px] font-medium text-ink">{semPrefixo(resource.resource_title)}</span>
                        <a
                          href={resource.resource_url ?? "#"}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            setAbertas((a) => new Set(a).add(resource.resource_id));
                            abriuLeitura(resource.resource_id, (lida) => lida && atualiza(resource.resource_id, { completed: true }));
                          }}
                          className="btn btn-gh btn-sm"
                        >
                          {resource.completed ? t("Reler", "Read again") : t("Abrir a leitura", "Open the reading")}
                          <ExternalLink size={16} aria-hidden="true" />
                          <span className="sr-only">{t("(abre em outra aba)", "(opens in a new tab)")}</span>
                        </a>
                        {!resource.completed && abertas.has(resource.resource_id) && (
                          <button type="button" onClick={() => void conclui(resource)} className="btn btn-gh btn-sm">
                            {t("Já li", "I've read it")}
                          </button>
                        )}
                      </div>
                    );
                  }
                  if (resource.resource_type === "curso_externo") {
                    const course = externalCourses.find((c) => c.resource_id === resource.resource_id) ?? {
                      resource_id: resource.resource_id, ova_id: 0, titulo: resource.resource_title,
                      url: resource.resource_url, competency_id: null,
                      certificado: { status: resource.completed ? "aprovado" : null, feedback: null, enviado_em: null }
                    };
                    return <ExternalCourseCard key={resource.resource_id} course={course} onApproved={onTracked} />;
                  }
                  if (resource.resource_type === "atividade") {
                    return (
                      <ActivityCard
                        key={resource.resource_id}
                        resource={resource}
                        onComplete={() => conclui(resource)}
                      />
                    );
                  }
                  return null;
                })}
              </div>
            </section>
          )}

          {active.questoes.length > 0 && (
            <section aria-labelledby="pratica-questoes">
              <h2 id="pratica-questoes" className="h-sec mb-4 text-ink">{t("Questões", "Questions")}</h2>
              <OvaQuiz
                ovaId={0}
                questoes={active.questoes}
                studentId={profile.estudante.student_id}
                materiaId={materiaDaPratica?.subject_id ?? undefined}
                competencias={materiaDaPratica ? profile.competencias.filter((c) => c.subject_id === materiaDaPratica.subject_id) : undefined}
                onTracked={onTracked}
              />
            </section>
          )}

          {active.competencia && <ExternalSources competencyId={active.competencia.competency_id} />}
        </div>
      </section>
    );
  }

  if (praticaId !== undefined && loadingId === praticaId) {
    return <div className="flex min-h-[40vh] items-center justify-center"><RelevoLoader size={44} label={t("Abrindo a prática…", "Opening the practice set…")} /></div>;
  }

  // Duas práticas do mesmo assunto no mesmo dia: a hora diz qual é qual.
  const repetida = (p: (typeof ovas)[number]) =>
    ovas.filter((o) => o.titulo === p.titulo && o.created_at.slice(0, 10) === p.created_at.slice(0, 10)).length > 1;

  // ----- Escolher o que praticar ----------------------------------------------
  const itens: ItemDominio[] = treinar.map((c, i) => ({
    id: c.competency_id,
    nome: c.nome,
    apoio: c.competency_id === pedida ? t("Sugestão do tutor", "Suggested by your tutor") : c.subject_nome,
    valor: masteryOf(c),
    estado: estadoDe(kindOf(c)),
    acao: (
      <button
        type="button"
        onClick={() => void montar(c.competency_id)}
        disabled={montando !== null}
        className={`btn btn-sm ${i === 0 ? "btn-acc" : "btn-gh"}`}
        aria-label={t(`Praticar ${c.nome}`, `Practice ${c.nome}`)}
      >
        {montando === c.competency_id ? t("Montando…", "Building…") : t("Praticar", "Practice")}
      </button>
    )
  }));

  return (
    <section className="space-y-10">
      <header>
        <h1 className="h-display text-ink">{t("Prática personalizada", "Personalized practice")}</h1>
        <p className="mt-2 max-w-[62ch] text-ink">
          {t("Escolha o que quer treinar. O tutor junta leituras, vídeos e questões sobre isso.", "Pick what you want to work on. Your tutor puts together readings, videos, and questions on it.")}
        </p>
      </header>

      <section aria-labelledby="pratica-treinar">
        <h2 id="pratica-treinar" className="h-sec mb-3 text-ink">{t("O que mais precisa de treino", "What needs the most practice")}</h2>
        {itens.length > 0 ? (
          <ListaDominio itens={itens} rotulo={t("Competências abaixo da meta", "Learning outcomes below the goal")} />
        ) : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-line py-5">
            <p className="min-w-0 flex-1 basis-[280px] text-ink">
              {profile.competencias.some((c) => kindOf(c) !== null)
                ? t("Você está na meta em tudo o que já respondeu. Se quiser, o tutor escolhe algo para manter o ritmo.", "You're at the goal in everything you've answered so far. Your tutor can still pick something to keep you sharp.")
                : t("Você ainda não respondeu nenhum quiz. Depois do primeiro, esta lista mostra o que treinar.", "You haven't taken a quiz yet. After the first one, this list shows what to practice.")}
            </p>
            <button type="button" onClick={() => void montar(null)} disabled={montando !== null} className="btn btn-acc">
              {montando !== null ? t("Montando…", "Building…") : t("Montar uma prática", "Build a practice set")}
            </button>
          </div>
        )}
        <p role="status" className={montando !== null ? "mt-3 text-muted" : "sr-only"}>
          {montando !== null ? t("O tutor está escolhendo o material. Isso leva alguns segundos.", "Your tutor is picking the material. This takes a few seconds.") : ""}
        </p>
        {error && <p role="alert" className="mt-3 text-ink">{error}</p>}
      </section>

      {ovas.length > 0 && (
        <section aria-labelledby="pratica-minhas">
          <h2 id="pratica-minhas" className="h-sec mb-3 text-ink">{t("Práticas que você já montou", "Practice sets you've built")}</h2>
          <ul className="divide-y divide-line border-y border-line">
            {ovas.map((pova) => (
              <li key={pova.personalized_ova_id}>
                <button type="button" onClick={() => onNavigate(`#/pratica/${pova.personalized_ova_id}`)} className="linha-abre">
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">{semPrefixo(pova.titulo)}</span>
                    <span className="block text-sm text-muted">
                      {t("Montada em", "Built on")} {formatDate(pova.created_at.slice(0, 10), lang)}{repetida(pova) && `, ${pova.created_at.slice(11, 16)}`}
                    </span>
                  </span>
                  <ChevronRight size={20} className="text-muted" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {externalCourses.length > 0 && (
        <section aria-labelledby="pratica-cursos">
          <h2 id="pratica-cursos" className="h-sec text-ink">{t("Cursos com certificado", "Courses with a certificate")}</h2>
          <p className="mb-4 mt-1 max-w-[62ch] text-ink">
            {t("Cursos de fora que contam no seu progresso quando você envia o certificado.", "Outside courses that count toward your progress once you upload the certificate.")}
          </p>
          <div className="space-y-4">
            {externalCourses.map((course) => (
              <ExternalCourseCard key={course.resource_id} course={course} onApproved={onTracked} />
            ))}
          </div>
        </section>
      )}
    </section>
  );
};

// Materiais externos (artigos científicos) por competência — Crossref (Cena 4)
const ExternalSources = ({ competencyId }: { competencyId: number }) => {
  const t = useT();
  const [items, setItems] = useState<ExternalResource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getExternalResources(competencyId)
      .then((data) => active && setItems(data.resultados))
      .catch(() => active && setItems([]))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [competencyId]);

  if (loading) return <RelevoLoader size={28} label={t("Buscando artigos…", "Looking for articles…")} />;
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="pratica-artigos">
      <h2 id="pratica-artigos" className="h-sec text-ink">{t("Para ir mais fundo", "Go deeper")}</h2>
      <p className="mb-3 mt-1 text-ink">{t("Artigos científicos sobre o tema, em inglês.", "Scientific articles on the topic.")}</p>
      <ul className="divide-y divide-line border-y border-line">
        {items.map((item, index) => (
          <li key={index}>
            <a href={item.url ?? "#"} target="_blank" rel="noopener noreferrer" className="linha-abre">
              <span className="min-w-0">
                <span className="block font-medium text-ink">{item.titulo}</span>
                <span className="block text-sm text-muted">{[item.fonte, item.ano].filter(Boolean).join(", ")}</span>
              </span>
              <ExternalLink size={18} className="text-muted" aria-hidden="true" />
              <span className="sr-only">{t("(abre em outra aba)", "(opens in a new tab)")}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

// Atividade da prática, com o mesmo desenho das atividades do módulo.
const ActivityCard = ({ resource, onComplete }: { resource: OvaResource; onComplete: () => Promise<boolean> }) => {
  const t = useT();
  const [done, setDone] = useState(resource.completed);
  const [saving, setSaving] = useState(false);
  return (
    <div className="card flex min-h-[64px] flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
      <Marca estado={done ? "feita" : "falta"} />
      <span className="min-w-0 flex-1 basis-[200px] font-medium text-ink">{resource.resource_title}</span>
      {done ? (
        <span className="text-muted">{t("Feita", "Done")}</span>
      ) : (
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            // Só marca como feita se o servidor gravou; se falhar, o aluno pode tentar de novo.
            setSaving(true);
            const ok = await onComplete();
            setSaving(false);
            if (ok) setDone(true);
          }}
          className="btn btn-gh btn-sm"
        >
          {saving ? t("Salvando…", "Saving…") : t("Marcar como feita", "Mark as done")}
        </button>
      )}
    </div>
  );
};

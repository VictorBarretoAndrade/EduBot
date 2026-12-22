/*
"Minhas matérias": a home do aluno. Cada matéria é uma montanha dentro do próprio
quadrado; o boneco "Você" está onde o aluno parou e o botão grande leva direto ao
próximo passo. Acima dos quadros, a Rota ("Quanto tempo você tem agora?") monta uma
sequência curta. "Para fazer" segue sendo o único lugar onde o aluno age sobre o que
o tutor sugeriu (C.2). As regras do desenho estão em trilha/modelo.ts.
*/
import { useInterventions } from "../hooks/useInterventions";
import { ArrowRight, CalendarClock, Square, Volume2, X } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import {
  GamificationMe,
  ReviewItem,
  StudentProfile,
  UnreadIntervention,
  getEdubotRecommendation,
  getGamificationMe,
  getReviews
} from "../services/api";
import { useLanguage, useT } from "../i18n";
import { useSpeech } from "../hooks/useSpeech";
import { CompanionAvatar } from "./brand/CompanionAvatar";
import { Explorador } from "./brand/Explorador";
import { Lab } from "./ui/Relevo";
import { REFORCO_COMP_KEY, competencyFromDescription, stripCompetencyMarker } from "../services/reinforcementTarget";
import { WeeklyGoalsCard } from "./Gamification";
import { safeSet } from "../services/storage";
import { noticeTypeLabel } from "../services/labels";
import { plural } from "../services/format";
import { classLabel } from "./SubjectBlock";
import { MontanhaQuadro } from "./trilha/Montanha";
import { RotaDoDia } from "./trilha/Rota";
import { trilhaAtual } from "./trilha/modelo";
import { useRota } from "./trilha/rotaDados";
import { acaoDa, oQueFalta, situacao } from "./trilha/textos";
import { abreCrescendo, useTrilhas } from "./trilha/useTrilhas";

// Sequência, nível e XP da semana (some quando a gamificação está desligada).
const StreakChip = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [me, setMe] = useState<GamificationMe | null>(null);
  useEffect(() => {
    getGamificationMe().then(setMe).catch(() => setMe(null));
  }, []);
  if (!me || !me.enabled) return null;
  // Relevo (voz): o histórico de estudo é o "rastro". Dados em mono, um por célula.
  const cell = (label: string, value: ReactNode) => (
    <div className="px-4 py-2.5">
      <div className="k k-muted text-[10.5px]">{label}</div>
      <div className="num mt-0.5 text-[17px] font-semibold text-ink">{value}</div>
    </div>
  );
  return (
    <div className="card flex divide-x divide-line">
      {cell(t("Rastro", "Trail"), plural(me.streak.current_days, lang, ["dia", "dias"], ["day", "days"]))}
      {cell(t("Nível", "Level"), me.level)}
      {cell(t("XP · semana", "XP · week"), me.xp_week)}
    </div>
  );
};

// C.2 — "Próximos passos": sugestões do Engage-Agent que o aluno ainda não tratou.
const NextSteps = ({ persona, onOpenPractice }: { persona: string; onOpenPractice: () => void }) => {
  const t = useT();
  const { lang } = useLanguage();
  const { speak, stop, speaking, supported } = useSpeech();
  // U19: mesma fonte do sino (store compartilhado): dispensar aqui apaga o badge.
  const { items: shared, loaded, dismiss, reload: load } = useInterventions();
  const items: UnreadIntervention[] | null = loaded ? shared : null;
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!speaking) setSpeakingId(null);
  }, [speaking]);

  const listen = (item: UnreadIntervention) => {
    if (speakingId === item.intervention_id) {
      stop();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(item.intervention_id);
    void speak(stripCompetencyMarker(item.descricao) || noticeTypeLabel(item.tipo, lang), lang, persona);
  };

  // Ação secundária do estado vazio: pede uma sugestão sob demanda (o antigo
  // botão do "Professor Mediador"). A sugestão vira um item desta lista.
  const askNow = () => {
    setAsking(true);
    getEdubotRecommendation()
      .then(load)
      .catch(() => undefined)
      .finally(() => setAsking(false));
  };

  return (
    <section aria-labelledby="next-steps-title" className="card p-5">
      <Lab as="h2" id="next-steps-title">
        <span>{t("Próximos passos", "Next steps")}</span>
        <span>{t("tutor Learnia", "Learnia tutor")}</span>
      </Lab>

      {items === null ? null : items.length === 0 ? (
        <div className="flex items-start gap-3">
          <Explorador estado="meta" size={56} still decorative />
          <div className="text-sm text-muted">
            <p>{t("Você está em dia. Quando houver algo novo, aparece aqui.", "You're all caught up. New suggestions will show up here.")}</p>
            <button
              onClick={askNow}
              disabled={asking}
              className="mt-2 font-semibold text-trail-text underline decoration-1 underline-offset-[3px] hover:decoration-2 disabled:text-muted disabled:no-underline"
            >
              {asking ? t("Pensando…", "Thinking…") : t("Pedir uma sugestão agora", "Get a suggestion now")}
            </button>
          </div>
        </div>
      ) : (
        <ul className="-mx-5 divide-y divide-line border-t border-line">
          {items.map((item) => (
            <li key={item.intervention_id} className="px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="shrink-0">
                    <CompanionAvatar personaId={persona} size={36} estado="encorajando" speaking={speakingId === item.intervention_id} />
                  </div>
                  <div className="min-w-0">
                    <span className="k">{noticeTypeLabel(item.tipo, lang)}</span>
                    {item.descricao && <p className="mt-1 text-sm leading-relaxed text-ink">{stripCompetencyMarker(item.descricao)}</p>}
                  </div>
                </div>
                <button
                  onClick={() => dismiss(item.intervention_id)}
                  className="shrink-0 rounded p-1.5 text-muted transition-colors duration-rapido hover:bg-surface-2 hover:text-ink"
                  aria-label={t("Dispensar", "Dismiss")}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 pl-[48px]">
                <button
                  onClick={() => {
                    const alvo = competencyFromDescription(item.descricao);
                    if (alvo != null) safeSet("session", REFORCO_COMP_KEY, String(alvo));
                    dismiss(item.intervention_id);
                    onOpenPractice();
                  }}
                  className="btn btn-acc btn-sm"
                >
                  {t("Praticar agora", "Practice now")}
                  <ArrowRight size={16} className="arw" aria-hidden="true" />
                </button>
                {supported && (
                  <button
                    onClick={() => listen(item)}
                    className="btn btn-gh btn-sm"
                  >
                    {speakingId === item.intervention_id ? <Square size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
                    {speakingId === item.intervention_id ? t("Parar", "Stop") : t("Ouvir", "Listen")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

// Revisões vencidas (revisão espaçada) — só as que pedem ação agora.
const DueReviews = () => {
  const t = useT();
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  useEffect(() => {
    getReviews().then((r) => setReviews(r.reviews.filter((x) => x.vencida))).catch(() => setReviews([]));
  }, []);
  if (reviews.length === 0) return null;
  return (
    <section aria-labelledby="due-reviews-title" className="card p-5">
      {/* Relevo (voz): revisão agendada = "marco"; o Explorador no estado "revisar". */}
      <Lab as="h2" id="due-reviews-title">
        <span>{t("Marcos de revisão", "Review checkpoints")}</span>
        <span>{t(`${reviews.length} para hoje`, `${reviews.length} due today`)}</span>
      </Lab>
      <ul className="-mx-5 divide-y divide-line border-t border-line">
        {reviews.map((r) => (
          <li key={r.review_id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 text-ink">
              <CalendarClock size={16} className="shrink-0 text-muted" aria-hidden="true" />
              {r.competencia}
            </span>
            {r.ova_id != null && (
              <a href={`#/modulo/${r.ova_id}/quiz`} className="btn btn-gh btn-sm shrink-0">
                {t("Revisar", "Review")}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

interface CoursesHomeProps {
  profile: StudentProfile;
  onOpenSubject: (subjectId: number) => void;
  onOpenPractice: () => void;
  // Professor/coordenação: pré-visualização do material, sem os elementos do aluno.
  preview?: boolean;
}

export const CoursesHome = ({ profile, onOpenSubject, onOpenPractice, preview = false }: CoursesHomeProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const { trilhas, revisoes } = useTrilhas(profile, !preview);
  const alunoId = profile.estudante.student_id;
  // Com a rota aberta, o destaque passa para "Começar a rota": um botão laranja por vez.
  const rotaAberta = useRota(alunoId).tempo !== null;
  const turma = profile.estudante.turma;
  const firstName = profile.estudante.nome.split(" ")[0];
  const isFresh = !preview && trilhas.every((x) => !x.comecou);
  const atual = preview ? undefined : trilhaAtual(trilhas);
  // Terminou esta montanha e não há revisão nela: o convite é a próxima com algo a fazer.
  const convite = atual && (atual.proxima || atual.revisoes ? atual : trilhas.find((x) => x.proxima) ?? trilhas.find((x) => x.revisoes) ?? atual);

  const titulo = () => {
    if (preview || !atual || !convite) return t("Matérias", "Courses");
    if (isFresh) return t(`Boas-vindas, ${firstName}. Sua primeira subida é ${convite.nome}`, `Welcome, ${firstName}. Your first climb is ${convite.nome}`);
    if (atual.proxima) return t(`${firstName}, você está subindo ${atual.nome}`, `${firstName}, you're climbing ${atual.nome}`);
    return t(`${firstName}, você chegou ao topo de ${atual.nome}`, `${firstName}, you reached the top of ${atual.nome}`);
  };
  const texto = () => {
    if (!atual || !convite) return "";
    if (isFresh) return t("Cada matéria é uma montanha, e cada módulo termina numa bandeira. Ler e fazer o quiz leva você para cima.", "Each course is a mountain, and each module ends at a flag. Reading and taking the quiz moves you up.");
    if (convite.proxima) return convite === atual ? oQueFalta(atual, t) : t(`A próxima subida é ${convite.nome}. ${oQueFalta(convite, t)}`, `Your next climb is ${convite.nome}. ${oQueFalta(convite, t)}`);
    if (convite.revisoes) {
      const n = plural(convite.revisoes, lang, ["revisão", "revisões"], ["review", "reviews"]);
      return t(`${n} para hoje em ${convite.nome}, para a bandeira ficar de pé.`, `${n} due today in ${convite.nome}, to keep the flag standing.`);
    }
    return t("Todas as montanhas concluídas e nada para revisar hoje.", "Every mountain is done and there's nothing to review today.");
  };
  const acao = () => {
    if (!convite) return null;
    if (convite.proxima) {
      const modulo = convite.modulos[convite.proxima.mod];
      const etapa = modulo.etapas[convite.proxima.etapa];
      // Quiz travado pela leitura mínima: o caminho é a leitura.
      const alvo = etapa.travado ? modulo.etapas[0] : etapa;
      return { href: alvo.href, texto: isFresh ? t("Começar o primeiro módulo", "Start the first module") : acaoDa(alvo, t) };
    }
    const caido = convite.modulos.find((m) => m.revisoes.length);
    return caido ? { href: `#/modulo/${caido.ova.ova_id}/quiz`, texto: t("Revisar agora", "Review now") } : null;
  };
  const botao = acao();
  const abre = (href: string) => {
    window.location.hash = href;
  };

  return (
    <section className="space-y-9">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="max-w-[720px]">
          <h1 className="h-display text-balance text-ink">{titulo()}</h1>
          {preview ? (
            <p className="mt-3 text-muted">{t("Pré-visualize o material como o aluno vê.", "Preview the material the way students see it.")}</p>
          ) : (
            <p className="mt-3 max-w-[56ch] text-[17px] text-ink">{texto()}</p>
          )}
          {botao && (
            <a href={botao.href} className={`btn btn-lg mt-5 ${rotaAberta && !isFresh ? "btn-gh" : "btn-acc"}`}>
              {botao.texto}
              <ArrowRight size={18} className="arw" aria-hidden="true" />
            </a>
          )}
        </div>
        {!preview && !isFresh && <StreakChip />}
      </div>

      {!preview && !isFresh && revisoes !== "carregando" && (
        <RotaDoDia trilhas={trilhas} alunoId={alunoId} onAbrir={abre} revisoesOk={revisoes === "ok"} />
      )}

      <div>
        {!preview && (
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="h-sec text-ink">{t("Minhas matérias", "My courses")}</h2>
            {turma && <span className="text-sm text-muted">{classLabel(turma.nome, turma.periodo)}</span>}
          </div>
        )}
        <ul className="mon-grade">
          {trilhas.map((x, i) => (
            <li key={x.id}>
              <button
                type="button"
                className="mon-materia"
                onClick={(e) => abreCrescendo(e.currentTarget.querySelector<HTMLElement>("[data-quadro]"), () => onOpenSubject(x.id))}
              >
                <MontanhaQuadro trilha={x} lugar={i} alunoId={alunoId} aqui={x === atual} neutra={preview} />
                <span>
                  <strong>{x.nome}</strong>
                  <small>{preview ? plural(x.modulos.length, lang, ["módulo", "módulos"], ["module", "modules"]) : situacao(x, lang, t)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {!preview && (
        <section aria-labelledby="para-fazer">
          <h2 id="para-fazer" className="h-sec mb-4 text-ink">{t("Para fazer", "To do")}</h2>
          <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
            <NextSteps persona={profile.estudante.persona} onOpenPractice={onOpenPractice} />
            <DueReviews />
            <WeeklyGoalsCard />
          </div>
        </section>
      )}
    </section>
  );
};

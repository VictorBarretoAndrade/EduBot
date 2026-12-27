/*
G.5 (Plano 2): a parte de jogo da plataforma.

  Placar               números da tela inicial: sequência, nível e XP da semana.
  WeeklyGoals          metas da semana, ao lado de "Para fazer".
  GamificationSection  aba "Conquistas" de Meu progresso: os mesmos números, o caminho até
                       o próximo nível, as conquistas (com o que falta fazer para ganhar
                       cada uma) e o ranking da turma, opt-in e com apelido.

Tudo some quando a gamificação está desligada no backend (`enabled: false`).
*/
import {
  CalendarCheck,
  Clapperboard,
  Flag,
  Footprints,
  Lock,
  MessageCircleQuestion,
  Mountain,
  Route,
  Shield,
  Trophy
} from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import {
  AchievementState,
  ApiError,
  GamificationMe,
  Leaderboard,
  WeeklyGoal,
  acceptGoal,
  getGamificationMe,
  getGoals,
  getLeaderboard,
  participateRanking,
  setActiveTitle
} from "../services/api";
import { RelevoLoader } from "./brand/RelevoLoader";
import { Marca } from "./ui/Relevo";
import { Numero, Numeros } from "./ui/Numero";
import { useLanguage, useT } from "../i18n";
import { formatNumber, ordinal, plural } from "../services/format";

const useJogo = () => {
  const [me, setMe] = useState<GamificationMe | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reload = () => getGamificationMe().then(setMe).catch(() => undefined);
  useEffect(() => {
    reload().finally(() => setLoaded(true));
  }, []);
  return { me: me?.enabled ? me : null, loaded, reload };
};

const NumerosDoJogo = ({ me, children }: { me: GamificationMe; children?: ReactNode }) => {
  const t = useT();
  const { lang } = useLanguage();
  const dias = me.streak.current_days;
  return (
    <Numeros>
      <Numero
        valor={dias}
        rotulo={dias === 1 ? t("dia seguido", "day in a row") : t("dias seguidos", "days in a row")}
      />
      <Numero valor={me.level} rotulo={t("nível atual", "current level")} />
      <Numero valor={formatNumber(me.xp_week, lang)} rotulo={t("XP nesta semana", "XP this week")} />
      {children}
    </Numeros>
  );
};

export const Placar = () => {
  const { me, loaded } = useJogo();
  if (!loaded) return <div className="h-12" aria-hidden="true" />;
  return me && <NumerosDoJogo me={me} />;
};

// O título vem do backend com "(ões)"; aqui sai com o plural certo.
const nomeDaMeta = (g: WeeklyGoal, t: (pt: string, en: string) => string): string => {
  const um = g.target === 1;
  if (g.kind === "dias_de_estudo") return um ? t("Estudar em 1 dia", "Study on 1 day") : t(`Estudar em ${g.target} dias`, `Study on ${g.target} days`);
  if (g.kind === "concluir_modulos") return um ? t("Concluir 1 módulo", "Complete 1 module") : t(`Concluir ${g.target} módulos`, `Complete ${g.target} modules`);
  if (g.kind === "revisoes_em_dia") return um ? t("Fazer 1 revisão no prazo", "Do 1 review on time") : t(`Fazer ${g.target} revisões no prazo`, `Do ${g.target} reviews on time`);
  return g.titulo;
};

// E.3: metas semanais. Some se a gamificação estiver desligada ou se não houver metas.
export const WeeklyGoals = () => {
  const t = useT();
  const [goals, setGoals] = useState<WeeklyGoal[]>([]);
  const load = () =>
    getGoals()
      .then((r) => setGoals(r.enabled ? r.goals : []))
      .catch(() => setGoals([]));
  useEffect(() => { void load(); }, []);

  const accept = async (id: number) => {
    await acceptGoal(id).catch(() => undefined);
    void load();
  };

  if (goals.length === 0) return null;
  return (
    <section aria-labelledby="metas">
      <h2 id="metas" className="h-sec mb-3 text-ink">{t("Metas da semana", "Goals this week")}</h2>
      <ul className="divide-y divide-line border-y border-line">
        {goals.map((g) => {
          const done = g.status === "cumprida";
          return (
            <li key={g.goal_id} className="flex min-h-[52px] items-center gap-3 py-2">
              <Marca estado={done ? "feita" : g.progress > 0 ? "agora" : "falta"} />
              <span className="min-w-0 flex-1">
                <span className="block text-ink">{nomeDaMeta(g, t)}</span>
                <span className="block text-sm text-muted">
                  {done
                    ? t("Cumprida", "Done")
                    : g.status === "sugerida" && g.progress === 0
                      ? t("Sugestão", "Suggested")
                      : t(`${g.progress} de ${g.target}`, `${g.progress} of ${g.target}`)}
                </span>
              </span>
              {g.status === "sugerida" && (
                <button type="button" onClick={() => void accept(g.goal_id)} className="btn btn-gh btn-sm">
                  {t("Adicionar meta", "Add goal")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export const GamificationSection = () => {
  const t = useT();
  const { me, loaded, reload } = useJogo();
  if (!loaded) return <div className="flex justify-center py-6"><RelevoLoader size={36} /></div>;
  if (!me) return <p className="text-muted">{t("As conquistas não estão disponíveis agora.", "Achievements aren't available right now.")}</p>;
  return (
    <>
      <Jornada me={me} onTitleChange={reload} />
      <div className="grid items-start gap-10 xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-12">
        <Conquistas achievements={me.achievements} />
        <Ranking onJoined={reload} />
      </div>
    </>
  );
};

const Jornada = ({ me, onTitleChange }: { me: GamificationMe; onTitleChange: () => void }) => {
  const t = useT();
  const { lang } = useLanguage();
  const pct = me.level_span > 0 ? Math.round((100 * me.into_level) / me.level_span) : 100;
  const falta = Math.max(0, me.next_level_at - me.xp_total);
  return (
    <section className="space-y-6">
      <NumerosDoJogo me={me}>
        {/* Na primeira semana os dois números são o mesmo: um basta. */}
        {me.xp_total !== me.xp_week && <Numero valor={formatNumber(me.xp_total, lang)} rotulo={t("XP no total", "XP in total")} />}
      </NumerosDoJogo>
      <div className="flex flex-wrap items-end gap-x-12 gap-y-5">
        <div className="min-w-0 max-w-[440px] flex-1 basis-[260px]">
          <p className="text-ink">{t(`Faltam ${formatNumber(falta, lang)} XP para o nível ${me.level + 1}.`, `${formatNumber(falta, lang)} XP to level ${me.level + 1}.`)}</p>
          <div className="track mt-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("Progresso do nível", "Level progress")}>
            <span style={{ width: `${pct}%` }} />
          </div>
          {me.streak.shield_available && me.streak.current_days > 0 && (
            <p className="mt-3 flex items-start gap-2 text-sm text-muted">
              <Shield size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              {t("Se você faltar um dia nesta semana, a sequência continua.", "Miss one day this week and your streak still counts.")}
            </p>
          )}
        </div>
        {/* R.2: título exibido. Seleção por ID (o rótulo muda com o idioma da interface). */}
        {me.available_titles.length > 0 && (
          <label className="block text-sm text-muted">
            {t("Título ao lado do seu nome", "Title next to your name")}
            <select
              value={me.title_id ?? ""}
              onChange={async (e) => {
                await setActiveTitle(e.target.value || null).catch(() => undefined);
                onTitleChange();
              }}
              className="field mt-1 block w-auto pr-8"
            >
              <option value="">{t("Sem título", "No title")}</option>
              {me.available_titles.map((tt) => (
                <option key={tt.id} value={tt.id}>{tt.titulo}</option>
              ))}
            </select>
          </label>
        )}
      </div>
    </section>
  );
};

/* Ícone e critério de cada conquista. O critério espelha Back-End/edubot/services/
   gamification.py (ACHIEVEMENTS); id desconhecido aparece só com o nome. */
const CONQUISTA: Record<string, { Icone: typeof Trophy; pt: string; en: string }> = {
  primeiro_modulo: { Icone: Flag, pt: "Concluir um módulo", en: "Complete a module" },
  revisor_pontual: { Icone: CalendarCheck, pt: "Fazer 5 revisões no prazo", en: "Do 5 reviews on time" },
  sequencia_7: { Icone: Footprints, pt: "Estudar 7 dias seguidos", en: "Study 7 days in a row" },
  mestre_competencia: { Icone: Mountain, pt: "Dominar uma competência", en: "Master a learning outcome" },
  curioso: { Icone: MessageCircleQuestion, pt: "Fazer 5 perguntas ao tutor", en: "Ask your tutor 5 questions" },
  trilha_completa: { Icone: Route, pt: "Concluir todos os módulos do curso", en: "Complete every module in the program" },
  no_seu_formato: { Icone: Clapperboard, pt: "Concluir uma prática personalizada", en: "Complete a personalized practice" },
  desafiante: { Icone: Trophy, pt: "Tentar um desafio", en: "Try a challenge" }
};

const Conquistas = ({ achievements }: { achievements: AchievementState[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const ganhas = achievements.filter((a) => a.unlocked).length;
  const ordem = [...achievements].sort((a, b) => Number(b.unlocked) - Number(a.unlocked));
  return (
    <section aria-labelledby="conquistas">
      <h2 id="conquistas" className="h-sec text-ink">{t("Conquistas", "Achievements")}</h2>
      <p className="mb-4 text-muted">{t(`${ganhas} de ${achievements.length}`, `${ganhas} of ${achievements.length}`)}</p>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {ordem.map((a) => {
          const info = CONQUISTA[a.id];
          const Icone = a.unlocked ? info?.Icone ?? Trophy : Lock;
          return (
            <li key={a.id} className="flex items-center gap-4 border-t border-line py-3">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${a.unlocked ? "bg-ink text-on-ink" : "border border-dashed border-line-strong text-muted"}`}>
                <Icone size={20} strokeWidth={1.7} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <b className={`block font-semibold ${a.unlocked ? "text-ink" : "text-muted"}`}>
                  {a.nome}
                  <span className="sr-only">{a.unlocked ? t(", conquistada", ", earned") : t(", ainda não conquistada", ", not earned yet")}</span>
                </b>
                {info && <span className="block text-sm text-muted">{info[lang]}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

const Ranking = ({ onJoined }: { onJoined: () => void }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [nickname, setNickname] = useState("");
  const [saving, setSaving] = useState(false);
  const [joinError, setJoinError] = useState<"taken" | "generic" | null>(null);

  const load = () => getLeaderboard().then(setBoard).catch(() => setBoard(null));
  useEffect(() => { void load(); }, []);

  const curto = nickname.trim().length < 2;
  const join = async () => {
    if (curto) return;
    setSaving(true);
    setJoinError(null);
    try {
      await participateRanking(nickname.trim());
      await load();
      onJoined();
    } catch (err) {
      // 409 = apelido já usado na turma
      setJoinError(err instanceof ApiError && err.status === 409 ? "taken" : "generic");
    } finally {
      setSaving(false);
    }
  };

  if (!board || !board.enabled) return null;
  const eu = board.me;
  // Lugar NA LISTA: `me.rank` conta também quem não entrou no ranking e não batia com ela.
  const naLista = board.top.findIndex((e) => e.eu);
  const lugar = !eu?.xp_semana ? null : board.participando ? (naLista >= 0 ? naLista + 1 : eu.rank) : 1 + board.top.filter((e) => e.xp_semana > eu.xp_semana).length;
  return (
    <section aria-labelledby="ranking">
      <h2 id="ranking" className="h-sec text-ink">{t("Ranking da turma", "Class leaderboard")}</h2>
      <p className="mb-4 text-muted">
        {lugar
          ? board.participando
            ? t(`Nesta semana, você está em ${ordinal(lugar, lang)} lugar.`, `You're ${ordinal(lugar, lang)} this week.`)
            : t(`Se entrar agora, você fica em ${ordinal(lugar, lang)} lugar.`, `Join now and you'll be ${ordinal(lugar, lang)}.`)
          : t("Pelos XP desta semana.", "By XP earned this week.")}
      </p>

      {board.top.length === 0 ? (
        <p className="border-y border-line py-4 text-ink">{t("Ninguém pontuou nesta semana ainda.", "No one has earned XP this week yet.")}</p>
      ) : (
        <ol className="divide-y divide-line border-y border-line">
          {board.top.map((e, i) => (
            <li key={i} className={`flex min-h-[44px] items-center gap-3 px-2 py-2 text-ink ${e.eu ? "bg-surface-2 font-semibold" : ""}`}>
              <span className="w-8 text-muted">{ordinal(i + 1, lang)}</span>
              <span className="min-w-0 flex-1 break-words">{e.apelido === "—" ? t("Sem apelido", "No nickname") : e.apelido}{e.eu && t(" (você)", " (you)")}</span>
              <span className="text-sm text-muted">{t(`nível ${e.nivel}`, `level ${e.nivel}`)}</span>
              <span className="min-w-[64px] text-right">{formatNumber(e.xp_semana, lang)} XP</span>
            </li>
          ))}
        </ol>
      )}

      {!board.participando && (
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <label htmlFor="apelido" className="block font-semibold text-ink">{t("Entrar no ranking com um apelido", "Join the leaderboard with a nickname")}</label>
          <p id="apelido-ajuda" className="mt-1 text-sm text-muted">
            {t("A turma vê o apelido, o nível e os XP. Nunca o seu nome nem as suas notas.", "Your class sees the nickname, level, and XP. Never your name or your grades.")}
          </p>
          <div className="mt-3 flex gap-2">
            <input
              id="apelido"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={40}
              autoComplete="off"
              aria-describedby="apelido-ajuda"
              aria-invalid={joinError === "taken" || undefined}
              className="field min-w-0 flex-1"
            />
            <button type="submit" disabled={saving || curto} className="btn btn-pri">
              {saving ? t("Entrando…", "Joining…") : t("Entrar", "Join")}
            </button>
          </div>
          {joinError && (
            <p role="alert" className="mt-2 text-sm font-semibold text-ink">
              {joinError === "taken"
                ? t("Alguém da turma já usa esse apelido. Tente outro.", "Someone in your class already uses that nickname. Try another one.")
                : t("Não deu para entrar no ranking agora. Tente de novo.", "Couldn't join the leaderboard right now. Try again.")}
            </p>
          )}
        </form>
      )}
    </section>
  );
};

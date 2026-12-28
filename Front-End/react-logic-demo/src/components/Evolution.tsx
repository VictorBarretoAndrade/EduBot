/*
"Meu progresso": o que o aluno já sabe (a maquete, com a lista das competências), o que já
fez (leitura, atividades e quiz por módulo, mais o histórico do tutor) e as conquistas.
Cada informação mora em um lugar só: revisão vencida aparece como camada fora do lugar,
com o botão "Revisar" na própria linha.
*/
import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { MasteryTrendItem, StudentProfile, getMasteryTrend, getMinhaAtividade } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { PerformanceCoach } from "./PerformanceCoach";
import { GamificationSection } from "./Gamification";
import { AtividadePorModulo } from "./DominioPorMateria";
import { OndeOTempoFoi } from "./OndeOTempoFoi";
import { noticeTypeLabel } from "../services/labels";
import { formatDate, plural } from "../services/format";
import { Maquete } from "./trilha/Maquete";
import { Numero, Numeros } from "./ui/Numero";
import { stripCompetencyMarker } from "../services/reinforcementTarget";

type Aba = "sabe" | "fez" | "conquistas";

export const Evolution = ({ profile }: { profile: StudentProfile }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [aba, setAba] = useState<Aba>("sabe");
  // Tendência de domínio (H.1): só aparece depois que o backend acumula alguns dias.
  const [trend, setTrend] = useState<MasteryTrendItem[]>([]);
  useEffect(() => {
    getMasteryTrend().then((r) => setTrend(r.trend)).catch(() => setTrend([]));
  }, [lang]);

  const minutos = Math.round(profile.ovas.reduce((s, o) => s + (o.read_time || 0), 0) / 60);
  const acerto = profile.quiz.taxa_erro != null ? `${Math.round((1 - profile.quiz.taxa_erro) * 100)}%` : t("sem respostas", "no answers");
  const atividades = profile.ovas.flatMap((o) => o.recursos).filter((r) => r.tipo === "atividade" || r.tipo === "curso_externo");
  const feitas = atividades.filter((r) => r.concluido).length;

  const abas: { id: Aba; nome: string }[] = [
    { id: "sabe", nome: t("O que já sei", "What I know") },
    { id: "fez", nome: t("O que já fiz", "What I've done") },
    { id: "conquistas", nome: t("Conquistas", "Achievements") }
  ];
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const tecla = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const alvo =
      e.key === "ArrowRight" ? (i + 1) % abas.length
      : e.key === "ArrowLeft" ? (i - 1 + abas.length) % abas.length
      : e.key === "Home" ? 0
      : e.key === "End" ? abas.length - 1
      : null;
    if (alvo === null) return;
    e.preventDefault();
    setAba(abas[alvo].id);
    refs.current[alvo]?.focus();
  };

  return (
    <section>
      <h1 className="h-display text-ink">{t("Meu progresso", "My progress")}</h1>

      <div role="tablist" aria-label={t("Seções de Meu progresso", "My progress sections")} className="abas mt-6">
        {abas.map((item, i) => (
          <button
            key={item.id}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={aba === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={aba === item.id ? 0 : -1}
            onClick={() => setAba(item.id)}
            onKeyDown={(e) => tecla(e, i)}
          >
            {item.nome}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${aba}`} aria-labelledby={`tab-${aba}`} className="mt-6 space-y-10">
        {aba === "sabe" && (
          <>
            <Maquete competencias={profile.competencias} tendencia={trend} />
            <PerformanceCoach profile={profile} />
          </>
        )}

        {aba === "fez" && (
          <>
            <Numeros>
              <Numero valor={minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)} h ${minutos % 60} min`} rotulo={t("de leitura", "of reading")} />
              <Numero valor={t(`${feitas} de ${atividades.length}`, `${feitas} of ${atividades.length}`)} rotulo={t("atividades feitas", "activities done")} />
              <Numero valor={acerto} rotulo={t("de acerto, em todas as tentativas", "accuracy across all attempts")} />
              <Numero valor={`${profile.recursos.percentual_consumido}%`} rotulo={t("do material aberto", "of the material opened")} />
            </Numeros>

            <section aria-labelledby="por-modulo">
              <h2 id="por-modulo" className="h-sec mb-3 text-ink">{t("Por módulo", "By module")}</h2>
              <AtividadePorModulo ovas={profile.ovas} />
            </section>

            <section aria-labelledby="tempo">
              <h2 id="tempo" className="h-sec mb-4 text-ink">{t("Onde meu tempo foi", "Where my time went")}</h2>
              <OndeOTempoFoi carrega={getMinhaAtividade} ovas={profile.ovas} />
            </section>

            {profile.historico_intervencoes.length > 0 && (
              <section aria-labelledby="historico">
                <h2 id="historico" className="h-sec text-ink">{t("O que o tutor sugeriu", "What your tutor suggested")}</h2>
                <p className="mb-3 text-muted">{plural(profile.historico_intervencoes.length, lang, ["sugestão", "sugestões"], ["suggestion", "suggestions"])}</p>
                <ul className="divide-y divide-line border-y border-line">
                  {profile.historico_intervencoes.map((item, i) => (
                    <li key={`${item.data}-${i}`} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[9rem_1fr]">
                      <span className="text-sm leading-6 text-muted">{formatDate(item.data, lang)}</span>
                      <span className="min-w-0">
                        <b className="block font-semibold text-ink">{noticeTypeLabel(item.tipo, lang)}</b>
                        {item.descricao && <span className="block max-w-[72ch] text-ink">{stripCompetencyMarker(item.descricao)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {aba === "conquistas" && <GamificationSection />}
      </div>
    </section>
  );
};

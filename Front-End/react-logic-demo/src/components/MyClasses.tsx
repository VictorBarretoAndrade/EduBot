import { AlertTriangle, ArrowRight, Sparkles, Target, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage, useT } from "../i18n";
import { TutorClassCard, getTutorClasses } from "../services/api";
import { plural } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";
import { TopoMap } from "./brand/TopoMap";

// Paleta determinística por subject_id: turmas da mesma matéria compartilham a mesma faixa.
const SUBJECT_BANDS = [
  { bar: "bg-mata", tint: "bg-mata/10 text-mata border-mata/50", badge: "bg-surface text-mata" },
  { bar: "bg-ink", tint: "bg-surface-2 text-ink border-line-strong", badge: "bg-surface text-ink" },
  { bar: "bg-trail", tint: "bg-trail/10 text-trail-text border-trail/40", badge: "bg-surface text-trail-text" },
  { bar: "bg-mata", tint: "bg-surface-2 text-ink border-line", badge: "bg-mata text-on-ink" },
  { bar: "bg-ink", tint: "bg-bg text-ink border-line-strong", badge: "bg-ink text-on-ink" },
  { bar: "bg-trail", tint: "bg-trail/20 text-trail-text border-trail/40", badge: "bg-trail text-on-trail" }
] as const;

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "e", "em", "para", "com",
  "of", "and", "in", "to", "for", "the"
]);

function extrairSiglaMateria(materia: string): string {
  const palavras = materia
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0 && !STOPWORDS.has(p.toLowerCase()));
  if (palavras.length === 0) return "•";
  if (palavras.length === 1) return palavras[0].slice(0, 2).toUpperCase();
  return (palavras[0][0] + palavras[1][0]).toUpperCase();
}

export const MyClasses = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [turmas, setTurmas] = useState<TutorClassCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    getTutorClasses()
      .then((res) => {
        if (!active) return;
        setTurmas(res.turmas);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lang, reloadTick]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="k k-muted">{t("Painel do professor", "Teacher dashboard")}</p>
          <h1 className="h-display mt-2 text-ink">{t("Minhas turmas", "My classes")}</h1>
          <p className="mt-2 text-muted">
            {t(
              "Escolha uma turma para acompanhar os alunos, o domínio e os alertas da matéria.",
              "Select a class to monitor students, mastery, and alerts for that course."
            )}
          </p>
        </div>
        <a
          href="#/criar-ova"
          className="btn btn-gh focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <Sparkles size={18} aria-hidden="true" />
          {t("Criar OVA com IA", "Create module with AI")}
        </a>
      </div>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <RelevoLoader size={44} />
          <span className="sr-only" role="status">
            {t("Carregando turmas", "Loading classes")}
          </span>
        </div>
      ) : error ? (
        <div role="alert" className="card border-l-2 border-l-trail p-6">
          <p className="font-semibold text-trail-text">
            {t("Não foi possível carregar suas turmas.", "Couldn't load your classes.")}
          </p>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="btn btn-pri mt-4"
          >
            {t("Tentar novamente", "Try again")}
          </button>
        </div>
      ) : turmas.length === 0 ? (
        <div className="card p-6 text-muted">
          {t("Nenhuma turma por aqui ainda.", "No classes here yet.")}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {turmas.map((item, i) => {
            const band = SUBJECT_BANDS[Math.abs(item.subject_id) % SUBJECT_BANDS.length];
            const periodo = item.periodo?.trim();
            const subtitulo = periodo ? `${periodo} · ${item.turma}` : item.turma;
            const dominio =
              item.dominio_medio != null ? `${Math.round(item.dominio_medio * 100)}%` : "—";

            return (
              <a
                key={`${item.class_id}-${item.subject_id}`}
                href={`#/turma/${item.class_id}/${item.subject_id}`}
                style={{ animationDelay: `${i * 60}ms` }}
                className="card sobe group flex flex-col overflow-hidden text-left transition-colors duration-rapido hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <div className={`py-0.5 ${band.bar}`} aria-hidden="true" />
                <div
                  className={`relative flex items-center justify-between gap-2 overflow-hidden border-b px-5 py-2.5 ${band.tint}`}
                >
                  <TopoMap variant="faixa" className="opacity-70" />
                  <span className="k relative">
                    {plural(item.modulos, lang, ["módulo", "módulos"], ["module", "modules"])}
                  </span>
                  <span
                    className={`num relative rounded px-1.5 py-0.5 text-xs font-bold ${band.badge}`}
                    aria-hidden="true"
                  >
                    {extrairSiglaMateria(item.materia)}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <h2 className="text-xl font-bold leading-tight tracking-[-0.02em] text-ink">
                      {item.materia}
                    </h2>
                    <p className="mt-1 text-sm text-muted">{subtitulo}</p>
                  </div>

                  <div className="mt-5 space-y-3 border-t border-line pt-3.5">
                    <div className="num flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <Users size={14} aria-hidden="true" />
                        {plural(item.alunos, lang, ["aluno", "alunos"], ["student", "students"])}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Target size={14} aria-hidden="true" />
                        {t("Domínio", "Mastery")}{" "}
                        <strong className="font-semibold text-ink">{dominio}</strong>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-sm">
                      {item.em_risco > 0 ? (
                        <span className="tag tag-low">
                          <AlertTriangle size={14} aria-hidden="true" />
                          {t(`${item.em_risco} em risco`, `${item.em_risco} at risk`)}
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="flex items-center gap-1.5 font-semibold text-ink">
                        {t("Abrir", "Open")}
                        <ArrowRight
                          size={16}
                          className="transition-transform duration-medio ease-subida group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
};

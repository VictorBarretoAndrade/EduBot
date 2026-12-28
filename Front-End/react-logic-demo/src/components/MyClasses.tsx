/*
"Minhas turmas" (#/tutor): qual turma precisa de mim? Um cartão por turma e matéria, com a
montanha da matéria (a mesma do aluno) e a situação em primeiro lugar. As turmas com mais
gente precisando de atenção vêm primeiro.
*/
import { Plus, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage, useT } from "../i18n";
import { RosterInfo, TutorClassCard, getRoster, getTutorClasses } from "../services/api";
import { plural } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";
import { classLabel } from "./SubjectBlock";
import { ErroDeCarga } from "./professor/comum";
import { NovaTurma } from "./professor/NovaTurma";
import { MarcaMateria } from "./professor/Relevo";
import { IconeEstado, estadoDoValor } from "./ui/Dominio";
import { StatusIcon } from "./ui/Relevo";

export const MyClasses = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [turmas, setTurmas] = useState<TutorClassCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  // Criar turma é da coordenação; sem resposta, a tela fica como era.
  const [roster, setRoster] = useState<RosterInfo | null>(null);
  const [nova, setNova] = useState(false);
  useEffect(() => {
    let active = true;
    getRoster().then((r) => active && setRoster(r)).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [lang]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    getTutorClasses()
      .then((res) => {
        if (!active) return;
        setTurmas([...res.turmas].sort((a, b) => b.em_risco - a.em_risco || (a.dominio_medio ?? 9) - (b.dominio_medio ?? 9)));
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
    <section>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <h1 className="h-display text-ink">{t("Minhas turmas", "My classes")}</h1>
        <div className="flex flex-wrap gap-3">
          {roster?.pode_gerir && roster.materias.length > 0 && !nova && (
            <button type="button" onClick={() => setNova(true)} className="btn btn-gh">
              <Plus size={18} aria-hidden="true" />
              {t("Nova turma", "New class")}
            </button>
          )}
          <a href="#/criar-ova" className="btn btn-gh">
            <Sparkles size={18} aria-hidden="true" />
            {t("Criar módulo com IA", "Create module with AI")}
          </a>
        </div>
      </div>

      {nova && roster && (
        <NovaTurma
          materias={roster.materias}
          fechar={() => setNova(false)}
          criada={(turma, materia) => { window.location.hash = `#/turma/${turma}/${materia}`; }}
        />
      )}

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <RelevoLoader size={44} hint={t("Carregando turmas", "Loading classes")} />
        </div>
      ) : error ? (
        <ErroDeCarga tentar={() => setReloadTick((n) => n + 1)}>{t("Não foi possível carregar suas turmas.", "Couldn't load your classes.")}</ErroDeCarga>
      ) : turmas.length === 0 ? (
        <p className="text-muted">{t("Você ainda não tem turmas. A coordenação faz a ligação entre você e a turma.", "You don't have any classes yet. Your program coordinator assigns them to you.")}</p>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {turmas.map((item) => {
            const dominio = item.dominio_medio != null ? Math.round(item.dominio_medio * 100) : null;
            return (
              <li key={`${item.class_id}-${item.subject_id}`}>
                <a href={`#/turma/${item.class_id}/${item.subject_id}`} data-guia="turma" className="prof-turma card">
                  <MarcaMateria subjectId={item.subject_id} tamanho="faixa" modulos={item.modulos} />
                  <span className="block px-5 pt-4">
                    <strong className="block text-xl font-bold text-ink">{item.materia}</strong>
                    <span className="mt-0.5 block text-sm text-muted">{classLabel(item.turma, item.periodo)}</span>
                  </span>
                  <span className="mt-auto block px-5 pb-5 pt-5">
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <span className={`inline-flex h-[18px] w-[18px] shrink-0 [&>svg]:h-full [&>svg]:w-full ${item.em_risco > 0 ? "" : "text-mata"}`}>
                        <StatusIcon kind={item.em_risco > 0 ? "low" : "ok"} />
                      </span>
                      {item.alunos === 0
                        ? t("Ainda sem alunos", "No students yet")
                        : item.em_risco > 0
                        ? plural(item.em_risco, lang, ["aluno precisa de atenção", "alunos precisam de atenção"], ["student needs attention", "students need attention"])
                        : t("Ninguém precisa de atenção", "No one needs attention")}
                    </span>
                    <span className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-line pt-3 text-sm text-muted">
                      <span>{plural(item.alunos, lang, ["aluno", "alunos"], ["student", "students"])}</span>
                      <span className="inline-flex items-center gap-1.5">
                        {t("Domínio médio", "Avg. mastery")}
                        <IconeEstado estado={estadoDoValor(dominio)} />
                        <span className="font-semibold text-ink">{dominio ?? t("sem respostas", "no answers")}</span>
                      </span>
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

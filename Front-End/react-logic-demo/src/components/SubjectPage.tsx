/*
Plano 6 (B.1) — página da MATÉRIA (#/materia/:id), 2º nível do modelo Canvas:
os módulos da matéria em ordem, cada um com o próprio conteúdo, atividades e quiz
(ModuleCard), os resultados de
aprendizagem (competências) da matéria e o atalho para a prática personalizada.

Identidade "Relevo": as competências são o TERRENO da matéria — morros com
a cota do professor (DomainMountains).
*/
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { OvaState, StudentProfile } from "../services/api";
import { NEW_OVA_SUBJECT_KEY } from "../services/authoring";
import { safeSet } from "../services/storage";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { groupBySubject } from "./CoursesHome";
import { ModuleCard } from "./ModuleCard";
import { classLabel } from "./SubjectBlock";
import { Explorador } from "./brand/Explorador";
import { TopoMap } from "./brand/TopoMap";
import { DomainMountains, kindOf, masteryOf } from "./ui/DomainMountains";
import { Lab } from "./ui/Relevo";

interface SubjectPageProps {
  profile: StudentProfile;
  subjectId: number;
  onBack: () => void;
  onOpenModule: (ova: OvaState) => void;
  onOpenPractice: () => void;
}

export const SubjectPage = ({ profile, subjectId, onBack, onOpenModule, onOpenPractice }: SubjectPageProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const group = groupBySubject(profile, profile.estudante.curso ?? "").find((g) => g.subject_id === subjectId);
  const outcomes = profile.competencias.filter((c) => (c.subject_id ?? 0) === subjectId);
  const needsPractice = outcomes.some((c) => c.status !== "desenvolvida" && (c.tentativas ?? 0) > 0);
  const atGoal = outcomes.filter((c) => kindOf(c) === "ok").length;
  // Professor/coordenador: atalho para gerar um módulo desta matéria a partir do plano de aula.
  const isStaff = profile.estudante.role === "tutor" || profile.estudante.role === "admin";

  if (!group) {
    return (
      <div className="card p-6 text-muted">
        {t("Matéria não encontrada.", "Course not found.")}{" "}
        <button onClick={onBack} className="font-semibold text-trail-text underline underline-offset-[3px]">{t("Voltar", "Back")}</button>
      </div>
    );
  }

  const turma = profile.estudante.turma;
  const done = group.ovas.filter((o) => o.completed).length;

  return (
    <section className="space-y-8">
      <div className="card relative overflow-hidden">
        <TopoMap variant="faixa" className="opacity-80" />
        <div className="relative flex flex-wrap items-end justify-between gap-4 p-6">
          <div className="flex items-start gap-4">
            <button
              onClick={onBack}
              className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded border border-line-strong bg-surface text-ink transition-colors duration-rapido hover:bg-surface-2"
              aria-label={t("Voltar para Minhas matérias", "Back to My courses")}
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
            <div>
              <p className="k">{t("Matéria", "Course")}</p>
              <h1 className="h-display mt-1.5 text-ink">{group.nome}</h1>
              {turma && <p className="mt-1.5 text-muted">{classLabel(turma.nome, turma.periodo)}</p>}
              <p className="num mt-2 text-[12px] text-muted">
                {t(
                  `${done} de ${group.ovas.length} ${group.ovas.length === 1 ? "módulo concluído" : "módulos concluídos"}`,
                  `${done} of ${group.ovas.length} ${group.ovas.length === 1 ? "module" : "modules"} completed`
                )}
                {outcomes.length > 0 && ` · ${t(`${atGoal} de ${outcomes.length} na cota`, `${atGoal} of ${outcomes.length} at goal`)}`}
              </p>
            </div>
          </div>
          {isStaff && (
            <button
              type="button"
              onClick={() => {
                safeSet("session", NEW_OVA_SUBJECT_KEY, String(subjectId));
                window.location.hash = "#/criar-ova";
              }}
              className="btn btn-acc"
            >
              <Sparkles size={18} aria-hidden="true" />
              {t("Criar OVA com IA", "Create module with AI")}
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-8 xl:grid-cols-[1fr_380px]">
        <div>
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="h-sec text-ink">{t("Módulos", "Modules")}</h2>
            <span className="k k-muted">{plural(group.ovas.length, lang, ["módulo", "módulos"], ["module", "modules"])}</span>
          </div>
          <ol className="space-y-4">
            {group.ovas.map((ova, index) => (
              <li key={ova.ova_id}>
                <ModuleCard ova={ova} index={index} onOpen={() => onOpenModule(ova)} />
              </li>
            ))}
          </ol>
        </div>

        <aside className="h-fit space-y-4">
          <div className="card p-5">
            <Lab as="h2">
              <span>{t("Resultados de aprendizagem", "Learning outcomes")}</span>
              <span>{t("domínio", "mastery")}</span>
            </Lab>
            {outcomes.length > 0 ? (
              <DomainMountains
                peaks={outcomes.map((c) => ({ id: c.competency_id, nome: c.nome, valor: masteryOf(c), kind: kindOf(c) }))}
              />
            ) : (
              <p className="text-sm text-muted">{t("Nenhum resultado cadastrado.", "No outcomes yet.")}</p>
            )}
          </div>

          {needsPractice && (
            <div className="card flex items-start gap-4 p-5">
              <Explorador estado="encorajando" size={64} />
              <div className="min-w-0">
                <p className="k">{t("Prática personalizada", "Personalized practice")}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink">
                  {t("A Learnia monta uma trilha curta com o que você mais errou nesta matéria.",
                     "Learnia builds a short path around what you missed most in this course.")}
                </p>
                <button onClick={onOpenPractice} className="btn btn-acc btn-sm mt-3">
                  {t("Ver trilha de reforço", "See practice path")}
                  <ArrowRight size={16} className="arw" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};

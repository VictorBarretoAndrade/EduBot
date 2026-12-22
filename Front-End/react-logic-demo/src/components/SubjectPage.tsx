/*
Página da MATÉRIA (#/materia/:id): a montanha grande com o boneco onde o aluno parou e
um painel que diz o que falta, com link para cada passo; embaixo, os módulos em ordem
(ModuleCard) e o atalho para a prática personalizada. O que o aluno já sabe (domínio por
resultado de aprendizagem) mora em "Meu progresso", na maquete.

Quem volta de uma leitura ou de um quiz vê a caminhada até o ponto novo (trilha/Montanha).
Professor em prévia vê o cabeçalho simples, sem andamento de aluno.
*/
import { ArrowRight, Sparkles } from "lucide-react";
import { OvaState, StudentProfile } from "../services/api";
import { NEW_OVA_SUBJECT_KEY } from "../services/authoring";
import { safeSet } from "../services/storage";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { groupBySubject } from "../services/subjects";
import { ModuleCard } from "./ModuleCard";
import { classLabel } from "./SubjectBlock";
import { Explorador } from "./brand/Explorador";
import { Subida } from "./trilha/Subida";
import { useTrilhas } from "./trilha/useTrilhas";
import { kindOf } from "./ui/DomainMountains";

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
  // Professor/coordenador: atalho para gerar um módulo desta matéria a partir do plano de aula.
  const isStaff = profile.estudante.role === "tutor" || profile.estudante.role === "admin";
  const { trilhas } = useTrilhas(profile, !isStaff);
  const needsPractice = outcomes.some((c) => c.status !== "desenvolvida" && (c.tentativas ?? 0) > 0);
  const atGoal = outcomes.filter((c) => kindOf(c) === "ok").length;

  if (!group) {
    return (
      <div className="card p-6 text-muted">
        {t("Matéria não encontrada.", "Course not found.")}{" "}
        <button onClick={onBack} className="font-semibold text-trail-text underline underline-offset-[3px]">{t("Voltar", "Back")}</button>
      </div>
    );
  }

  const turma = profile.estudante.turma;
  const contagem = plural(group.ovas.length, lang, ["módulo", "módulos"], ["module", "modules"]);
  const trilha = trilhas.find((x) => x.id === subjectId);

  return (
    <section className="space-y-8">
      {isStaff || !trilha ? (
        <div className="card flex flex-wrap items-end justify-between gap-4 p-6">
          <div>
            <button type="button" onClick={onBack} className="mb-1 min-h-[44px] text-muted underline underline-offset-4 hover:text-ink">
              {t("Todas as matérias", "All courses")}
            </button>
            <h1 className="h-display text-ink">{group.nome}</h1>
            <p className="mt-2 text-muted">{turma ? `${classLabel(turma.nome, turma.periodo)}, ${contagem}` : contagem}</p>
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
      ) : (
        <Subida trilha={trilha} alunoId={profile.estudante.student_id} onBack={onBack} />
      )}

      <div>
        <h2 className="h-sec mb-4 text-ink">{t("Módulos", "Modules")}</h2>
        <ol className="grid items-start gap-4 lg:grid-cols-2">
          {group.ovas.map((ova, index) => (
            <li key={ova.ova_id}>
              <ModuleCard ova={ova} index={index} onOpen={() => onOpenModule(ova)} />
            </li>
          ))}
        </ol>
      </div>

      {!isStaff && (outcomes.length > 0 || needsPractice) && (
        <div className="card flex flex-wrap items-center gap-x-8 gap-y-5 p-6">
          <Explorador estado={needsPractice ? "encorajando" : "meta"} size={72} />
          <div className="min-w-[240px] flex-1">
            {outcomes.length > 0 && (
              <p className="text-[17px] font-semibold text-ink">
                {t(`${atGoal} de ${outcomes.length} assuntos na meta`, `${atGoal} of ${outcomes.length} topics at goal`)}
              </p>
            )}
            {needsPractice && (
              <p className="mt-1 text-ink">
                {t("A Learnia monta uma trilha curta com o que você mais errou nesta matéria.",
                   "Learnia builds a short path around what you missed most in this course.")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            {needsPractice && (
              <button type="button" onClick={onOpenPractice} className="btn btn-pri">
                {t("Ver trilha de reforço", "See practice path")}
                <ArrowRight size={16} className="arw" aria-hidden="true" />
              </button>
            )}
            {outcomes.length > 0 && (
              <a href="#/progresso" className="btn btn-gh">{t("Ver o que você já sabe", "See what you already know")}</a>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

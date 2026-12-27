/*
Página da MATÉRIA (#/materia/:id): a montanha grande, que o aluno vê de dois jeitos (o
caminho ou o que já sabe), e embaixo os módulos em ordem, com os passos de cada um.

Quem volta de uma leitura ou de um quiz vê a caminhada até o ponto novo (trilha/Montanha).
Professor em prévia vê só o cabeçalho e os módulos, sem andamento de aluno.
*/
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { OvaState, StudentProfile } from "../services/api";
import { NEW_OVA_SUBJECT_KEY } from "../services/authoring";
import { safeSet } from "../services/storage";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { groupBySubject } from "../services/subjects";
import { ModuleCard } from "./ModuleCard";
import { classLabel } from "./SubjectBlock";
import { Subida, TrocaVista, type Vista } from "./trilha/Subida";
import { passoDeAgora, situacao } from "./trilha/textos";
import { useTrilhas } from "./trilha/useTrilhas";
import { Voltar } from "./ui/Voltar";

interface SubjectPageProps {
  profile: StudentProfile;
  subjectId: number;
  onBack: () => void;
  onOpenModule: (ova: OvaState) => void;
}

export const SubjectPage = ({ profile, subjectId, onBack, onOpenModule }: SubjectPageProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const group = groupBySubject(profile, profile.estudante.curso ?? "").find((g) => g.subject_id === subjectId);
  const outcomes = profile.competencias.filter((c) => (c.subject_id ?? 0) === subjectId);
  // Professor/coordenador: atalho para gerar um módulo desta matéria a partir do plano de aula.
  const isStaff = profile.estudante.role === "tutor" || profile.estudante.role === "admin";
  const { trilhas } = useTrilhas(profile, !isStaff);
  const [vista, setVista] = useState<Vista>("caminho");

  if (!group) {
    return (
      <div className="space-y-4">
        <h1 className="h-display text-ink">{t("Matéria não encontrada", "Course not found")}</h1>
        <button type="button" onClick={onBack} className="btn btn-pri">{t("Ver todas as matérias", "See all courses")}</button>
      </div>
    );
  }

  const turma = profile.estudante.turma;
  const contagem = plural(group.ovas.length, lang, ["módulo", "módulos"], ["module", "modules"]);
  const trilha = trilhas.find((x) => x.id === subjectId);
  const passo = !isStaff && trilha ? passoDeAgora(trilha) : null;

  return (
    <section className="space-y-10">
      <div>
        <Voltar onClick={onBack}>{t("Todas as matérias", "All courses")}</Voltar>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <h1 className="h-display text-ink">{group.nome}</h1>
            <p className="mt-1 text-muted">{isStaff && turma ? `${classLabel(turma.nome, turma.periodo)}, ${contagem}` : trilha ? situacao(trilha, lang, t) : contagem}</p>
          </div>
          {isStaff ? (
            <button
              type="button"
              onClick={() => {
                safeSet("session", NEW_OVA_SUBJECT_KEY, String(subjectId));
                window.location.hash = "#/criar-ova";
              }}
              className="btn btn-acc"
            >
              <Sparkles size={18} aria-hidden="true" />
              {t("Criar módulo com IA", "Create module with AI")}
            </button>
          ) : (
            outcomes.length > 0 && <TrocaVista vista={vista} onTroca={setVista} />
          )}
        </div>
        {!isStaff && trilha && <Subida trilha={trilha} alunoId={profile.estudante.student_id} vista={outcomes.length ? vista : "caminho"} competencias={outcomes} />}
      </div>

      {trilha && (
        <section aria-labelledby="modulos">
          <h2 id="modulos" className="h-sec mb-4 text-ink">{t("Módulos", "Modules")}</h2>
          <ol className="grid items-start gap-4 lg:grid-cols-2">
            {trilha.modulos.map((m, index) => (
              <li key={m.ova.ova_id}>
                <ModuleCard modulo={m} index={index} agora={passo?.mod === index ? passo.etapa : undefined} neutro={isStaff} onOpen={() => onOpenModule(m.ova)} />
              </li>
            ))}
          </ol>
        </section>
      )}
    </section>
  );
};

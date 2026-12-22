/* Agrupamento dos módulos do aluno por matéria, usado pela home, pela página da matéria e pela trilha. */
import type { OvaState, StudentProfile } from "./api";

export interface SubjectGroup {
  subject_id: number;
  nome: string;
  ovas: OvaState[];
}

// Agrupa os módulos por matéria, na ordem que o backend devolve (matéria, módulo).
// Backend antigo (sem subject_id) → uma matéria só, com o nome do curso.
export const groupBySubject = (profile: StudentProfile, fallbackName: string): SubjectGroup[] => {
  const groups: SubjectGroup[] = [];
  profile.ovas.forEach((ova) => {
    const id = ova.subject_id ?? 0;
    let group = groups.find((g) => g.subject_id === id);
    if (!group) {
      group = { subject_id: id, nome: ova.subject_nome ?? fallbackName, ovas: [] };
      groups.push(group);
    }
    group.ovas.push(ova);
  });
  return groups;
};

export const moduleProgress = (ova: OvaState) => Math.min(100, ova.completed ? 100 : ova.perc_scrolled || 0);

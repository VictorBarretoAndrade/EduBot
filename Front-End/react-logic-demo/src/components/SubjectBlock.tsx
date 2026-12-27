/*
Rótulo da turma embaixo do nome da matéria, igual para o professor e para o aluno:
"2026.2 · Engenharia de Computação". A marca visual da matéria é a montanha dela
(trilha/Montanha.tsx para o aluno, professor/Relevo.tsx para o professor).
*/
export const classLabel = (nome: string, periodo?: string | null): string => {
  const p = periodo?.trim();
  return p ? `${p} · ${nome}` : nome;
};

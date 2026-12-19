/*
Peças dos blocos de matéria no modelo Canvas, iguais para o professor ("Minhas
turmas") e para o aluno ("Minhas matérias"): a faixa colorida com a sigla da matéria
e o rótulo da turma embaixo do nome.
*/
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

// "2024.2 · Engenharia de Computação"
export const classLabel = (nome: string, periodo?: string | null): string => {
  const p = periodo?.trim();
  return p ? `${p} · ${nome}` : nome;
};

// Só <span>: o bloco do aluno é um <button>, que não aceita <div> dentro.
export const SubjectBand = ({ subjectId, materia, label }: { subjectId: number; materia: string; label: string }) => {
  const band = SUBJECT_BANDS[Math.abs(subjectId) % SUBJECT_BANDS.length];
  return (
    <>
      <span className={`block py-0.5 ${band.bar}`} aria-hidden="true" />
      <span className={`relative flex items-center justify-between gap-2 overflow-hidden border-b px-5 py-2.5 ${band.tint}`}>
        <TopoMap variant="faixa" className="opacity-70" />
        <span className="k relative">{label}</span>
        <span className={`num relative rounded px-1.5 py-0.5 text-xs font-bold ${band.badge}`} aria-hidden="true">
          {extrairSiglaMateria(materia)}
        </span>
      </span>
    </>
  );
};

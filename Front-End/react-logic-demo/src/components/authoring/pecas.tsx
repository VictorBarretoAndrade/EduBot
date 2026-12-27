/* Peças comuns de "Criar módulo": classes dos campos, erro, etapas, caixa de marcar e botão com espera. */
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useT } from "../../i18n";
import type { AuthoringSubject, Draft, DraftQuestion, OutlineCompetency, ParsedAuthoringError } from "../../services/authoring";
import { Aviso } from "../entrada/Aviso";
import { Marca } from "../ui/Relevo";

// scroll-mt: o campo que recebe o foco por erro não pode parar embaixo da barra do topo.
export const campo = "field mt-1.5 scroll-mt-32 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted disabled:opacity-100";
export const rotulo = "block text-sm font-semibold text-ink";
export const ajuda = "mt-1 text-sm text-muted";
/** Botão só de ícone, 44 × 44. */
export const iconeBtn = "btn btn-gh w-11 shrink-0 px-0";

export const Girando = ({ size = 18 }: { size?: number }) => <LoaderCircle size={size} className="animate-spin" aria-hidden="true" />;

/** Botão que troca o ícone pela espera. */
export const Botao = ({ espera = false, icone, children, className = "btn-gh", ...resto }: ButtonHTMLAttributes<HTMLButtonElement> & { espera?: boolean; icone?: ReactNode }) => (
  <button type="button" aria-busy={espera} className={`btn ${className}`} {...resto}>
    {espera ? <Girando size={className.includes("btn-sm") ? 16 : 18} /> : icone}
    {children}
  </button>
);

export const ErroBloco = ({ erro, className = "" }: { erro: ParsedAuthoringError | null; className?: string }) =>
  erro && (
    <Aviso className={className}>
      {erro.message}
      {erro.details.length > 0 && (
        <ul className="mt-1 list-disc space-y-1 pl-5 font-normal">
          {erro.details.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}
    </Aviso>
  );

/** Caixa de marcar com a linha inteira clicável. */
export const Caixa = ({ id, checked, disabled, onChange, children, className = "" }: { id: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: ReactNode; className?: string }) => (
  <label htmlFor={id} className={`flex cursor-pointer items-start gap-3 py-2.5 text-ink ${className}`}>
    <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-ink" />
    <span className="min-w-0">{children}</span>
  </label>
);

export interface Passo {
  num: number;
  nome: string;
  /** Dá para abrir agora? */
  aberto: boolean;
  feito: boolean;
}

/** As etapas, com a mesma marca da trilha. Sem `onIr`, só mostra onde a pessoa está. */
export const Etapas = ({ titulo, passos, atual, onIr }: { titulo: string; passos: Passo[]; atual: number; onIr?: (num: number) => void }) => {
  const t = useT();
  return (
    <nav aria-label={titulo}>
      <ol className="flex border-b border-line">
        {passos.map((p) => {
          const aqui = p.num === atual;
          const dentro = (
            <>
              <Marca estado={p.feito ? "feita" : aqui ? "agora" : "falta"} />
              <span>{p.nome}</span>
              <span className="sr-only">{p.feito ? t("(concluída)", "(done)") : !p.aberto ? t("(ainda não disponível)", "(not available yet)") : ""}</span>
            </>
          );
          const cls = `-mb-px flex min-h-[60px] w-full flex-col items-center justify-center gap-1 border-b-2 px-1 text-sm sm:min-h-[48px] sm:flex-row sm:gap-2.5 sm:text-base ${
            aqui ? "border-ink font-semibold text-ink" : `border-transparent ${p.aberto ? "text-ink" : "text-muted"}`
          }`;
          return (
            <li key={p.num} className="flex-1">
              {onIr ? (
                <button type="button" disabled={!p.aberto} aria-current={aqui ? "step" : undefined} onClick={() => onIr(p.num)} className={`${cls} ${p.aberto && !aqui ? "hover:border-line-strong" : ""} disabled:cursor-not-allowed`}>
                  {dentro}
                </button>
              ) : (
                <div aria-current={aqui ? "step" : undefined} className={cls}>{dentro}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

/** Texto da competência, sem o código interno. */
export const nomeCompetencia = (comp: OutlineCompetency, subject: AuthoringSubject | undefined, t: (pt: string, en: string) => string): string => {
  if (comp.existing_id != null)
    return subject?.competencies.find((c) => c.id === comp.existing_id)?.description ?? t("Competência da matéria", "Course learning outcome");
  return comp.new || t("Competência nova", "New learning outcome");
};

/** Regra de publicação do quiz por competência (a mesma de ova_schema.py::coverage_errors). */
export const cobertura = (questions: DraftQuestion[], ref: string) => {
  const aceitas = questions.filter((q) => q.accepted && q.competency_ref === ref);
  const easyMed = aceitas.filter((q) => q.difficulty <= 2).length;
  const hard = aceitas.filter((q) => q.difficulty >= 3).length;
  return { total: aceitas.length, easyMed, hard, ok: aceitas.length >= 3 && easyMed >= 2 && hard >= 1 };
};

export const conteudoPronto = (draft: Draft): boolean => {
  const { outline, sections, questions } = draft.package ?? {};
  if (!outline || outline.sections.length === 0) return false;
  return (
    outline.sections.every((sec) => (sections?.[sec.id]?.blocks?.length ?? 0) > 0) &&
    outline.competencies.every((comp) => cobertura(questions ?? [], comp.ref).ok)
  );
};

/** Ao trocar de etapa, volta ao topo; se o botão clicado sumiu, o foco vai para a etapa nova. */
export const useTopoAoMudar = (etapa: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const anterior = useRef(etapa);
  useEffect(() => {
    if (anterior.current === etapa) return;
    anterior.current = etapa;
    window.scrollTo(0, 0);
    if (!document.activeElement || document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, [etapa]);
  return ref;
};

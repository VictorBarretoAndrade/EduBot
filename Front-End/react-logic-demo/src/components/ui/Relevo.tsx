/*
Peças pequenas usadas em toda tela.

  <StatusTag kind="ok|mid|low">  status com FORMA e PALAVRA. A cor reforça; nunca é o único
                                 sinal. Domínio de competência usa ui/Dominio.tsx.
  <Marca estado>                 passo da trilha: feito, agora, falta (as mesmas marcas da
                                 matéria, do módulo e das listas).
  <Lab>Título<span>apoio</span></Lab>  título de cartão com apoio à direita.
*/
import type { ReactNode } from "react";

export type StatusKind = "ok" | "mid" | "low";

export const StatusIcon = ({ kind }: { kind: StatusKind | "lock" }) => {
  if (kind === "ok")
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" />
      </svg>
    );
  if (kind === "mid")
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
      </svg>
    );
  if (kind === "lock")
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="3" y="7" width="10" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2l6.5 12h-13z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M8 6.5v3.5M8 11.6v.4" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
};

export const StatusTag = ({ kind, children, className = "" }: { kind: StatusKind; children: ReactNode; className?: string }) => (
  <span className={`tag tag-${kind} ${className}`}>
    <StatusIcon kind={kind} />
    {children}
  </span>
);

/** Passo da trilha: círculo cheio = feito; anel com ponto = agora; anel tracejado = falta. */
export const Marca = ({ estado, className = "h-[18px] w-[18px]" }: { estado: "feita" | "agora" | "falta"; className?: string }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 18 18" aria-hidden="true">
    {estado === "feita" ? (
      <>
        <circle cx="9" cy="9" r="9" fill="rgb(var(--mata))" />
        <path d="M5 9.4L8 12.2L13.2 6.4" fill="none" stroke="rgb(var(--surface))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ) : (
      <>
        <circle cx="9" cy="9" r="7.8" fill="none" stroke={estado === "agora" ? "rgb(var(--trail))" : "rgb(var(--line-strong))"} strokeWidth="2.2" strokeDasharray={estado === "falta" ? "3 2.6" : undefined} />
        {estado === "agora" && <circle cx="9" cy="9" r="3.6" fill="rgb(var(--trail))" />}
      </>
    )}
  </svg>
);

/** Bandeira de fim de módulo, para listas: de pé = completo, caída = revisar, tracejada = falta. */
export const BandeiraMini = ({ estado, className = "h-6 w-6" }: { estado: "feita" | "caida" | "falta"; className?: string }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" aria-hidden="true">
    <g transform={estado === "caida" ? "rotate(48 7 21)" : undefined}>
      <path d="M7 21.5V3" stroke="rgb(var(--ink))" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M7 3L19 7.6L7 12.2Z" fill={estado === "falta" ? "none" : "rgb(var(--mata))"} stroke="rgb(var(--ink))" strokeWidth="1.5" strokeLinejoin="round" strokeDasharray={estado === "falta" ? "2.6 2.1" : undefined} />
    </g>
  </svg>
);

export const Lab = ({ children, className = "", as: As = "div", id }: { children: ReactNode; className?: string; as?: "div" | "h2" | "h3"; id?: string }) => (
  <As id={id} className={`lab ${className}`}>
    {children}
  </As>
);

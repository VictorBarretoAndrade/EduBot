/*
Domínio de competência: os cinco estados e a lista que os mostra. Aluno e professor leem
a mesma coisa, com as mesmas palavras e as mesmas formas:

  revisar       bandeira caída   a revisão venceu
  meta          visto            80 ou mais (services/mastery.py: DEVELOPED_THRESHOLD)
  andamento     meio círculo     de 40 a 79
  praticar      triângulo        abaixo de 40
  nao           anel tracejado   nenhuma questão respondida (não é zero)
*/
import type { ReactNode } from "react";
import type { CompetencyState } from "../../services/api";
import { useT } from "../../i18n";
import { StatusIcon, type StatusKind } from "./Relevo";

export const META = 80;
const ANDAMENTO = 40; // services/mastery.py: DEVELOPING_THRESHOLD

export type EstadoDominio = "revisar" | "meta" | "andamento" | "praticar" | "nao";

/** Domínio 0 a 100 de uma competência (BKT quando houver; senão, taxa de acerto). */
export const masteryOf = (c: Pick<CompetencyState, "dominio_estimado" | "total_questoes" | "acertos">) =>
  c.dominio_estimado != null
    ? Math.round(c.dominio_estimado * 100)
    : c.total_questoes
      ? Math.round((100 * c.acertos) / c.total_questoes)
      : 0;

/** ok = na meta; mid = em andamento; low = precisa praticar; null = não começou. */
export const kindOf = (c: Pick<CompetencyState, "status" | "dominio_estimado" | "total_questoes" | "acertos" | "tentativas">): StatusKind | null => {
  // total_questoes é o total de questões DA competência (não as respondidas): o que diz
  // se o aluno começou é ter tentativa ou acerto registrado.
  if (c.status === "não iniciada" && !c.tentativas && !c.acertos) return null;
  const v = masteryOf(c);
  if (c.status === "desenvolvida" || v >= META) return "ok";
  return v >= ANDAMENTO ? "mid" : "low";
};

const DO_KIND: Record<StatusKind, EstadoDominio> = { ok: "meta", mid: "andamento", low: "praticar" };
export const estadoDe = (kind: StatusKind | null, revisar = false): EstadoDominio => (revisar ? "revisar" : kind ? DO_KIND[kind] : "nao");
/** Estado a partir do valor solto (matriz da turma): null = não começou. */
export const estadoDoValor = (v: number | null | undefined): EstadoDominio =>
  v == null ? "nao" : v >= META ? "meta" : v >= ANDAMENTO ? "andamento" : "praticar";

type T = (pt: string, en: string) => string;
export const nomeEstado = (e: EstadoDominio, t: T): string =>
  ({
    revisar: t("Revisar", "Review"),
    meta: t("Na meta", "At goal"),
    andamento: t("Em andamento", "In progress"),
    praticar: t("Precisa praticar", "Needs practice"),
    nao: t("Não começou", "Not started")
  })[e];

export const IconeEstado = ({ estado, className = "h-4 w-4" }: { estado: EstadoDominio; className?: string }) => {
  if (estado === "nao")
    return (
      <svg viewBox="0 0 16 16" className={`shrink-0 text-muted ${className}`} aria-hidden="true">
        <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2.6 2.3" />
      </svg>
    );
  if (estado === "revisar")
    return (
      <svg viewBox="0 0 16 16" className={`shrink-0 text-ink ${className}`} aria-hidden="true">
        <path d="M2 14L10.5 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M10.5 5.5L14.4 10.6L7.2 8.8Z" fill="rgb(var(--mata))" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      </svg>
    );
  const kind: StatusKind = estado === "meta" ? "ok" : estado === "andamento" ? "mid" : "low";
  return (
    <span className={`inline-block shrink-0 [&>svg]:h-full [&>svg]:w-full ${estado === "meta" ? "text-mata" : "text-ink"} ${className}`}>
      <StatusIcon kind={kind} />
    </span>
  );
};

/** Ícone + palavra, em uma linha. */
export const Estado = ({ estado, className = "" }: { estado: EstadoDominio; className?: string }) => {
  const t = useT();
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm ${estado === "nao" ? "text-muted" : "text-ink"} ${className}`}>
      <IconeEstado estado={estado} />
      {nomeEstado(estado, t)}
    </span>
  );
};

/** Barra de 0 a 100 com o risco da meta. Decorativa: o número e o estado vão ao lado. */
export const BarraDominio = ({ valor, estado, className = "" }: { valor: number; estado: EstadoDominio; className?: string }) => (
  <span className={`dom-barra ${className}`} aria-hidden="true">
    <i className={estado === "meta" ? "na-meta" : undefined} style={{ transform: `scaleX(${estado === "nao" ? 0 : Math.max(0.02, Math.min(1, valor / 100))})` }} />
    <b style={{ left: `${META}%` }} />
  </span>
);

export interface ItemDominio {
  id: number | string;
  nome: string;
  valor: number;
  estado: EstadoDominio;
  /** Linha de apoio embaixo do nome ("3 de 5 certas"). */
  apoio?: ReactNode;
  /** Botão ou link no fim da linha. */
  acao?: ReactNode;
}

/** Lista de competências: nome, barra com a meta, número e estado. Quebra em duas linhas no celular. */
export const ListaDominio = ({ itens, rotulo }: { itens: ItemDominio[]; rotulo: string }) => {
  const t = useT();
  return (
    <ul className="dom-lista" aria-label={rotulo}>
      {itens.map((c) => (
        <li key={c.id}>
          <span className="min-w-0">
            <span className="block text-ink">{c.nome}</span>
            {c.apoio && <span className="block text-sm text-muted">{c.apoio}</span>}
          </span>
          <BarraDominio valor={c.valor} estado={c.estado} />
          <span className="text-right font-semibold text-ink">
            {c.estado === "nao" ? <span aria-hidden="true" /> : <>{c.valor}<span className="sr-only">{t(" de 100", " out of 100")}</span></>}
          </span>
          <Estado estado={c.estado} />
          {c.acao && <span className="dom-acao">{c.acao}</span>}
        </li>
      ))}
    </ul>
  );
};

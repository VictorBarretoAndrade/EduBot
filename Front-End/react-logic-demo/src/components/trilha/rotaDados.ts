/*
Rota do dia: "quanto tempo você tem agora?" vira uma lista curta de paradas.

montaRota e paradaFeita são puras (perfil + revisões entram já como `Trilha`); o resto é
o estado da rota na aba (sessionStorage), dividido entre a home e a barra do módulo.
Os minutos são ESTIMATIVA e a tela sempre diz "cerca de".
*/
import { useSyncExternalStore } from "react";
import { safeGet, safeSet } from "../../services/storage";
import { clamp, linkRevisao, trilhaAtual, type Etapa, type ModuloTrilha, type Trilha } from "./modelo";

export type Tempo = 10 | 20 | 40;
export const TEMPOS: readonly Tempo[] = [10, 20, 40];
export type TipoParada = "revisar" | "ler" | "atividades" | "quiz";

export interface Parada {
  id: string;
  tipo: TipoParada;
  ovaId: number;
  materiaId: number;
  materia: string;
  titulo: string;
  min: number;
  href: string;
  /** De onde partiu: ler = pontos lidos (0 a 100); atividades = fração feita (0 a 1). */
  inicio?: number;
}

const TIPOS: readonly TipoParada[] = ["revisar", "ler", "atividades", "quiz"];
const MAX_REVISOES: Record<Tempo, number> = { 10: 1, 20: 2, 40: 3 };
const MIN_REVISAO = 4;
const MIN_QUIZ = 8;
const MIN_ATIVIDADE = 5;
const LEITURA_MIN = 3;
const LEITURA_MAX = 15;

/** Minutos para o que falta ler: no ritmo do aluno se já leu 10% ou mais (read_time em segundos). */
export const minutosDeLeitura = (m: ModuloTrilha): number => {
  const lido = clamp(m.ova.perc_scrolled || 0, 0, 100);
  const falta = 100 - lido;
  const min = lido >= 10 && m.ova.read_time > 0 ? ((m.ova.read_time / lido) * falta) / 60 : (12 * falta) / 100;
  return clamp(Math.round(min), LEITURA_MIN, LEITURA_MAX);
};

/** Minutos (estimados) para terminar um passo; 0 = já feito. */
const minutosDoPasso = (m: ModuloTrilha, e: Etapa): number =>
  e.p >= 1 ? 0 : e.tipo === "leitura" ? minutosDeLeitura(m) : e.tipo === "quiz" ? MIN_QUIZ : MIN_ATIVIDADE * Math.max(1, (e.total ?? 1) - (e.feitas ?? 0));

/** Como numa placa de trilha: quanto falta até a bandeira do módulo. */
export const minutosAteABandeira = (m: ModuloTrilha): number => m.etapas.reduce((s, e) => s + minutosDoPasso(m, e), 0);

interface Passo {
  t: Trilha;
  m: ModuloTrilha;
  e: Etapa;
}

/** Passos abertos da matéria, a partir do próximo (dando a volta nas pendências). Sem quiz travado. */
const passos = (t: Trilha): Passo[] => {
  const todos = t.modulos.flatMap((m, mod) => m.etapas.map((e, etapa) => ({ t, m, e, mod, etapa })));
  const prox = t.proxima;
  const i = prox ? todos.findIndex((x) => x.mod === prox.mod && x.etapa === prox.etapa) : -1;
  if (i < 0) return [];
  return [...todos.slice(i), ...todos.slice(0, i)].filter((x) => x.e.p < 1 && !x.e.travado);
};

const parada = ({ t, m, e }: Passo, sobra: number): Parada | null => {
  const tipo: TipoParada = e.tipo === "leitura" ? "ler" : e.tipo;
  let min = MIN_QUIZ;
  let inicio: number | undefined;
  if (tipo === "ler") {
    min = Math.min(minutosDeLeitura(m), sobra);
    if (min < LEITURA_MIN) return null;
    inicio = clamp(m.ova.perc_scrolled || 0, 0, 100);
  } else if (tipo === "atividades") {
    const abertas = Math.max(1, (e.total ?? 1) - (e.feitas ?? 0));
    min = MIN_ATIVIDADE * Math.min(abertas, 2, Math.floor(sobra / MIN_ATIVIDADE));
    inicio = e.p;
  }
  if (min <= 0 || min > sobra) return null;
  return {
    id: `${tipo}:${m.ova.ova_id}`,
    tipo,
    ovaId: m.ova.ova_id,
    materiaId: t.id,
    materia: t.nome,
    titulo: m.ova.ova_name,
    min,
    href: e.href,
    ...(inicio === undefined ? {} : { inicio })
  };
};

/** `foco` = id da matéria, para uma rota só com ela. */
export const montaRota = (trilhas: Trilha[], tempo: Tempo, foco?: number): Parada[] => {
  const usadas = foco === undefined ? trilhas : trilhas.filter((t) => t.id === foco);
  const atual = trilhaAtual(usadas);
  const ordem = atual ? [atual, ...usadas.filter((t) => t !== atual).sort((a, b) => b.ultimoAcesso.localeCompare(a.ultimoAcesso))] : [];
  const rota: Parada[] = [];
  let sobra: number = tempo;
  const poe = (p: Parada) => {
    rota.push(p);
    sobra -= p.min;
  };

  // 1) revisões vencidas, uma parada por módulo.
  for (const t of ordem) {
    for (const m of t.modulos) {
      if (!m.revisoes.length || rota.length >= MAX_REVISOES[tempo] || sobra < MIN_REVISAO) continue;
      if (m.etapas.some((e) => e.tipo === "quiz" && e.travado)) continue;
      const nomes = [...new Set(m.revisoes.map((r) => r.competencia).filter(Boolean))];
      poe({
        id: `revisar:${m.ova.ova_id}`,
        tipo: "revisar",
        ovaId: m.ova.ova_id,
        materiaId: t.id,
        materia: t.nome,
        titulo: nomes.join(", ") || m.ova.ova_name,
        min: MIN_REVISAO,
        href: linkRevisao(m.ova.ova_id, m.revisoes.map((r) => r.competency_id))
      });
    }
  }

  // 2) e 3) próximo passo da matéria atual (ou, se ela já acabou, da primeira com algo a
  // fazer) e o seguinte; o seguinte não fura a fila.
  const fila = ordem.map(passos).filter((p) => p.length > 0);
  const [principal, ...outras] = fila;
  if (principal) {
    const a = parada(principal[0], sobra);
    if (a) {
      poe(a);
      const b = principal[1] && parada(principal[1], sobra);
      if (b) poe(b);
    }
  }
  // 4) próximo passo das outras matérias.
  for (const [primeiro] of outras) {
    const p = parada(primeiro, sobra);
    if (p) poe(p);
  }

  // A leitura absorve o que sobrou, até o teto dela.
  return rota.map((p) => {
    if (p.tipo !== "ler") return p;
    const mais = Math.min(sobra, LEITURA_MAX - p.min);
    sobra -= mais;
    return { ...p, min: p.min + mais };
  });
};

export const moduloDa = (p: Parada, trilhas: Trilha[]): { t: Trilha; m: ModuloTrilha } | undefined => {
  for (const t of trilhas) {
    const m = t.modulos.find((x) => x.ova.ova_id === p.ovaId);
    if (m) return { t, m };
  }
  return undefined;
};

/** Os dados já mostram a parada como feita? `trilhas` precisa vir com as revisões carregadas. */
export const paradaFeita = (p: Parada, trilhas: Trilha[]): boolean => {
  const achado = moduloDa(p, trilhas);
  if (!achado) return false;
  if (p.tipo === "revisar") return achado.m.revisoes.length === 0;
  const e = achado.m.etapas.find((x) => x.tipo === (p.tipo === "ler" ? "leitura" : p.tipo));
  if (!e) return false;
  if (e.p >= 1) return true;
  if (p.tipo === "ler") return (achado.m.ova.perc_scrolled || 0) >= (p.inicio ?? 0) + 10;
  return p.tipo === "atividades" && e.p > (p.inicio ?? 0);
};

/** Nomes no idioma atual do perfil (o que está salvo pode ser do outro idioma). */
export const nomesDa = (p: Parada, trilhas: Trilha[]): { titulo: string; materia: string } => {
  const achado = moduloDa(p, trilhas);
  if (!achado) return { titulo: p.titulo, materia: p.materia };
  const comps = p.tipo === "revisar" ? [...new Set(achado.m.revisoes.map((r) => r.competencia).filter(Boolean))].join(", ") : "";
  return { titulo: p.tipo === "revisar" ? comps || p.titulo : achado.m.ova.ova_name, materia: achado.t.nome };
};

// ---------------------------------------------------------------------------
// Estado da rota (um por aba).
// ---------------------------------------------------------------------------
export interface EstadoRota {
  tempo: Tempo | null;
  paradas: Parada[];
  feitas: string[];
  tiradas: string[];
  /** Feitas que o Caminhante já mostrou na faixa (para andar só até as novas). */
  vistas: string[];
  emAndamento: string | null;
  alunoId: number | null;
}

export const CHAVE_ROTA = "learnia.rota";
const VAZIA: EstadoRota = { tempo: null, paradas: [], feitas: [], tiradas: [], vistas: [], emAndamento: null, alunoId: null };

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const paradaValida = (v: unknown): v is Parada => {
  const p = v as Parada | null;
  return (
    !!p &&
    typeof p.id === "string" &&
    TIPOS.includes(p.tipo) &&
    [p.ovaId, p.materiaId, p.min].every((n) => Number.isFinite(n)) &&
    p.min > 0 &&
    typeof p.titulo === "string" &&
    typeof p.materia === "string" &&
    typeof p.href === "string" &&
    p.href.startsWith("#/")
  );
};

/** JSON inválido ou de formato inesperado vira rota vazia. */
export const leEstado = (bruto: string | null): EstadoRota => {
  try {
    const v = JSON.parse(bruto ?? "null") as Partial<EstadoRota> | null;
    if (!v || !TEMPOS.includes(v.tempo as Tempo) || typeof v.alunoId !== "number" || !Array.isArray(v.paradas) || !v.paradas.every(paradaValida)) return VAZIA;
    return {
      tempo: v.tempo as Tempo,
      paradas: v.paradas,
      feitas: textos(v.feitas),
      tiradas: textos(v.tiradas),
      vistas: textos(v.vistas),
      emAndamento: typeof v.emAndamento === "string" ? v.emAndamento : null,
      alunoId: v.alunoId
    };
  } catch {
    return VAZIA;
  }
};

let estado: EstadoRota | null = null;
const ouvintes = new Set<() => void>();
const ler = () => (estado ??= leEstado(safeGet("session", CHAVE_ROTA)));
const gravar = (novo: EstadoRota) => {
  estado = novo;
  safeSet("session", CHAVE_ROTA, JSON.stringify(novo));
  ouvintes.forEach((f) => f());
};
const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};

/** Estado de outro aluno é descartado (a próxima gravação o substitui). */
export const useRota = (alunoId?: number): EstadoRota => {
  const s = useSyncExternalStore(assinar, ler, ler);
  return alunoId === undefined || s.alunoId === alunoId ? s : VAZIA;
};

/** Paradas que aparecem: sem as tiradas e sem módulo que sumiu do perfil. */
export const visiveis = (s: EstadoRota, trilhas: Trilha[]): Parada[] =>
  s.paradas.filter((p) => !s.tiradas.includes(p.id) && (!trilhas.length || !!moduloDa(p, trilhas)));

const soma = (lista: string[], ids: string[]) => {
  const novos = ids.filter((id) => !lista.includes(id));
  return novos.length ? [...lista, ...novos] : lista;
};

export const escolheTempo = (trilhas: Trilha[], alunoId: number, tempo: Tempo | null) =>
  gravar(tempo === null ? { ...VAZIA, alunoId } : { ...VAZIA, alunoId, tempo, paradas: montaRota(trilhas, tempo) });

export const marcaFeitas = (ids: string[]) => {
  const s = ler();
  const feitas = soma(s.feitas, ids);
  if (feitas !== s.feitas) gravar({ ...s, feitas });
};
export const marcaVistas = () => {
  const s = ler();
  const vistas = soma(s.vistas, s.feitas);
  if (vistas !== s.vistas) gravar({ ...s, vistas });
};
export const tiraParada = (id: string) => {
  const s = ler();
  gravar({ ...s, tiradas: soma(s.tiradas, [id]), emAndamento: s.emAndamento === id ? null : s.emAndamento });
};
export const devolveParadas = () => gravar({ ...ler(), tiradas: [] });
export const andaPara = (id: string | null) => gravar({ ...ler(), emAndamento: id });

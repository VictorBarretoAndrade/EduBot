/*
Trilha — as regras que ligam o desenho aos dados do aluno. Nada aqui é decorativo:

  - uma MATÉRIA é uma montanha; um MÓDULO é um trecho que termina numa bandeira;
  - dentro do módulo, leitura e atividades são encostas e o quiz é o paredão;
  - o aluno está no módulo mais avançado em que mexeu, no primeiro passo ainda aberto
    (39% lido = 39% da encosta). O que ficou para trás vira pendência na bandeira;
  - bandeira de pé = módulo completo; caída = há revisão vencida; tracejada = falta.

Funções puras: recebem o perfil (GET /student/me) e as revisões (GET /reviews).
*/
import type { OvaState, ReviewItem } from "../../services/api";
import type { SubjectGroup } from "../../services/subjects";

export type TipoEtapa = "leitura" | "atividades" | "quiz";

export interface Etapa {
  tipo: TipoEtapa;
  /** 0 a 1. */
  p: number;
  href: string;
  /** Só atividades: quantas de quantas. */
  feitas?: number;
  total?: number;
  /** Quiz ainda travado pela leitura mínima (o backend decide). */
  travado?: boolean;
}

export type EstadoBandeira = "feita" | "caida" | "falta";

export interface ModuloTrilha {
  ova: OvaState;
  etapas: Etapa[];
  bandeira: EstadoBandeira;
  /** Competências com revisão vencida neste módulo. */
  revisoes: ReviewItem[];
}

/** Onde o aluno está: num passo (com fração) ou parado na bandeira do módulo (etapa null). */
export interface Posicao {
  mod: number;
  etapa: number | null;
  p: number;
}

export interface Trilha {
  id: number;
  nome: string;
  modulos: ModuloTrilha[];
  posicao: Posicao;
  /** O que fazer em seguida; null = tudo feito. */
  proxima: { mod: number; etapa: number } | null;
  comecou: boolean;
  /** Chegou à última bandeira (pode ter pendência em módulo anterior). */
  noTopo: boolean;
  revisoes: number;
  ultimoAcesso: string;
}

const fracao = (ova: OvaState) => (ova.completed ? 1 : Math.min(1, Math.max(0, (ova.perc_scrolled || 0) / 100)));

export const etapasDoModulo = (ova: OvaState): Etapa[] => {
  const base = `#/modulo/${ova.ova_id}`;
  const etapas: Etapa[] = [{ tipo: "leitura", p: fracao(ova), href: base }];
  const atividades = ova.recursos.filter((r) => r.tipo === "atividade" || r.tipo === "curso_externo");
  if (atividades.length) {
    const feitas = atividades.filter((r) => r.concluido).length;
    etapas.push({ tipo: "atividades", p: feitas / atividades.length, href: `${base}/atividades`, feitas, total: atividades.length });
  }
  // Só módulo com questões manda `quiz`; o total do banco não vem (é adaptativo), então
  // "feito" é ter acertado alguma: sem nenhum acerto a bandeira não sobe.
  if (ova.quiz) {
    etapas.push({ tipo: "quiz", p: ova.quiz.acertos > 0 ? 1 : 0, href: `${base}/quiz`, travado: !ova.quiz.liberado });
  }
  return etapas;
};

const aberta = (m: ModuloTrilha) => m.etapas.findIndex((e) => e.p < 1);

export const montaTrilha = (grupo: SubjectGroup, revisoes: ReviewItem[]): Trilha => {
  const modulos = grupo.ovas.map((ova): ModuloTrilha => {
    const etapas = etapasDoModulo(ova);
    const vencidas = revisoes.filter((r) => r.vencida && r.ova_id === ova.ova_id);
    const completo = etapas.every((e) => e.p >= 1);
    return { ova, etapas, revisoes: vencidas, bandeira: vencidas.length ? "caida" : completo ? "feita" : "falta" };
  });
  let mod = 0;
  modulos.forEach((m, i) => {
    if (m.etapas.some((e) => e.p > 0)) mod = i;
  });
  const etapa = modulos.length ? aberta(modulos[mod]) : -1;
  const ultimo = modulos.length - 1;
  const comecou = modulos.some((m) => m.etapas.some((e) => e.p > 0));

  let proxima: Trilha["proxima"] = null;
  if (etapa >= 0) proxima = { mod, etapa };
  else if (mod < ultimo) proxima = { mod: mod + 1, etapa: 0 };
  else {
    const atras = modulos.findIndex((m) => aberta(m) >= 0);
    if (atras >= 0) proxima = { mod: atras, etapa: aberta(modulos[atras]) };
  }
  return {
    id: grupo.subject_id,
    nome: grupo.nome,
    modulos,
    posicao: etapa >= 0 ? { mod, etapa, p: modulos[mod].etapas[etapa].p } : { mod, etapa: null, p: 1 },
    proxima,
    comecou,
    noTopo: modulos.length > 0 && etapa < 0 && mod === ultimo,
    revisoes: modulos.reduce((s, m) => s + m.revisoes.length, 0),
    ultimoAcesso: grupo.ovas.reduce((u, o) => (String(o.last_access ?? "") > u ? String(o.last_access) : u), "")
  };
};

/** A matéria em que o boneco aparece: a do último acesso. */
export const trilhaAtual = (trilhas: Trilha[]): Trilha | undefined =>
  [...trilhas].sort((a, b) => b.ultimoAcesso.localeCompare(a.ultimoAcesso))[0];

/*
Cores de mapa físico, da base ao cume (7 tons), escolhidas por subject_id: a mesma
matéria tem sempre a mesma montanha. `chao` é o fundo da maquete.
*/
export interface PaletaMontanha {
  camadas: readonly [string, string, string, string, string, string, string];
  chao: string;
}
const PALETAS: PaletaMontanha[] = [
  { camadas: ["#3f7259", "#5c8d6e", "#82a985", "#a9c39f", "#cbd9bd", "#e4eada", "#fdfcf8"], chao: "#a3bf94" },
  { camadas: ["#466472", "#5f7d89", "#81999f", "#a8b6b2", "#cbcfc3", "#e6e3d5", "#fdfcf8"], chao: "#8fb0b8" },
  { camadas: ["#7c8a4b", "#9aa35a", "#bdb869", "#d8ca7f", "#e9dca2", "#e2d5b0", "#fdfcf8"], chao: "#dcc877" },
  { camadas: ["#8a4f3a", "#a86a4c", "#c48b67", "#d8ab86", "#e6c9a9", "#efe0ca", "#fdfcf8"], chao: "#dba98a" },
  { camadas: ["#5a5470", "#756e8b", "#948da6", "#b3adbd", "#cfcad1", "#e6e2e0", "#fdfcf8"], chao: "#aea6bd" },
  { camadas: ["#2f6a6e", "#4b8584", "#73a19b", "#9dbcb2", "#c3d3c7", "#e1e7dc", "#fdfcf8"], chao: "#93bdb6" }
];
export const paletaDa = (subjectId: number): PaletaMontanha => PALETAS[Math.abs(subjectId) % PALETAS.length];

/** Sorteio com semente: a mesma matéria desenha sempre o mesmo relevo. */
export const sorteio = (semente: number) => {
  let s = (Math.abs(Math.trunc(semente)) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const semMovimento = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Anima de 0 a 1 em `ms`; devolve como cancelar. Com "reduzir movimento", pula para o fim. */
export const anima = (ms: number, cada: (k: number) => void, fim?: () => void): (() => void) => {
  if (semMovimento()) {
    cada(1);
    fim?.();
    return () => undefined;
  }
  let vivo = true;
  const t0 = performance.now();
  const quadro = (agora: number) => {
    if (!vivo) return;
    const k = clamp((agora - t0) / ms, 0, 1);
    cada(k);
    if (k < 1) requestAnimationFrame(quadro);
    else fim?.();
  };
  requestAnimationFrame(quadro);
  return () => {
    vivo = false;
  };
};
export const suave = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const saida = (t: number) => 1 - (1 - t) ** 4;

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
  /** % da leitura que abre o quiz. */
  minimo?: number;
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
    etapas.push({ tipo: "quiz", p: ova.quiz.acertos > 0 ? 1 : 0, href: `${base}/quiz`, travado: !ova.quiz.liberado, minimo: ova.quiz.leitura_minima });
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
Cor e forma da montanha, escolhidas por subject_id: a mesma matéria tem sempre a mesma
montanha, em toda tela. `camadas` vai da base ao cume (7 tons); `chao` é o fundo da
maquete; `cume` e `encosta` mudam a silhueta para duas matérias não parecerem a mesma.
*/
export interface PaletaMontanha {
  camadas: readonly [string, string, string, string, string, string, string];
  chao: string;
  /** Onde o cume cai na largura (1 = mais à direita). */
  cume: number;
  /** Encosta de trás, do cume (0,0) ao chão (1,1). */
  encosta: readonly (readonly [number, number])[];
}
const PALETAS: PaletaMontanha[] = [
  // morro arredondado
  { camadas: ["#3f7259", "#5c8d6e", "#7da47f", "#9dbb93", "#bccfac", "#d3dfc3", "#e6ecd9"], chao: "#a3bf94", cume: 0.88, encosta: [[0.2, 0.05], [0.42, 0.18], [0.62, 0.42], [0.8, 0.7]] },
  // pico nevado, com um segundo pico atrás
  { camadas: ["#466472", "#5f7d89", "#7f979e", "#a2b1af", "#c5cac0", "#e2e1d6", "#fdfcf8"], chao: "#8fb0b8", cume: 0.9, encosta: [[0.14, 0.24], [0.26, 0.36], [0.4, 0.24], [0.56, 0.5], [0.76, 0.72]] },
  // serra com ombro
  { camadas: ["#7c8a4b", "#959e57", "#b0ae62", "#c8be70", "#dacd84", "#e6db9e", "#efe7bd"], chao: "#dcc877", cume: 0.82, encosta: [[0.12, 0.2], [0.24, 0.31], [0.5, 0.35], [0.64, 0.6], [0.82, 0.8]] },
  // mesa: paredes de rocha e topo plano
  { camadas: ["#8a4f3a", "#a2634a", "#b97c5c", "#cd9873", "#dcb28f", "#e8caac", "#f1dfca"], chao: "#dba98a", cume: 0.8, encosta: [[0.24, 0], [0.3, 0.3], [0.5, 0.34], [0.56, 0.62], [0.78, 0.68]] },
  // agulha com duas pontas
  { camadas: ["#5a5470", "#716a87", "#8d869f", "#aaa3b5", "#c5c0ca", "#dedadd", "#f3f0ee"], chao: "#aea6bd", cume: 0.86, encosta: [[0.12, 0.28], [0.2, 0.18], [0.32, 0.4], [0.54, 0.56], [0.76, 0.78]] },
  // cordilheira longa
  { camadas: ["#2f6a6e", "#4b8584", "#6d9d97", "#92b5ab", "#b4cbbf", "#d2ddd1", "#e9eee4"], chao: "#93bdb6", cume: 0.72, encosta: [[0.16, 0.16], [0.36, 0.3], [0.56, 0.46], [0.78, 0.64]] }
];
export const paletaDa = (subjectId: number): PaletaMontanha => PALETAS[Math.abs(subjectId) % PALETAS.length];

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Cor da paleta na altura `h` (0 = base, 1 = cume), em componentes RGB. */
export const corNaAltura = (cores: readonly string[], h: number): number[] => {
  const p = Math.max(0, Math.min(1, h)) * (cores.length - 1);
  const i = Math.min(cores.length - 2, Math.floor(p));
  const a = hex(cores[i]);
  const b = hex(cores[i + 1]);
  return a.map((v, j) => v + (b[j] - v) * (p - i));
};
export const rgbDe = (c: number[], k = 1) => `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(255, v * k)))).join(" ")})`;

/**
 * Uma cor por módulo, da base ao cume. A mesma na montanha, na trilha do módulo e na rota:
 * onde a cor muda, um módulo acabou.
 */
export const corDoModulo = (materiaId: number, k: number, total: number) =>
  rgbDe(corNaAltura(paletaDa(materiaId).camadas, total > 1 ? lerp(0.06, 0.82, clamp(k, 0, total - 1) / (total - 1)) : 0.3));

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

/** Revisar abre só as questões das competências pedidas, e não o quiz inteiro. */
export const linkRevisao = (ovaId: number, competencias: number[]) =>
  `#/modulo/${ovaId}/quiz${competencias.length ? `/${[...new Set(competencias)].join(",")}` : ""}`;

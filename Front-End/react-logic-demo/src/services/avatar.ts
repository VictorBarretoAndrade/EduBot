/*
O avatar que a pessoa monta: o que dá para escolher e como isso vira um personagem 3D.

Guarda só nomes de opções ("curto", "castanho"), nunca cores ou formas soltas: o servidor confere
contra a mesma lista (Back-End/edubot/services/avatar.py; tests/avatar.test.ts compara as duas).
O corpo não limita nada: qualquer cabelo, barba ou roupa vale para os dois.
*/
import type { Visual } from "../components/sala/personagens";

export interface Opcao {
  id: string;
  pt: string;
  en: string;
  /** Opções de cor mostram a cor; as outras, uma foto do avatar com elas. */
  cor?: string;
}

const op = (id: string, pt: string, en: string, cor?: string): Opcao => ({ id, pt, en, cor });

const TECIDOS = [
  op("verde", "Verde", "Green", "#557a69"), op("jeans", "Azul jeans", "Denim blue", "#5b7690"),
  op("roxo", "Roxo", "Purple", "#7a66a3"), op("rosa", "Rosa", "Pink", "#c97a97"),
  op("vermelho", "Vermelho", "Red", "#b0443c"), op("laranja", "Laranja", "Orange", "#d8703a"),
  op("amarelo", "Amarelo", "Yellow", "#d9a83d"), op("branco", "Branco", "White", "#eeeae0"),
  op("cinza", "Cinza", "Gray", "#8b9096"), op("preto", "Preto", "Black", "#363941")
];

export const CATALOGO = {
  corpo: [op("feminino", "Feminino", "Feminine"), op("masculino", "Masculino", "Masculine")],
  pele: [
    op("p1", "Muito clara", "Very light", "#f7d7c4"), op("p2", "Clara", "Light", "#f0c4a9"),
    op("p3", "Clara dourada", "Light golden", "#dcab8a"), op("p4", "Média", "Medium", "#c68f6c"),
    op("p5", "Morena", "Tan", "#a8714f"), op("p6", "Marrom", "Brown", "#8a5638"),
    op("p7", "Escura", "Dark", "#6b3f29"), op("p8", "Muito escura", "Very dark", "#4b2b1d")
  ],
  cabelo: [
    op("curto", "Curto", "Short"), op("degrade", "Degradê", "Fade"), op("raspado", "Raspado", "Buzz cut"),
    op("careca", "Careca", "Bald"), op("cachos", "Cachos curtos", "Short curls"), op("afro", "Black power", "Afro"),
    op("chanel", "Chanel", "Bob"), op("liso", "Longo liso", "Long straight"), op("cacheado", "Longo cacheado", "Long curly"),
    op("trancas", "Tranças", "Braids"), op("rabo", "Rabo de cavalo", "Ponytail"), op("coque", "Coque", "Bun"),
    op("lenco", "Lenço", "Headscarf")
  ],
  corCabelo: [
    op("preto", "Preto", "Black", "#241e1d"), op("castanho-escuro", "Castanho-escuro", "Dark brown", "#46362c"),
    op("castanho", "Castanho", "Brown", "#6b4a35"), op("castanho-claro", "Castanho-claro", "Light brown", "#8f6746"),
    op("loiro", "Loiro", "Blond", "#cfa261"), op("ruivo", "Ruivo", "Red", "#a24a28"),
    op("grisalho", "Grisalho", "Gray", "#8d8d90"), op("branco", "Branco", "White", "#dedbd5"),
    op("azul", "Azul", "Blue", "#3f6fb5"), op("rosa", "Rosa", "Pink", "#c9608f")
  ],
  corLenco: TECIDOS,
  olhos: [
    op("castanho-escuro", "Castanho-escuro", "Dark brown", "#33211a"), op("castanho", "Castanho", "Brown", "#6a4024"),
    op("mel", "Mel", "Hazel", "#9a6a2a"), op("verde", "Verde", "Green", "#4f8050"),
    op("azul", "Azul", "Blue", "#3d7bb0"), op("cinza", "Cinza", "Gray", "#74838d")
  ],
  sobrancelhas: [op("finas", "Finas", "Thin"), op("medias", "Médias", "Medium"), op("grossas", "Grossas", "Thick")],
  cilios: [op("discretos", "Discretos", "Subtle"), op("marcados", "Marcados", "Defined")],
  barba: [
    op("nenhuma", "Sem barba", "None"), op("rala", "Por fazer", "Stubble"), op("bigode", "Bigode", "Mustache"),
    op("cavanhaque", "Cavanhaque", "Goatee"), op("cheia", "Cheia", "Full beard")
  ],
  roupa: [
    op("moletom", "Moletom", "Hoodie"), op("camiseta", "Camiseta", "T-shirt"), op("camisa", "Camisa", "Shirt"),
    op("jaqueta", "Jaqueta", "Jacket"), op("jardineira", "Jardineira", "Overalls"), op("vestido", "Vestido", "Dress")
  ],
  corRoupa: TECIDOS,
  oculos: [op("nenhum", "Sem óculos", "None"), op("retangular", "Retangulares", "Rectangular"), op("redondo", "Redondos", "Round")],
  acessorio: [
    op("nenhum", "Nenhum", "None"), op("argolas", "Argolas", "Hoops"), op("fone", "Fone de ouvido", "Headphones"),
    op("aparelho", "Aparelho auditivo", "Hearing aid")
  ]
} satisfies Record<string, Opcao[]>;

export type Campo = keyof typeof CATALOGO;
export type Avatar = Record<Campo, string>;
export const CAMPOS = Object.keys(CATALOGO) as Campo[];

/** Quem ainda não montou o seu. */
export const PADRAO: Avatar = {
  corpo: "masculino", pele: "p3", cabelo: "curto", corCabelo: "castanho-escuro", corLenco: "roxo",
  olhos: "castanho-escuro", sobrancelhas: "medias", cilios: "discretos", barba: "nenhuma",
  roupa: "moletom", corRoupa: "verde", oculos: "nenhum", acessorio: "nenhum"
};

/** O que vem do servidor pode ser de outra versão: opção desconhecida vira a padrão. */
export function sanear(dado: unknown): Avatar {
  const d = (dado && typeof dado === "object" ? dado : {}) as Record<string, unknown>;
  return Object.fromEntries(
    CAMPOS.map((c) => [c, CATALOGO[c].some((o) => o.id === d[c]) ? d[c] : PADRAO[c]])
  ) as Avatar;
}

/** O que cada corpo traz no começo. Só troca o que ainda está como o outro corpo trouxe. */
const JEITO: Record<string, Partial<Avatar>> = {
  masculino: { cabelo: "curto", sobrancelhas: "medias", cilios: "discretos" },
  feminino: { cabelo: "liso", sobrancelhas: "finas", cilios: "marcados" }
};

export function escolher(avatar: Avatar, campo: Campo, id: string): Avatar {
  if (campo !== "corpo" || id === avatar.corpo) return { ...avatar, [campo]: id };
  const novo = { ...avatar, corpo: id };
  for (const [c, v] of Object.entries(JEITO[avatar.corpo]) as [Campo, string][]) {
    if (avatar[c] === v) novo[c] = JEITO[id][c] ?? v;
  }
  return novo;
}

/** Sorteia o estilo. Corpo e pele ficam: são da pessoa, não do estilo. */
export function sortear(avatar: Avatar, sorte: () => number = Math.random): Avatar {
  const novo = { ...avatar };
  for (const c of CAMPOS) {
    if (c === "corpo" || c === "pele") continue;
    const lista = CATALOGO[c];
    novo[c] = lista[Math.min(lista.length - 1, Math.floor(sorte() * lista.length))].id;
  }
  // Barba, óculos e acessório em todo sorteio viram fantasia: metade sai sem.
  for (const [c, sem] of [["barba", "nenhuma"], ["oculos", "nenhum"], ["acessorio", "nenhum"]] as [Campo, string][]) {
    if (sorte() < 0.5) novo[c] = sem;
  }
  return novo;
}

export const mesmoAvatar = (a: Avatar, b: Avatar) => CAMPOS.every((c) => a[c] === b[c]);

/** Mistura duas cores "#rrggbb". */
export function mistura(a: string, b: string, quanto: number): string {
  const n = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * quanto).toString(16).padStart(2, "0")).join("")}`;
}

/** 0 preto, 1 branco. */
export const clareza = (c: string) => [0.299, 0.587, 0.114].reduce((s, p, i) => s + (parseInt(c.slice(1 + i * 2, 3 + i * 2), 16) / 255) * p, 0);

const cor = (campo: Campo, id: string) => (CATALOGO[campo] as Opcao[]).find((o) => o.id === id)?.cor ?? "#888888";

export function visualDe(avatar: Avatar): Visual {
  const pele = cor("pele", avatar.pele);
  const cabelo = cor("corCabelo", avatar.corCabelo);
  // Cabelo pintado não pinta a sobrancelha nem a barba.
  const pelo = ["azul", "rosa"].includes(avatar.corCabelo) ? cor("corCabelo", "castanho-escuro") : cabelo;
  const tecido = cor("corRoupa", avatar.corRoupa);
  return {
    corpo: avatar.corpo, pele, // Em pele escura o lábio é rosado e mais claro que ela; o vermelho parecia batom.
    labio: clareza(pele) < 0.42 ? mistura(pele, "#cf8a84", 0.55) : mistura(pele, "#a8403c", 0.42), pelo, corCabelo: cabelo,
    olho: cor("olhos", avatar.olhos), cabelo: avatar.cabelo, corLenco: cor("corLenco", avatar.corLenco),
    sobrancelhas: avatar.sobrancelhas, cilios: avatar.cilios, barba: avatar.barba,
    oculos: avatar.oculos, acessorio: avatar.acessorio, roupa: avatar.roupa, corRoupa: tecido,
    corDetalhe: avatar.roupa === "jaqueta" || avatar.roupa === "jardineira" ? "#b87333" : avatar.corRoupa === "branco" ? "#8b9096" : "#f1eee4",
    // Peça de baixo: clara, a não ser que a de cima também seja.
    camiseta: avatar.corRoupa === "branco" ? "#8b9096" : "#f1e9d8"
  };
}

/* Onde o balão do guia fica em relação ao alvo. Conta pura, em px da janela. */
export interface Ret { x: number; y: number; w: number; h: number }
export interface Tam { w: number; h: number }
export type Lado = "direita" | "esquerda" | "abaixo" | "acima" | "solto";
export interface Lugar { x: number; y: number; lado: Lado; seta: number }

export const MARGEM = 12;
/** Distância entre o contorno do alvo e o balão (cabe a seta). */
export const VAO = 20;
/** A barra do topo é fixa: o alvo não pode parar embaixo dela. */
export const TOPO = 64;

const prende = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));
const cobre = (a: Ret, b: Ret) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** A parte do alvo que aparece na janela. */
const aVista = (r: Ret, v: Tam): Ret => {
  const x = prende(r.x, 0, v.w), y = prende(r.y, 0, v.h);
  return { x, y, w: Math.max(0, Math.min(r.x + r.w, v.w) - x), h: Math.max(0, Math.min(r.y + r.h, v.h) - y) };
};

export const ondeFica = (alvo: Ret | null, b: Tam, v: Tam, movel: boolean, prefere?: Exclude<Lado, "solto">): Lugar => {
  const embaixo = v.h - b.h - MARGEM;
  if (movel) {
    // Celular: folha no pé da tela, ou no alto se o alvo está embaixo. Alvo mais alto que o
    // espaço livre mostra o começo dele (o título), então o balão fica no pé.
    const x = (v.w - b.w) / 2;
    if (!alvo) return { x, y: embaixo, lado: "solto", seta: 0 };
    const tapa = (y: number) => cobre({ x, y, ...b }, alvo);
    const mostraComeco = alvo.h > embaixo - MARGEM - TOPO - MARGEM && alvo.y + 80 <= embaixo;
    return { x, y: !mostraComeco && tapa(embaixo) > tapa(MARGEM) ? MARGEM : embaixo, lado: "solto", seta: 0 };
  }
  const canto = { x: v.w - b.w - MARGEM * 2, y: embaixo - MARGEM, lado: "solto" as const, seta: 0 };
  if (!alvo) return canto;

  const r = aVista(alvo, v);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const x = prende(cx - b.w / 2, MARGEM, v.w - b.w - MARGEM);
  const y = prende(cy - b.h / 2, MARGEM, embaixo);
  const setaX = prende(cx - x, 24, b.w - 24), setaY = prende(cy - y, 24, b.h - 24);
  const opcoes: Record<Exclude<Lado, "solto">, Lugar & { cabe: boolean }> = {
    direita: { x: r.x + r.w + VAO, y, lado: "direita", seta: setaY, cabe: r.x + r.w + VAO + b.w <= v.w - MARGEM },
    esquerda: { x: r.x - VAO - b.w, y, lado: "esquerda", seta: setaY, cabe: r.x - VAO - b.w >= MARGEM },
    abaixo: { x, y: r.y + r.h + VAO, lado: "abaixo", seta: setaX, cabe: r.y + r.h + VAO <= embaixo },
    acima: { x, y: r.y - VAO - b.h, lado: "acima", seta: setaX, cabe: r.y - VAO - b.h >= MARGEM }
  };
  const ordem = r.w > v.w * 0.45
    ? (["abaixo", "acima", "direita", "esquerda"] as const)
    : (["direita", "esquerda", "abaixo", "acima"] as const);
  for (const lado of prefere ? [prefere, ...ordem] : ordem) {
    const { cabe, ...lugar } = opcoes[lado];
    if (cabe) return lugar;
  }
  // Alvo grande demais: o canto que menos tapa.
  const cantos = [canto.x, MARGEM * 2].flatMap((cx2) => [canto.y, TOPO + MARGEM].map((cy2) => ({ ...canto, x: cx2, y: cy2 })));
  return cantos.reduce((a, c) => (cobre({ ...c, ...b }, r) < cobre({ ...a, ...b }, r) ? c : a));
};

/** Quanto rolar (px; 0 = está bom) para o alvo e o balão caberem à vista. */
export const quantoRolar = (alvo: Ret, b: Tam, v: Tam, movel: boolean, rolado: number): number => {
  // Alvo da faixa do alto, com a página no começo: não há para onde rolar.
  if (rolado <= 0 && alvo.y >= 0 && alvo.y < TOPO + MARGEM && alvo.y + alvo.h <= v.h) return 0;
  const topo = TOPO + MARGEM;
  const fim = v.h - MARGEM - (movel ? b.h + MARGEM : 0);
  const livre = fim - topo;
  const inteiro = alvo.y >= topo && alvo.y + alvo.h <= fim;
  if (inteiro && (movel || ondeFica(alvo, b, v, movel).lado !== "solto")) return 0;
  const junto = movel || alvo.w <= v.w * 0.45 ? alvo.h : alvo.h + VAO + b.h;
  const alto = junto <= livre ? topo + (livre - junto) / 2 : alvo.h <= livre && movel ? topo + (livre - alvo.h) / 2 : topo;
  return Math.max(-rolado, Math.round(alvo.y - alto));
};

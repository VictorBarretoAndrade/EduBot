/*
Identidade "Relevo" — tema dos gráficos (Recharts).

As cores são os tokens (rgb(var(--x))), então os gráficos trocam de tema sozinhos.
Regra do guia: a Trilha marca o caminho, a meta e o que está abaixo dela; Basalto é
a série principal; Mata é "na meta". Eixos e rótulos em Geist Mono; a grade é linha
fina; cantos quase retos (2 px) nas barras.
*/
import { createElement, useEffect, useState } from "react";

export const C = {
  ink: "rgb(var(--ink))",
  muted: "rgb(var(--muted))",
  trail: "rgb(var(--trail))",
  trailText: "rgb(var(--trail-text))",
  mata: "rgb(var(--mata))",
  line: "rgb(var(--line))",
  lineStrong: "rgb(var(--line-strong))",
  surface: "rgb(var(--surface))",
  surface2: "rgb(var(--surface-2))",
  contourEm: "rgb(var(--contour-em))"
};

export const axisTick = { fontSize: 11, fill: C.muted, fontFamily: "var(--font-mono)" };
export const axisProps = { tick: axisTick, stroke: C.lineStrong, tickLine: false };
export const gridProps = { stroke: C.line, strokeDasharray: "0", vertical: false };
export const barRadius: [number, number, number, number] = [2, 2, 0, 0];

export const tooltipProps = {
  contentStyle: {
    background: C.surface,
    border: `1px solid ${C.line}`,
    borderRadius: 4,
    boxShadow: "0 12px 32px -16px rgb(0 0 0 / .25)",
    fontSize: 13,
    color: C.ink
  },
  labelStyle: { fontFamily: "var(--font-mono)", fontSize: 11, color: C.muted, textTransform: "uppercase" as const, letterSpacing: "0.06em" },
  itemStyle: { color: C.ink },
  cursor: { fill: C.surface2 }
};

/** Legenda própria: texto na cor do tema (não herda o fill da série) e marcador com
    borda, para que séries claras (surface-2) continuem visíveis em claro e escuro. */
const LegendContent = ({ payload }: { payload?: ReadonlyArray<{ value?: unknown; color?: string }> }) =>
  createElement(
    "ul",
    { style: { display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "4px 16px", margin: 0, padding: 0, listStyle: "none", fontFamily: "var(--font-mono)", fontSize: 11, color: C.ink } },
    (payload ?? []).map((p, i) =>
      createElement(
        "li",
        { key: i, style: { display: "inline-flex", alignItems: "center", gap: 6 } },
        createElement("span", { "aria-hidden": true, style: { width: 10, height: 10, background: p.color, border: `1px solid ${C.muted}`, borderRadius: 2, display: "inline-block" } }),
        String(p.value)
      )
    )
  );

export const legendProps = {
  content: createElement(LegendContent),
  wrapperStyle: { fontFamily: "var(--font-mono)", fontSize: 11, color: C.ink }
};

/** true em telas estreitas (reage ao redimensionar). */
export const useNarrow = (max = 520) => {
  const get = () => (typeof window !== "undefined" ? window.innerWidth <= max : false);
  const [narrow, setNarrow] = useState(get);
  useEffect(() => {
    const on = () => setNarrow(get());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [max]);
  return narrow;
};

/** Quebra o texto em até 2 linhas de `max` caracteres; o que sobra vira reticências. */
const wrap2 = (text: string, max: number): string[] => {
  if (text.length <= max) return [text];
  const words = text.split(/\s+/);
  let l1 = "";
  let i = 0;
  while (i < words.length && (l1 ? l1.length + 1 + words[i].length : words[i].length) <= max) {
    l1 = l1 ? `${l1} ${words[i]}` : words[i];
    i++;
  }
  if (!l1) { l1 = words[0].slice(0, max - 1) + "-"; words[0] = words[0].slice(max - 1); i = 0; }
  const rest = words.slice(i).join(" ");
  return [l1, rest.length > max ? `${rest.slice(0, max - 1)}…` : rest];
};

/** Eixo X de categorias: rótulo em até 2 linhas, nome completo em <title>; em telas
    estreitas usa fonte menor e deixa o Recharts pular rótulos (o tooltip mostra tudo). */
export const categoryAxis = (narrow: boolean, full?: Record<string, string>) => {
  const max = narrow ? 8 : 13;
  const Tick = ({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) => {
    const value = String(payload?.value ?? "");
    const lines = wrap2(value, max);
    return createElement(
      "g",
      { transform: `translate(${x},${y})` },
      createElement("title", null, full?.[value] ?? value),
      createElement(
        "text",
        { textAnchor: "middle", fill: C.muted, fontSize: narrow ? 10 : 11, fontFamily: "var(--font-mono)" },
        lines.map((ln, k) => createElement("tspan", { key: k, x: 0, dy: k === 0 ? 12 : 12 }, ln))
      )
    );
  };
  return {
    stroke: C.lineStrong,
    tickLine: false,
    tick: Tick as unknown as never,
    interval: (narrow ? "preserveStartEnd" : 0) as number | "preserveStartEnd",
    height: 44
  };
};

/** Linha da cota (meta do professor): tracejada em Trilha, com rótulo mono. */
export const cotaLineProps = (value: number, label: string) => ({
  y: value,
  stroke: C.trail,
  strokeDasharray: "6 5",
  strokeWidth: 1.6,
  label: { value: label, position: "insideTopRight" as const, fill: C.trailText, fontSize: 11, fontFamily: "var(--font-mono)" }
});

/*
Plano 6 (T7) — formatação dependente de idioma com a API Intl do navegador.
Substitui datas cruas ("2026-10-22"), toLocaleString("pt-BR") fixo, "dia(s)" e
o ordinal "1º" — que ficavam em português mesmo com o app em inglês.
*/
import { Lang } from "../i18n";

const locale = (lang: Lang) => (lang === "en" ? "en-US" : "pt-BR");

// Datas do backend vêm como "AAAA-MM-DD" (ou ISO completo). Só a data é
// interpretada como dia LOCAL — new Date("2026-10-22") seria meia-noite UTC e
// viraria o dia anterior no Brasil.
export const formatDate = (value: string | null | undefined, lang: Lang): string => {
  if (!value) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale(lang), { day: "numeric", month: "short", year: "numeric" });
};

/** Data de prazo: "sexta, 2 de janeiro" / "Friday, January 2". O ano só aparece se não for o atual. */
export const formatDia = (value: string, lang: Lang): string => {
  const [a, m, d] = value.split("-").map(Number);
  const date = new Date(a, m - 1, d);
  if (Number.isNaN(date.getTime())) return value;
  const outroAno = a !== new Date().getFullYear();
  return date
    .toLocaleDateString(locale(lang), { weekday: "long", day: "numeric", month: "long", ...(outroAno && { year: "numeric" }) })
    .replace("-feira", "");
};

/** Hoje no relógio de quem usa, como "AAAA-MM-DD" (toISOString viraria o dia à noite). */
export const hojeLocal = (): string => {
  const h = new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
};

export const formatNumber = (value: number, lang: Lang, digits = 0): string =>
  value.toLocaleString(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });

// plural(3, lang, ["dia", "dias"], ["day", "days"]) → "3 dias" / "3 days"
export const plural = (n: number, lang: Lang, pt: [string, string], en: [string, string]): string => {
  const forms = lang === "en" ? en : pt;
  const rule = new Intl.PluralRules(locale(lang)).select(n);
  return `${formatNumber(n, lang)} ${rule === "one" ? forms[0] : forms[1]}`;
};

const EN_ORDINAL: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };

export const ordinal = (n: number, lang: Lang): string =>
  lang === "en" ? `${n}${EN_ORDINAL[new Intl.PluralRules("en-US", { type: "ordinal" }).select(n)]}` : `${n}º`;

/** "3x + 1" e "a = b" não se partem no fim da linha: o sinal fica preso aos dois lados, em
 *  contas curtas. Sinal entre palavras ("Módulo 1 - Introdução") não muda. */
export const juntaConta = (texto: string): string => {
  const partes = texto.split(" ");
  const conta = (p: string | undefined) => p !== undefined && p.length <= 9 && (/[\d()|⟩√²³]/.test(p) || /^\p{L}['’]?[.,;:?)]?$/u.test(p));
  let saida = partes[0];
  let grudada = saida.length;
  for (let i = 1; i < partes.length; i++) {
    const sinal = (k: number) => /^[+\-−×÷·=<>≤≥≈→]$/.test(partes[k] ?? "") && conta(partes[k - 1]) && conta(partes[k + 1]);
    const gruda = (sinal(i) || sinal(i - 1)) && grudada + partes[i].length < 24;
    saida += (gruda ? "\u00a0" : " ") + partes[i];
    grudada = gruda ? grudada + 1 + partes[i].length : partes[i].length;
  }
  return saida;
};

/** Tempo gasto: "45 s", "12 min", "1 h 5 min". */
export const duracao = (segundos: number): string => {
  const s = Math.max(0, Math.round(segundos || 0));
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
};

/** Ponto de um vídeo: "4:07", "1:02:30". */
export const relogio = (segundos: number): string => {
  const s = Math.max(0, Math.round(segundos || 0));
  const dois = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${dois(Math.floor((s % 3600) / 60))}:${dois(s % 60)}` : `${Math.floor(s / 60)}:${dois(s % 60)}`;
};

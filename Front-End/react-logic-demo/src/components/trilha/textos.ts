/* Frases da trilha usadas em mais de uma tela. */
import type { Lang } from "../../i18n";
import { plural } from "../../services/format";
import type { Etapa, Trilha } from "./modelo";

type T = (pt: string, en: string) => string;

/** O botão diz exatamente o que abre. */
export const acaoDa = (e: Etapa, t: T): string => {
  if (e.tipo === "leitura") return e.p > 0 ? t("Continuar a leitura", "Keep reading") : t("Começar a leitura", "Start reading");
  if (e.tipo === "atividades") return t("Fazer as atividades", "Do the activities");
  return t("Fazer o quiz", "Take the quiz");
};

const faltaDa = (e: Etapa, t: T): string => {
  if (e.tipo === "leitura") return e.p > 0 ? t("terminar a leitura", "finish the reading") : t("fazer a leitura", "do the reading");
  if (e.tipo === "atividades") return t("fazer as atividades", "do the activities");
  return t("fazer o quiz", "take the quiz");
};

const junta = (itens: string[], t: T) =>
  itens.length < 2 ? (itens[0] ?? "") : `${itens.slice(0, -1).join(", ")} ${t("e", "and")} ${itens[itens.length - 1]}`;

/** "Falta terminar a leitura e fazer o quiz para chegar à próxima bandeira." */
export const oQueFalta = (trilha: Trilha, t: T): string => {
  if (!trilha.proxima) return "";
  const abertas = trilha.modulos[trilha.proxima.mod].etapas.filter((e) => e.p < 1);
  const noMeio = abertas.some((e) => e.tipo === "leitura" && e.p > 0);
  const inteiras = abertas
    .filter((e) => !(e.tipo === "leitura" && e.p > 0))
    .map((e) => (e.tipo === "leitura" ? t("a leitura", "the reading") : e.tipo === "atividades" ? t("as atividades", "the activities") : t("o quiz", "the quiz")));
  // Um verbo por grupo, para não repetir "fazer" a cada item.
  const partes = [
    noMeio ? t("terminar a leitura", "finish the reading") : "",
    inteiras.length ? `${t("fazer", "do")} ${junta(inteiras, t)}` : ""
  ].filter(Boolean);
  const lista = partes.join(inteiras.length > 1 ? ", " : t(" e ", " and "));
  const topo = trilha.proxima.mod === trilha.modulos.length - 1;
  return t(
    `Falta ${lista} para chegar ${topo ? "ao topo" : "à próxima bandeira"}.`,
    `You still need to ${lista} to reach the ${topo ? "top" : "next flag"}.`
  );
};

/** Situação em uma linha, embaixo do quadro da matéria. */
export const situacao = (trilha: Trilha, lang: Lang, t: T): string => {
  const total = plural(trilha.modulos.length, lang, ["módulo", "módulos"], ["module", "modules"]);
  const partes: string[] = [];
  if (!trilha.comecou) partes.push(t(`Ainda não começou, ${total}`, `Not started yet, ${total}`));
  else if (!trilha.proxima) partes.push(t("Topo alcançado", "Top reached"));
  else {
    const { mod, etapa } = trilha.proxima;
    const e = trilha.modulos[mod].etapas[etapa];
    const onde = t(`Módulo ${mod + 1} de ${trilha.modulos.length}`, `Module ${mod + 1} of ${trilha.modulos.length}`);
    partes.push(
      e.tipo === "leitura" && e.p > 0
        ? t(`${onde}, ${Math.round(e.p * 100)}% lido`, `${onde}, ${Math.round(e.p * 100)}% read`)
        : t(`${onde}, falta ${faltaDa(e, t)}`, `${onde}, next: ${faltaDa(e, t)}`)
    );
  }
  if (trilha.revisoes) partes.push(plural(trilha.revisoes, lang, ["revisão para hoje", "revisões para hoje"], ["review due today", "reviews due today"]));
  return partes.join(". ");
};

/* Frases da trilha usadas em mais de uma tela. */
import type { Lang } from "../../i18n";
import { plural } from "../../services/format";
import type { Etapa, TipoEtapa, Trilha } from "./modelo";
import { minutosAteABandeira } from "./rotaDados";

type T = (pt: string, en: string) => string;

/** O botão diz exatamente o que abre. */
export const acaoDa = (e: Etapa, t: T): string => {
  if (e.tipo === "leitura") return e.p > 0 ? t("Continuar a leitura", "Keep reading") : t("Começar a leitura", "Start reading");
  if (e.tipo === "atividades") return t("Fazer as atividades", "Do the activities");
  return t("Fazer o quiz", "Take the quiz");
};

const junta = (itens: string[], t: T) =>
  itens.length < 2 ? (itens[0] ?? "") : `${itens.slice(0, -1).join(", ")} ${t("e", "and")} ${itens[itens.length - 1]}`;

/** Os três passos de um módulo têm sempre estes nomes. */
export const nomeDaEtapa = (tipo: TipoEtapa, t: T): string =>
  tipo === "leitura" ? t("Leitura", "Reading") : tipo === "atividades" ? t("Atividades", "Activities") : "Quiz";

/** Situação de um passo, em poucas palavras. */
export const situacaoDaEtapa = (e: Etapa, t: T): string => {
  if (e.p >= 1) return e.tipo === "quiz" ? t("Feito", "Done") : e.tipo === "leitura" ? t("Feita", "Done") : t("Feitas", "Done");
  if (e.tipo === "leitura") return e.p > 0 ? t(`${Math.round(e.p * 100)}% lido`, `${Math.round(e.p * 100)}% read`) : t("A fazer", "To do");
  if (e.tipo === "atividades") return !e.feitas ? t("A fazer", "To do") : t(`${e.feitas} de ${e.total} feitas`, `${e.feitas} of ${e.total} done`);
  if (!e.travado) return t("A fazer", "To do");
  return e.minimo ? t(`Abre com ${e.minimo}% lido`, `Opens at ${e.minimo}% read`) : t("Abre com a leitura", "Opens after reading");
};

/** Quiz travado pela leitura mínima: o passo de agora é a leitura. */
export const passoDeAgora = (trilha: Trilha): { mod: number; etapa: Etapa } | null => {
  if (!trilha.proxima) return null;
  const { mod, etapa } = trilha.proxima;
  const etapas = trilha.modulos[mod].etapas;
  return { mod, etapa: etapas[etapa].travado ? etapas[0] : etapas[etapa] };
};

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

/** Situação em uma linha, embaixo do quadro da matéria: onde está e quanto falta. */
export const situacao = (trilha: Trilha, lang: Lang, t: T): string => {
  const total = trilha.modulos.length;
  const partes: string[] = [];
  if (!trilha.proxima) partes.push(t("Topo alcançado", "Top reached"));
  else {
    const { mod } = trilha.proxima;
    const min = minutosAteABandeira(trilha.modulos[mod]);
    const destino = mod === total - 1 ? t("o topo", "the top") : t("a próxima bandeira", "the next flag");
    partes.push(
      trilha.comecou
        ? t(`Módulo ${mod + 1} de ${total}`, `Module ${mod + 1} of ${total}`)
        : t(`Ainda não começou, ${plural(total, lang, ["módulo", "módulos"], ["module", "modules"])}`, `Not started, ${plural(total, lang, ["módulo", "módulos"], ["module", "modules"])}`)
    );
    partes.push(t(`Cerca de ${min} min até ${destino}`, `About ${min} min to ${destino}`));
  }
  if (trilha.revisoes) partes.push(plural(trilha.revisoes, lang, ["revisão para hoje", "revisões para hoje"], ["review due today", "reviews due today"]));
  return partes.join(". ");
};

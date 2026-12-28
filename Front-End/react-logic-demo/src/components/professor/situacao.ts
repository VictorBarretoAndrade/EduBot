/*
O que o professor lê sobre um aluno: a situação, o motivo em palavras e o próximo passo.

O risco (score, em_risco, principal) vem pronto do backend (services/risk.py) e não muda
aqui: `em_risco` é sempre "precisa de atenção". Para quem está abaixo do limiar, a tela
separa o que pede ação do que é rotina: qualquer aluno que não abriu o app hoje já soma
3 pontos de ausência, e "entrar em contato: 1 dia sem acessar" não ajuda ninguém.
*/
import type { TurmaStudent } from "../../services/api";
import type { Lang } from "../../i18n";
import { plural } from "../../services/format";

export type Situacao = "atencao" | "acompanhar" | "em_dia";
type T = (pt: string, en: string) => string;

/** Até 3 dias sem entrar é um fim de semana, não um sinal. */
const AUSENCIA_NORMAL = 3;
/** O menor sinal que pede ação vale 3 pontos: uma revisão vencida. */
const PESO_MINIMO = 3;
/** Metade do teto do sinal de erro (30): quase metade das respostas erradas. */
const MUITO_ERRO = 15;

/** Os sinais que valem a pena citar, do mais pesado ao mais leve. */
export const sinaisDe = (a: TurmaStudent): string[] => {
  if (!a.risco) return (a.taxa_erro ?? 0) > 0.5 ? ["erro_quiz"] : [];
  const { em_risco, componentes } = a.risco;
  return Object.entries(componentes)
    .filter(([motivo, peso]) => peso >= PESO_MINIMO && (em_risco || motivo !== "inatividade" || (a.dias_sem_acesso ?? 0) > AUSENCIA_NORMAL))
    .sort(([, x], [, y]) => y - x)
    .map(([motivo]) => motivo);
};

export const situacaoDe = (a: TurmaStudent, alertasAbertos = a.alertas_abertos): Situacao => {
  // Backend anterior à Fase 3 não manda `risco`: vale a regra antiga.
  if (a.risco ? a.risco.em_risco : (a.taxa_erro ?? 0) > 0.5) return "atencao";
  return sinaisDe(a).length > 0 || alertasAbertos > 0 ? "acompanhar" : "em_dia";
};

/** O risco soma os quizzes de todas as matérias; a taxa é só da que está aberta. Verdadeiro
    quando o professor precisa saber que os erros foram em outra. */
export const errouEmOutra = (a: TurmaStudent): boolean => (a.taxa_erro ?? 0) <= 0.3 && sinaisDe(a).includes("erro_quiz");

const sinalEmPalavras = (motivo: string, a: TurmaStudent, t: T, lang: Lang, materia?: string): string => {
  if (motivo === "inatividade")
    return a.dias_sem_acesso != null
      ? plural(a.dias_sem_acesso, lang, ["dia sem entrar", "dias sem entrar"], ["day away", "days away"])
      : t("sem acesso recente", "no recent access");
  if (motivo === "erro_quiz") {
    if (a.taxa_erro != null && !errouEmOutra(a)) return t(`${Math.round(a.taxa_erro * 100)}% de erro no quiz`, `${Math.round(a.taxa_erro * 100)}% of quiz answers wrong`);
    const muitos = (a.risco?.componentes.erro_quiz ?? 0) >= MUITO_ERRO;
    if (materia) return muitos ? t(`muitos erros no quiz de ${materia}`, `many mistakes in the ${materia} quiz`) : t(`erros no quiz de ${materia}`, `mistakes in the ${materia} quiz`);
    return muitos ? t("muitos erros no quiz de outra matéria", "many quiz mistakes in another course") : t("erros no quiz de outra matéria", "quiz mistakes in another course");
  }
  if (motivo === "dominio_caindo") return t("domínio em queda", "mastery dropping");
  if (motivo === "revisoes_vencidas")
    return plural(a.revisoes_vencidas ?? 0, lang, ["revisão vencida", "revisões vencidas"], ["overdue review", "overdue reviews"]);
  if (motivo === "consumo_baixo")
    return a.dias_sem_acesso == null ? t("ainda não começou a estudar", "hasn't started studying yet") : t("leu pouco do material", "has read little of the material");
  return motivo.replace(/_/g, " ");
};

/** O alerta das regras guarda o TÍTULO do aviso que o aluno recebeu ("Termine o que você
    começou"). Na tela do professor, a mesma coisa é dita sobre o aluno. */
const TITULO_PARA_PROFESSOR: Record<string, string> = {
  "Plano de retomada dos estudos": "Precisa retomar os estudos",
  "Plan to get back on track": "Needs to get back on track",
  "Comece pelo essencial": "Viu pouco do material",
  "Start with the essentials": "Has seen little of the material",
  "Revisão com explicação alternativa": "Precisa de outra explicação",
  "Review with an alternative explanation": "Needs another explanation",
  "Termine o que você começou": "Começou e não terminou as atividades",
  "Finish what you started": "Started activities but didn't finish",
  "Desafio avançado desbloqueado": "Pronto para um desafio",
  "Advanced challenge unlocked": "Ready for a challenge",
  "Próximos passos no seu formato favorito": "Pode seguir para o próximo passo",
  "Next steps in your favorite format": "Ready for the next step"
};
export const paraProfessor = (texto: string): string => TITULO_PARA_PROFESSOR[texto] ?? texto;

export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a, b e c" ("a, b, and c" em inglês americano). */
export const enumera = (itens: string[], t: T): string =>
  itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")}${itens.length > 2 ? t(" e", ", and") : t(" e", " and")} ${itens[itens.length - 1]}`;

/** Cola o número à palavra seguinte: "2" não fica sozinho no fim da linha. */
export const semQuebra = (s: string) => s.replace(/(\d+%?) (?=\S)/g, "$1\u00a0");

/** `materia` = onde estão os erros de quiz, quando não é na matéria aberta. */
export const motivoDe = (a: TurmaStudent, alertasAbertos: number, t: T, lang: Lang, materia?: string): string => {
  const sinais = sinaisDe(a).slice(0, 3).map((m) => sinalEmPalavras(m, a, t, lang, materia));
  if (!sinais.length && alertasAbertos > 0) return plural(alertasAbertos, lang, ["alerta aberto", "alertas abertos"], ["open alert", "open alerts"]);
  return maiuscula(semQuebra(enumera(sinais, t)));
};

/** Só o que o professor faz; o porquê já está no motivo. */
export const proximoPassoDe = (a: TurmaStudent, t: T): string => {
  const sinais = sinaisDe(a);
  const principal = a.risco?.principal && sinais.includes(a.risco.principal) ? a.risco.principal : sinais[0];
  if (principal === "inatividade") return t("Mandar uma mensagem", "Send a message");
  if (principal === "erro_quiz") return t("Conversar sobre os erros", "Talk through the mistakes");
  if (principal === "dominio_caindo") return t("Propor uma revisão", "Suggest a review");
  if (principal === "revisoes_vencidas") return t("Lembrar das revisões", "Remind them about reviews");
  if (principal === "consumo_baixo")
    return a.dias_sem_acesso == null ? t("Chamar para começar", "Invite them to start") : t("Combinar uma meta de leitura", "Agree on a reading goal");
  return t("Ver o alerta aberto", "Check the open alert");
};

const NOME_ACAO: Record<string, [string, string]> = {
  mensagem: ["Mensagem enviada", "Message sent"],
  conversa: ["Conversa registrada", "Conversation logged"],
  outro: ["Anotação", "Note"],
  alerta_tratado: ["Alerta tratado", "Alert handled"],
  recado_aprovado: ["Recado da Learnia aprovado", "Learnia message approved"],
  recado_recusado: ["Recado da Learnia recusado, nada foi enviado", "Learnia message declined, nothing was sent"],
  senha_redefinida: ["Senha temporária gerada", "Temporary password created"]
};
/** Nome do que a equipe fez com o aluno (tipos de services/student_actions.py). */
export const nomeDaAcao = (tipo: string, t: T): string => (NOME_ACAO[tipo] ? t(...NOME_ACAO[tipo]) : tipo.replace(/_/g, " "));

const NOME_SINAL: Record<string, [string, string]> = {
  inatividade: ["ausência", "time away"],
  erro_quiz: ["erros no quiz", "quiz mistakes"],
  dominio_caindo: ["domínio em queda", "dropping mastery"],
  revisoes_vencidas: ["revisões vencidas", "overdue reviews"],
  consumo_baixo: ["pouca leitura", "little reading"]
};
/** Teto de cada sinal (services/risk.py). */
const TETO_SINAL: Record<string, number> = { inatividade: 30, erro_quiz: 30, dominio_caindo: 25, revisoes_vencidas: 15, consumo_baixo: 15 };
/** Os sinais do score com pontos e teto, do mais pesado ao mais leve, para a ficha do aluno. */
export const partesDoRisco = (a: TurmaStudent, t: T): { nome: string; pontos: number; teto?: number }[] =>
  Object.entries(a.risco?.componentes ?? {})
    .filter(([, pontos]) => pontos > 0)
    .sort(([, x], [, y]) => y - x)
    .map(([m, pontos]) => ({ nome: maiuscula(NOME_SINAL[m] ? t(...NOME_SINAL[m]) : m.replace(/_/g, " ")), pontos, teto: TETO_SINAL[m] }));

/** A composição inteira do score, para o professor auditar (dica ao passar o mouse). */
export const riscoEmDetalhe = (a: TurmaStudent, t: T): string | undefined => {
  if (!a.risco) return undefined;
  const partes = Object.entries(a.risco.componentes)
    .sort(([, x], [, y]) => y - x)
    .map(([m, peso]) => `${NOME_SINAL[m] ? t(...NOME_SINAL[m]) : m} ${peso.toLocaleString(t("pt-BR", "en-US"), { maximumFractionDigits: 1 })}`);
  return partes.length ? `${t("Risco", "Risk")} ${a.risco.score}/100: ${partes.join(", ")}` : undefined;
};

/** Último acesso em palavras: "entrou hoje", "entrou ontem", "entrou há 4 dias". */
export const ultimoAcesso = (dias: number | null, t: T): string => {
  if (dias == null) return t("ainda não entrou", "hasn't signed in yet");
  if (dias <= 0) return t("entrou hoje", "active today");
  if (dias === 1) return t("entrou ontem", "active yesterday");
  return t(`entrou há ${dias} dias`, `active ${dias} days ago`);
};

/** "Visitante (aluno de teste)": o que está entre parênteses explica, não é nome. */
const palavras = (nome: string) => (nome.replace(/\s*\([^)]*\)/g, "").trim() || nome.trim()).split(/\s+/).filter(Boolean);

/** Primeiro e último nome, onde o espaço é curto. Nomes que ficariam iguais seguem inteiros. */
export const nomesCurtos = (alunos: { student_id: number; nome: string }[]): Map<number, string> => {
  const curto = (nome: string) => {
    const p = palavras(nome);
    return p.length > 2 ? `${p[0]} ${p[p.length - 1]}` : p.join(" ");
  };
  const vezes = new Map<string, number>();
  alunos.forEach((a) => vezes.set(curto(a.nome), (vezes.get(curto(a.nome)) ?? 0) + 1));
  return new Map(alunos.map((a) => [a.student_id, vezes.get(curto(a.nome)) === 1 ? curto(a.nome) : a.nome]));
};

export const iniciais = (nome: string): string => {
  const p = palavras(nome);
  if (!p.length) return "?";
  return (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[p.length - 1][0]).toUpperCase();
};

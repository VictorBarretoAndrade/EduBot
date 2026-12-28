/*
Sessão de rastreio: os TOTAIS acumulados desde que a página abriu, por alvo (um vídeo, a
leitura de um módulo, uma seção). O servidor recebe sempre o total e soma só a diferença
(Back-End/edubot/services/rastreio.py), então reenviar não duplica e um envio perdido é
coberto pelo seguinte.

Os totais moram aqui, e não nos componentes, porque só podem crescer dentro da mesma
sessão: sair do vídeo e voltar não pode recomeçar do zero. Depois de 30 minutos sem uso (o
corte usual de sessão de estudo) ou de trocar de aluno, começa outra sessão.
*/
import { getSession } from "./api";
import { novoId } from "./ids";

const PAUSA_MAX_MS = 30 * 60_000;

/** O aluno clicou em Sair: quem mede envia agora, enquanto ainda há de quem é o tempo. */
export const SAINDO = "edubot:saindo";

export interface Totais {
  ativos: number;
  fundo: number;
  visitas: number;
}

let id = novoId();
let aluno: number | null = null;
let usadaEm = 0;
let totais = new Map<string, Totais>();
let guardados = new Map<string, unknown>();

/** Sessão atual. `uso` = o aluno está estudando agora (renova o prazo). */
function atual(uso: boolean): string {
  const quem = getSession()?.student_id ?? null;
  const agora = Date.now();
  if (quem !== aluno || (uso && usadaEm && agora - usadaEm > PAUSA_MAX_MS)) {
    id = novoId();
    totais = new Map();
    if (quem !== aluno) guardados = new Map();
    aluno = quem;
    usadaEm = 0;
  }
  if (uso) usadaEm = agora;
  return id;
}

export function soma(alvo: string, parte: Partial<Totais>) {
  atual(true);
  const t = totais.get(alvo) ?? { ativos: 0, fundo: 0, visitas: 0 };
  t.ativos += parte.ativos ?? 0;
  t.fundo += parte.fundo ?? 0;
  t.visitas += parte.visitas ?? 0;
  totais.set(alvo, t);
}

/** Total do alvo nesta sessão, em segundos inteiros. */
export function total(alvo: string): Totais {
  atual(false);
  const t = totais.get(alvo);
  return { ativos: Math.floor(t?.ativos ?? 0), fundo: Math.floor(t?.fundo ?? 0), visitas: t?.visitas ?? 0 };
}

/*
O que já foi visto (trechos do vídeo, faixas do texto) enquanto a página está aberta. O envio
seguinte substitui o anterior na caixa de saída: sem rede, sair do vídeo e voltar partiria do
que o servidor tinha e apagaria o trecho ainda não entregue.
*/
export const guarda = (alvo: string, valor: unknown) => {
  atual(false);
  guardados.set(alvo, valor);
};
export const guardado = <T>(alvo: string): T | undefined => {
  atual(false);
  return guardados.get(alvo) as T | undefined;
};

export const idDaSessao = () => atual(false);

/*
Vídeo tocando na frente do aluno. A leitura consulta isto: enquanto o vídeo toca, o tempo é
do vídeo (senão os mesmos minutos contariam duas vezes) e ficar sem mexer no mouse não é
ausência.
*/
const tocando = new Map<object, "video" | "audio">();
export const marcaMidia = (dono: object, tipo: "video" | "audio", toca: boolean) => {
  if (toca) tocando.set(dono, tipo);
  else tocando.delete(dono);
};
export const temVideoTocando = () => [...tocando.values()].includes("video");
/** Dá para ler ouvindo um podcast: os dois tempos valem, mas o minuto é um só. */
export const temAudioTocando = () => [...tocando.values()].includes("audio");

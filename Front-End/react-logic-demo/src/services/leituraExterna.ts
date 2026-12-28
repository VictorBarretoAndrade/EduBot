/*
Leitura num site de fora (Khan Academy, IBM...). Lá dentro nada é medido; o que dá para saber
é por quanto tempo o aluno esteve fora daqui depois de abrir o link. Esse tempo é estimativa e
vai como tempo "de fundo", nunca como tempo ativo. Antes, o clique no link já marcava 100%.
*/
import { getSession } from "./api";
import { envia } from "./envios";
import { track } from "./events";
import { idDaSessao, soma, total } from "./sessaoRastreio";

/** Menos que isto é abrir e fechar. */
const MINIMO_S = 30;
/** Mais que isto fora provavelmente já é outra coisa. */
const MAXIMO_S = 30 * 60;

/** Clicar duas vezes no link não pode medir a mesma saída duas vezes. */
const esperando = new Map<number, () => void>();

/** Chame no clique do link. `aoVoltar(lida)` roda quando o aluno volta a esta aba. */
export function abriuLeitura(recursoId: number, aoVoltar: (lida: boolean) => void) {
  track("opened", "resource", recursoId, { externa: true });
  esperando.get(recursoId)?.();
  const aluno = getSession()?.student_id;
  let saiuEm: number | null = null;
  const saiu = () => {
    if (saiuEm === null) saiuEm = Date.now();
  };
  // Clicar num vídeo do YouTube desta página também tira o foco da janela, sem sair daqui.
  const perdeuFoco = () => {
    const quando = Date.now();
    window.setTimeout(() => {
      if (saiuEm === null && esperando.get(recursoId) === limpa && document.activeElement?.tagName !== "IFRAME") saiuEm = quando;
    }, 0);
  };
  const voltou = () => {
    if (saiuEm === null || document.visibilityState === "hidden") return;
    const fora = (Date.now() - saiuEm) / 1000;
    limpa();
    if (getSession()?.student_id !== aluno) return; // outra pessoa entrou neste computador
    const lida = fora >= MINIMO_S;
    const alvo = `recurso:${recursoId}`;
    soma(alvo, { fundo: Math.min(fora, MAXIMO_S) });
    const sessao = idDaSessao();
    envia(`${sessao}|${alvo}|externa`, "/progress/resource", {
      resource_id: recursoId, session_id: sessao, background_total: total(alvo).fundo,
      ...(lida ? { perc_consumed: 100, completed: true } : {})
    }).then(() => aoVoltar(lida), () => aoVoltar(lida));
  };
  const visibilidade = () => (document.visibilityState === "hidden" ? saiu() : voltou());
  const limpa = () => {
    esperando.delete(recursoId);
    window.removeEventListener("blur", perdeuFoco);
    window.removeEventListener("focus", voltou);
    document.removeEventListener("visibilitychange", visibilidade);
  };
  // `blur` cobre o link aberto em outra janela, com esta ainda à vista.
  window.addEventListener("blur", perdeuFoco);
  window.addEventListener("focus", voltou);
  document.addEventListener("visibilitychange", visibilidade);
  esperando.set(recursoId, limpa);
}

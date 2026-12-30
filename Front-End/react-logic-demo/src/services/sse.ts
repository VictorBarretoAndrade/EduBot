/* Leitura de eventos do servidor (SSE) a partir de um fetch com POST, que o EventSource não faz. */
export interface EventoSse { evento: string; dados: string }

/** Junta pedaços de rede em eventos completos. Cada resposta usa o seu. */
export function leitorSse() {
  let sobra = "";
  return (pedaco: string): EventoSse[] => {
    // Um "\r" no fim pode ser metade de um "\r\n": espera o próximo pedaço.
    const tudo = sobra + pedaco;
    const corte = tudo.endsWith("\r") ? tudo.length - 1 : tudo.length;
    const blocos = tudo.slice(0, corte).replace(/\r\n?/g, "\n").split("\n\n");
    sobra = (blocos.pop() ?? "") + tudo.slice(corte);
    return blocos.flatMap((bloco) => {
      let evento = "message";
      const dados: string[] = [];
      for (const linha of bloco.split("\n")) {
        if (linha.startsWith("event:")) evento = linha.slice(6).trim();
        else if (linha.startsWith("data:")) dados.push(linha.slice(5).replace(/^ /, ""));
      }
      return dados.length ? [{ evento, dados: dados.join("\n") }] : [];
    });
  };
}

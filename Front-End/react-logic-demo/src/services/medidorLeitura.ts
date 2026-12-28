/*
Regras da medição de leitura, sem DOM nem relógio (testadas em tests/medidorLeitura.test.ts).
*/
export const FAIXAS = 100;

/** Menos que isto por tela cheia de texto é passar os olhos. Quem lê leva bem mais. */
const MINIMO_DA_TELA_S = 20;
const MINIMO_DA_FAIXA_S = 2;

/**
 * Soma `dt` segundos às faixas de 1% que estão na tela e marca as que já ficaram o bastante.
 * `topo`/`base`: o que a tela mostra, de 0 a 1 da altura do texto (passa disso nas pontas).
 *
 * O mínimo cai com o tamanho do texto: numa página que cabe na tela são 20 s, e num texto de
 * cinco telas, 4 s em cada uma. Dentro da tela, o alto conta antes do pé, como na leitura.
 */
export function marcaFaixas(faixas: boolean[], tempos: number[], topo: number, base: number, dt: number): boolean {
  const de = Math.max(0, topo);
  const ate = Math.min(1, base);
  if (ate <= de) return false;
  const minimo = MINIMO_DA_TELA_S * Math.min(1, base - topo);
  let mudou = false;
  // Uma faixa conta quando o MEIO dela está na tela: assim a borda não soma pela metade.
  for (let i = 0; i < FAIXAS; i += 1) {
    const meio = (i + 0.5) / FAIXAS;
    if (faixas[i] || meio < de || meio > ate) continue;
    tempos[i] += dt;
    if (tempos[i] >= Math.max(MINIMO_DA_FAIXA_S, (minimo * (meio - de)) / (ate - de))) {
      faixas[i] = true;
      mudou = true;
    }
  }
  return mudou;
}

export interface NaTela {
  id: string;
  /** Altura da parte que está na tela e altura inteira, em px. */
  visivel: number;
  altura: number;
}

/**
 * Divide um intervalo entre as seções na tela, pela área que cada uma ocupa.
 * Exigir "metade da seção visível" zerava toda seção mais alta que duas telas (qualquer uma,
 * no celular). Aqui basta ocupar um décimo da tela, ou estar inteira.
 */
export function repartePorSecao(secoes: NaTela[], tela: number): { id: string; parte: number }[] {
  const contam = secoes.filter((s) => s.visivel > 0 && (s.visivel >= tela * 0.1 || s.visivel >= s.altura * 0.9));
  const soma = contam.reduce((n, s) => n + s.visivel, 0);
  return soma > 0 ? contam.map((s) => ({ id: s.id, parte: s.visivel / soma })) : [];
}

export const contaPalavras = (texto: string) => texto.split(/\s+/).filter((p) => /[\p{L}\p{N}]/u.test(p)).length;

/*
Da frase escrita para o movimento da boca, sem arquivo de áudio.

A voz do navegador não entrega o som para análise. O que dá para saber é o texto e, em parte
das vozes, o instante em que cada palavra começa. Aqui cada letra (ou dígrafo) vira um visema
com duração aproximada; quem toca a fala acerta o relógio a cada palavra (useFala.ts).
Os nomes dos visemas são os da Amazon Polly, para a voz paga usar a mesma tabela de bocas.
*/
export interface MomentoDaBoca {
  /** Instante em ms, contado do começo da frase, na velocidade de referência. */
  t: number;
  visema: string;
  /** Posição da letra na frase: é por ela que o relógio é acertado. */
  i: number;
}

export interface FalaEstimada {
  boca: MomentoDaBoca[];
  duracao: number;
}

const VOGAL = 88;
const CONSOANTE = 58;

const DIGRAFOS: Record<"pt" | "en", Record<string, string>> = {
  pt: { ch: "S", lh: "t", nh: "J", rr: "k", ss: "s", qu: "k", gu: "k", "ão": "O", "õe": "o" },
  en: { th: "T", sh: "S", ch: "S", ph: "f", ck: "k", ee: "i", oo: "u", ou: "O", ow: "O", ng: "k", wh: "u" }
};

const LETRAS: Record<string, string> = {
  a: "a", á: "a", à: "a", â: "a", ã: "a", e: "e", é: "E", ê: "e", i: "i", í: "i", y: "i",
  o: "o", ó: "O", ô: "o", õ: "o", u: "u", ú: "u", ü: "u", w: "u",
  b: "p", p: "p", m: "p", f: "f", v: "f", t: "t", d: "t", n: "t", l: "t",
  s: "s", z: "s", c: "k", ç: "s", x: "S", j: "S", g: "k", k: "k", q: "k", r: "r"
};

const VOGAIS = new Set(["a", "e", "E", "i", "o", "O", "u", "@"]);
const PAUSA: Record<string, number> = { ",": 170, ";": 220, ":": 220, ".": 320, "!": 320, "?": 320, "…": 380, "–": 160, "—": 160 };
/** Um número falado dura bem mais que os algarismos escritos ("80" vira "oitenta"). */
const ALGARISMO = ["e", "t", "a"];

export function estimarFala(frase: string, lang: "pt" | "en" = "pt"): FalaEstimada {
  const texto = frase.toLowerCase();
  const boca: MomentoDaBoca[] = [];
  let t = 0;
  const poe = (visema: string, i: number, dura: number) => {
    // Visema repetido só estica o anterior: a boca não "treme" em letras seguidas iguais.
    if (boca[boca.length - 1]?.visema !== visema) boca.push({ t, visema, i });
    t += dura;
  };
  for (let i = 0; i < texto.length; i++) {
    const dupla = texto.slice(i, i + 2);
    const digrafo = dupla.length === 2 ? DIGRAFOS[lang][dupla] : undefined;
    if (digrafo) {
      poe(digrafo, i, VOGAIS.has(digrafo) ? VOGAL : CONSOANTE);
      i++;
      continue;
    }
    const letra = texto[i];
    if (lang === "pt" && letra === "h") continue; // "hora": h mudo
    if (/\d/.test(letra)) {
      ALGARISMO.forEach((v) => poe(v, i, VOGAL));
      continue;
    }
    const visema = letra === "h" ? "@" : LETRAS[letra];
    if (visema) {
      // "ce", "ci": som de s.
      const suave = letra === "c" && /[eiéêí]/.test(texto[i + 1] ?? "");
      poe(suave ? "s" : visema, i, VOGAIS.has(visema) ? VOGAL : CONSOANTE);
    } else if (PAUSA[letra]) {
      poe("sil", i, PAUSA[letra]);
    } else if (letra === " ") {
      t += 22;
    }
  }
  boca.push({ t, visema: "sil", i: texto.length });
  return { boca, duracao: t };
}

/** Momento em vigor no instante `t` (busca binária: roda a cada quadro). */
function momentoEm(boca: MomentoDaBoca[], t: number): MomentoDaBoca | undefined {
  let a = 0;
  let b = boca.length - 1;
  if (b < 0 || t < boca[0].t) return undefined;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (boca[m].t <= t) a = m;
    else b = m - 1;
  }
  return boca[a];
}
export const visemaEm = (boca: MomentoDaBoca[], t: number): string => momentoEm(boca, t)?.visema ?? "sil";
/** Posição no texto da letra que está sendo dita no instante `t`. */
export const letraEm = (boca: MomentoDaBoca[], t: number): number => momentoEm(boca, t)?.i ?? 0;

/** Instante em que a letra `i` é dita. */
export function instanteDaLetra(boca: MomentoDaBoca[], i: number): number {
  for (const m of boca) if (m.i >= i) return m.t;
  return boca.length ? boca[boca.length - 1].t : 0;
}

const ABREVIACAO = /(?:^|[\s(])(?:prof|profa|dr|dra|sr|sra|ex|etc|vs|mr|mrs|ms|e\.g|i\.e|p\.ex)\.$/i;

/** "1." sozinho é o número de um passo, não uma frase. */
const SO_NUMERO = /^\d{1,2}\.$/;

/**
 * Tira do texto que está chegando as frases já completas. `resto` é o que ainda pode
 * crescer. Frase só fecha com espaço e começo de outra: "3.5" e "Prof. Sanval" ficam inteiros.
 */
export function separarFrases(texto: string, acabou = false): { frases: string[]; resto: string } {
  const frases: string[] = [];
  const fim = /([.!?…]+["”’)]*)\s+(?=["“‘(¿¡]?[\p{Lu}\d])|\n+/gu;
  let comeco = 0;
  for (let m = fim.exec(texto); m; m = fim.exec(texto)) {
    const corte = m.index + (m[1]?.length ?? 0);
    const frase = texto.slice(comeco, corte).trim();
    if (m[1] && (ABREVIACAO.test(frase) || SO_NUMERO.test(frase))) continue;
    if (frase) frases.push(frase);
    comeco = m.index + m[0].length;
  }
  let resto = texto.slice(comeco);
  if (acabou) {
    if (resto.trim()) frases.push(resto.trim());
    resto = "";
  }
  return { frases, resto };
}

/** Tira a marcação de texto sem mexer em conta e código: "2*3", "p > 0" e "log_2" ficam. */
export function limparParaVoz(texto: string): string {
  return texto
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s*(?:#{1,6}|>|[-•*])\s+/gm, "")
    .replace(/(^|[\s(“"])\*\*(\S(?:.*?\S)?)\*\*(?=$|[\s).,;:!?”"])/gm, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(^|[\s(“"])([*_])([^\s*_](?:[^*_\n]*[^\s*_])?)\2(?=$|[\s).,;:!?”"])/g, "$1$3")
    .replace(/\|([^|⟩\s]{1,8})⟩/g, "ket $1") // |0⟩ se lê "ket 0"
    .replace(/\s+/g, " ")
    .trim();
}

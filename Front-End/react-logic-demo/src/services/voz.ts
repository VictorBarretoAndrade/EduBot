/* Escolha da voz do navegador: idioma certo primeiro, depois timbre, depois qualidade. */
const BOAS = ["natural", "neural", "online", "enhanced", "premium", "google"];
const TIMBRE = {
  masculina: ["antonio", "antônio", "daniel", "thiago", "ricardo", "felipe", "julio", "júlio", "donato", "fabio", "fábio", "humberto", "nicolau", "valerio", "valério", "guy", "andrew", "brian", "christopher", "eric", "roger", "david", "mark", "alex", "male"],
  feminina: ["francisca", "luciana", "maria", "camila", "vitoria", "vitória", "thalita", "leticia", "letícia", "aria", "jenny", "michelle", "samantha", "zira", "female"]
};

export function escolherVoz(
  vozes: SpeechSynthesisVoice[], lang: "pt" | "en", timbre: keyof typeof TIMBRE
): SpeechSynthesisVoice | undefined {
  const regiao = lang === "en" ? "en-us" : "pt-br";
  const nota = (v: SpeechSynthesisVoice) => {
    const cod = v.lang.toLowerCase().replace("_", "-");
    if (!cod.startsWith(lang)) return -1;
    const palavras = v.name.toLowerCase().split(/[^\p{L}]+/u);
    return (cod === regiao ? 100 : 0)
      + (palavras.some((p) => TIMBRE[timbre].includes(p)) ? 40 : 0)
      + (palavras.some((p) => BOAS.includes(p)) ? 10 : 0);
  };
  // Sem voz no idioma, quem decide é o navegador, pelo `lang` da fala.
  return vozes.map((v) => ({ v, n: nota(v) })).filter((x) => x.n >= 0).sort((a, b) => b.n - a.n)[0]?.v;
}

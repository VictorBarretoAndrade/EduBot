/*
Fórmula em LaTeX desenhada com MathML, que os navegadores já sabem mostrar: sem biblioteca.
Cobre o que aparece em aula de graduação (frações, raízes, expoentes, limites, somas,
integrais, letras gregas, matrizes). Se houver um comando fora da lista, mostra o texto
original em vez de uma fórmula errada.
*/
import { Fragment, ReactNode, createElement, useMemo } from "react";
import { useT } from "../../i18n";

const LETRAS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ",
  phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", infty: "∞", partial: "∂", nabla: "∇", hbar: "ℏ", ell: "ℓ", emptyset: "∅", varnothing: "∅"
};
const SINAIS: Record<string, string> = {
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", ast: "∗", circ: "∘", otimes: "⊗", oplus: "⊕", le: "≤", leq: "≤", ge: "≥", geq: "≥",
  ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼", propto: "∝", ll: "≪", gg: "≫", to: "→", rightarrow: "→", leftarrow: "←",
  Rightarrow: "⇒", Leftarrow: "⇐", implies: "⟹", iff: "⟺", Leftrightarrow: "⇔", leftrightarrow: "↔", mapsto: "↦", in: "∈", notin: "∉",
  subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩", setminus: "∖", forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨", wedge: "∧",
  vee: "∨", ldots: "…", dots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱", langle: "⟨", rangle: "⟩", lvert: "|", rvert: "|", lVert: "‖",
  rVert: "‖", mid: "|", vert: "|", Vert: "‖", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", prime: "′", colon: ":", perp: "⊥",
  parallel: "∥", angle: "∠", therefore: "∴", degree: "°", quad: "\u2003", qquad: "\u2003\u2003"
};
const GRANDES: Record<string, string> = { sum: "∑", prod: "∏", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂" };
const FUNCOES = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "sen", "tg", "log", "ln", "exp", "det", "dim", "ker", "arg", "deg", "gcd", "mod"]);
/** Os que levam o índice embaixo, e não ao lado. */
const LIMITES = new Set(["lim", "limsup", "liminf", "max", "min", "sup", "inf", "Pr"]);
const ACENTOS: Record<string, string> = { hat: "^", widehat: "^", bar: "¯", overline: "¯", vec: "→", overrightarrow: "→", dot: "˙", ddot: "¨", tilde: "~", widetilde: "~" };
const TEXTOS = new Set(["text", "textrm", "textbf", "textit", "mathrm", "operatorname", "mbox"]);
const VARIANTES = new Set(["mathbf", "boldsymbol", "mathbb", "mathcal", "mathit"]);
const DUPLAS: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ" };
/** "|0⟩" e "|x|": a barra não cresce nem se afasta do que ela cerca. */
const BARRA = { stretchy: "false", lspace: "0", rspace: "0" };
const TAMANHOS = new Set(["big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "displaystyle", "textstyle", "limits", "nolimits"]);
const CERCAS: Record<string, [string, string]> = { pmatrix: ["(", ")"], bmatrix: ["[", "]"], vmatrix: ["|", "|"], Bmatrix: ["{", "}"], cases: ["{", ""], matrix: ["", ""], aligned: ["", ""], align: ["", ""], "align*": ["", ""], array: ["", ""] };

const no = (tag: string, props: Record<string, unknown> | null, ...filhos: ReactNode[]) => createElement(tag, props, ...filhos);
const linha = (itens: ReactNode[]) => (itens.length === 1 ? itens[0] : no("mrow", null, ...itens.map((x, i) => <Fragment key={i}>{x}</Fragment>)));

class Leitor {
  private i = 0;
  constructor(private readonly t: string[]) {}

  private espia = () => this.t[this.i];
  private pega = () => this.t[this.i++];

  tudo(): ReactNode {
    const r = this.ate(() => false);
    if (this.i < this.t.length) throw new Error("sobrou");
    return r;
  }

  private ate(para: (tok: string) => boolean): ReactNode {
    const itens: ReactNode[] = [];
    for (;;) {
      this.pulaEspaco();
      if (this.i >= this.t.length || para(this.espia())) break;
      const nome = this.espia().slice(1);
      const [corpo, embaixo] = this.atomo();
      if (corpo !== null) itens.push(this.indices(corpo, embaixo));
      // "sen x" tem um respiro depois do nome; "sen(x)", não.
      if (FUNCOES.has(nome) && this.espia() !== "(") itens.push(no("mspace", { width: "0.17em" }));
    }
    return linha(itens);
  }

  /** Expoente e índice; em soma e limite eles vão em cima e embaixo. */
  private indices(corpo: ReactNode, embaixo: boolean): ReactNode {
    let sub: ReactNode;
    let sup: ReactNode;
    for (let linhas = 0; ; ) {
      const tok = this.espia();
      if (tok === "\\limits" || tok === "\\nolimits") this.pega();
      else if (tok === "_") { this.pega(); sub = this.argumento(); }
      else if (tok === "^") { this.pega(); sup = this.argumento(); }
      else if (tok === "'") { this.pega(); linhas++; sup = no("mo", null, "′".repeat(linhas)); }
      else break;
    }
    if (sub === undefined && sup === undefined) return corpo;
    if (sup === undefined) return no(embaixo ? "munder" : "msub", null, corpo, sub);
    if (sub === undefined) return no(embaixo ? "mover" : "msup", null, corpo, sup);
    return no(embaixo ? "munderover" : "msubsup", null, corpo, sub, sup);
  }

  private argumento(): ReactNode {
    this.pulaEspaco();
    if (this.espia() === undefined) throw new Error("falta argumento");
    return this.atomo()[0] ?? no("mrow", null);
  }

  /** O texto cru entre chaves (\text, nome de ambiente). */
  private cru(): string {
    if (this.pega() !== "{") throw new Error("falta {");
    let s = "";
    for (let fundo = 1; ; ) {
      const tok = this.pega();
      if (tok === undefined) throw new Error("falta }");
      if (tok === "{") fundo++;
      if (tok === "}" && --fundo === 0) return s;
      s += tok;
    }
  }

  private cerca(): string {
    this.pulaEspaco();
    const tok = this.pega();
    if (tok === undefined) throw new Error("falta cerca");
    if (tok === ".") return "";
    if (tok[0] !== "\\") return tok;
    const nome = tok.slice(1);
    if (nome === "{" || nome === "}") return nome;
    if (nome === "|") return "‖";
    if (!SINAIS[nome]) throw new Error(tok);
    return SINAIS[nome];
  }

  private pulaEspaco() {
    while (this.espia() !== undefined && !this.espia().trim()) this.i++;
  }

  private tabela(nome: string): ReactNode {
    const cercas = CERCAS[nome];
    if (!cercas) throw new Error(nome);
    if (nome === "array") this.cru();
    const linhas: ReactNode[][] = [[]];
    for (;;) {
      linhas[linhas.length - 1].push(this.ate((x) => x === "&" || x === "\\\\" || x === "\\end"));
      const fim = this.pega();
      if (fim === undefined) throw new Error("falta \\end");
      if (fim === "\\end") { this.cru(); break; }
      if (fim === "\\\\") linhas.push([]);
    }
    const esquerda = nome === "cases" || nome.startsWith("align");
    return no("mrow", null,
      cercas[0] && no("mo", { fence: "true", stretchy: "true" }, cercas[0]),
      no("mtable", null, ...linhas.map((l, i) => <Fragment key={i}>{no("mtr", null, ...l.map((c, j) => <Fragment key={j}>{no("mtd", esquerda ? { style: { textAlign: "left" } } : null, c)}</Fragment>))}</Fragment>)),
      cercas[1] && no("mo", { fence: "true", stretchy: "true" }, cercas[1])
    );
  }

  /** Um elemento, e se o índice dele vai embaixo (soma, limite). */
  private atomo(): [ReactNode | null, boolean] {
    const tok = this.pega();
    if (tok === "{") {
      const r = this.ate((x) => x === "}");
      if (this.pega() !== "}") throw new Error("falta }");
      return [r, false];
    }
    if (tok === "}" || tok === "&" || tok === "^" || tok === "_") throw new Error(tok);
    if (/^\d/.test(tok)) return [no("mn", null, tok), false];
    if (/^\p{L}$/u.test(tok)) return [no("mi", null, tok), false];
    if (tok[0] !== "\\") return [no("mo", tok === "|" ? BARRA : /[()[\]]/.test(tok) ? { stretchy: "false" } : null, tok === "-" ? "−" : tok), false];

    const nome = tok.slice(1);
    if (nome === "frac" || nome === "dfrac" || nome === "tfrac") return [no("mfrac", null, this.argumento(), this.argumento()), false];
    if (nome === "binom") return [no("mrow", null, no("mo", null, "("), no("mfrac", { linethickness: "0" }, this.argumento(), this.argumento()), no("mo", null, ")")), false];
    if (nome === "sqrt") {
      if (this.espia() !== "[") return [no("msqrt", null, this.argumento()), false];
      this.pega();
      const grau = this.ate((x) => x === "]");
      this.pega();
      return [no("mroot", null, this.argumento(), grau), false];
    }
    if (nome === "left") {
      const abre = this.cerca();
      const miolo = this.ate((x) => x === "\\right");
      if (this.pega() !== "\\right") throw new Error("falta \\right");
      const fecha = this.cerca();
      return [no("mrow", null, abre && no("mo", { fence: "true", stretchy: "true" }, abre), miolo, fecha && no("mo", { fence: "true", stretchy: "true" }, fecha)), false];
    }
    if (nome === "begin") return [this.tabela(this.cru()), false];
    if (TEXTOS.has(nome)) return [no("mtext", null, this.cru().replace(/^ | $/g, "\u00a0")), false];
    if (VARIANTES.has(nome)) {
      const texto = this.espia() === "{" ? this.cru() : this.pega();
      if (nome === "mathbb") return [no("mi", null, [...texto].map((c) => DUPLAS[c] ?? c).join("")), false];
      return [no("mi", nome === "mathbf" ? { mathvariant: "normal", style: { fontWeight: 700 } } : nome === "boldsymbol" ? { style: { fontWeight: 700 } } : null, LETRAS[texto.replace("\\", "")] ?? texto), false];
    }
    if (ACENTOS[nome]) return [no("mover", { accent: "true" }, this.argumento(), no("mo", { stretchy: /^(wide|over)/.test(nome) ? "true" : "false" }, ACENTOS[nome])), false];
    if (GRANDES[nome]) return [no("mo", { movablelimits: "false", largeop: "true" }, GRANDES[nome]), !nome.endsWith("int")];
    if (LIMITES.has(nome)) return [no("mo", { movablelimits: "false", lspace: "0", rspace: "0.17em" }, nome), true];
    if (FUNCOES.has(nome)) return [no("mi", null, nome), false];
    if (LETRAS[nome]) return [no("mi", null, LETRAS[nome]), false];
    if (SINAIS[nome]) return [no(nome.endsWith("quad") ? "mtext" : "mo", /vert$/i.test(nome) ? BARRA : /angle|mid|floor|ceil/.test(nome) ? { stretchy: "false" } : null, SINAIS[nome]), false];
    if (TAMANHOS.has(nome)) return [null, false];
    if (nome === "," || nome === ";" || nome === ":" || nome === " ") return [no("mspace", { width: nome === "," ? "0.17em" : "0.28em" }), false];
    if (nome === "!") return [null, false];
    if (/^[{}%$&#_]$/.test(nome)) return [no("mo", { stretchy: "false" }, nome), false];
    if (nome === "|") return [no("mo", { stretchy: "false" }, "‖"), false];
    throw new Error(tok);
  }
}

/** Fichas do LaTeX. Os espaços ficam, porque contam dentro de \text{}. */
const fichas = (latex: string) => latex.match(/\\[a-zA-Z]+|\\[\s\S]|\d+(?:[.,]\d+)*|\s+|[\s\S]/gu) ?? [];

/** MathML da fórmula, ou null quando há algo que este leitor não conhece. */
export const desenhaFormula = (latex: string): ReactNode | null => {
  try {
    return new Leitor(fichas(latex.trim())).tudo();
  } catch {
    return null;
  }
};

export const Formula = ({ latex }: { latex: string }) => {
  const t = useT();
  const corpo = useMemo(() => desenhaFormula(latex), [latex]);
  return (
    <div className="formula" tabIndex={0} role="group" aria-label={t("Fórmula", "Formula")}>
      {corpo === null ? <code className="font-mono text-base">{latex}</code> : no("math", { display: "block" }, corpo)}
    </div>
  );
};

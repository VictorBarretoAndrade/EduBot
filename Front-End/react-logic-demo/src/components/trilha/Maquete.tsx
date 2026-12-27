/*
MAQUETE: "O que já sei". A mesma montanha da matéria, montada em camadas: cada
competência é uma camada e a ESPESSURA dela é o domínio (0 a 100). Os riscos na lateral
valem 20 pontos, para comparar camadas a olho. O que falta = a montanha inteira, clara e
tracejada por trás, com a bandeira tracejada no cume (a mesma do módulo que falta).
Revisão vencida = camada fora do lugar. Da base ao cume: maior domínio embaixo.

Peças: PalcoMaquete (o desenho, que gira) e ListaCamadas (o mesmo em texto, com ação).
A página da matéria usa as duas dentro da cena; "Meu progresso" usa a peça Maquete.
*/
import { KeyboardEvent, PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CompetencyState, MasteryTrendItem, ReviewItem, getReviews } from "../../services/api";
import { useLanguage, useT } from "../../i18n";
import { formatDate, plural } from "../../services/format";
import { Estado, estadoDe, kindOf, masteryOf, nomeEstado } from "../ui/Dominio";
import { StatusKind } from "../ui/Relevo";
import { Caminhante } from "./Caminhante";
import { anima, clamp, corNaAltura, lerp, linkRevisao, paletaDa, rgbDe, saida } from "./modelo";
import "./trilha.css";
import "./maquete.css";

export interface Camada {
  id: number;
  nome: string;
  valor: number;
  kind: StatusKind | null;
  /** Revisão vencida. */
  revisao?: ReviewItem;
  /** Data da próxima revisão, quando ainda não venceu. */
  proxima?: string;
  /** Certas e respostas, para o apoio da lista. */
  certas: number;
  respostas: number;
}

export interface MateriaMaquete {
  id: number;
  nome: string;
  camadas: Camada[];
}

export const agrupaCamadas = (competencias: CompetencyState[], revisoes: ReviewItem[], semNome: string): MateriaMaquete[] => {
  const vencidas = new Map(revisoes.filter((r) => r.vencida).map((r) => [r.competency_id, r]));
  const futuras = new Map(revisoes.filter((r) => !r.vencida).map((r) => [r.competency_id, r.due_date]));
  const mapa = new Map<number, MateriaMaquete>();
  for (const c of competencias) {
    const id = c.subject_id ?? 0;
    const materia = mapa.get(id) ?? { id, nome: c.subject_nome || semNome, camadas: [] };
    const kind = kindOf(c);
    materia.camadas.push({
      id: c.competency_id,
      nome: c.nome,
      valor: kind ? masteryOf(c) : 0,
      kind,
      revisao: vencidas.get(c.competency_id),
      proxima: vencidas.has(c.competency_id) ? undefined : futuras.get(c.competency_id),
      certas: c.acertos || 0,
      respostas: (c.acertos || 0) + (c.erros || 0)
    });
    mapa.set(id, materia);
  }
  const materias = [...mapa.values()].sort((a, b) => a.id - b.id);
  materias.forEach((m) =>
    m.camadas.sort((a, b) => Number(a.kind === null) - Number(b.kind === null) || b.valor - a.valor || a.id - b.id)
  );
  return materias;
};

/* ---------- desenho ---------- */

const ALTURA = 1.12; // montanha completa, em unidades do raio da base
const FORA = 0.3; // quanto a camada a revisar sai do lugar
const RISCO = 20; // pontos de domínio entre dois riscos na lateral

const corDaCamada = (cores: readonly string[], k: number, n: number) => corNaAltura(cores, n > 1 ? k / (n - 1) : 0);

const temaEscuro = () => {
  const tema = document.documentElement.dataset.theme;
  return tema ? tema === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
};

/** Curva de nível na altura h (0 = base, 1 = cume): quanto mais alto, menor o raio. */
const contorno = (semente: number, h: number): [number, number][] => {
  const raio = lerp(1, 0.2, clamp(h, 0, 1) ** 0.9);
  return Array.from({ length: 72 }, (_, a) => {
    const t = (a / 72) * Math.PI * 2;
    const r = raio * (1 + 0.15 * Math.sin(2 * t + semente) + 0.08 * Math.sin(3 * t + semente * 2 + h * 1.6) + 0.045 * Math.sin(5 * t + h * 4));
    return [Math.cos(t) * r + 0.1 * h, Math.sin(t) * r - 0.06 * h];
  });
};

export interface CenaMaquete {
  camadas: Camada[];
  semente: number;
  /** Índice da camada em destaque; -1 = nenhuma. */
  marca: number;
  /** Só no fim do quiz: valor anterior por competência; a camada engrossa até o valor novo. */
  antes?: ReadonlyMap<number, number>;
}

type Ponto = [number, number];

/** Desenha a maquete e devolve, em px, onde o aluno pisa e onde vai o nome da camada em destaque. */
const desenha = (cv: HTMLCanvasElement, cena: CenaMaquete, giro: number, montagem: number) => {
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  const g = cv.getContext("2d");
  if (!W || !H || !g) return null;
  const d = Math.min(window.devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) {
    cv.width = Math.round(W * d);
    cv.height = Math.round(H * d);
  }
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, W, H);
  g.lineJoin = "round";

  const { camadas, semente, marca, antes } = cena;
  const { camadas: cores, chao } = paletaDa(semente);
  const estilo = getComputedStyle(cv);
  const token = (nome: string) => estilo.getPropertyValue(nome).trim();
  const ink = token("--ink");
  const mata = `rgb(${token("--mata")})`;
  const noite = temaEscuro();
  const luz = noite ? 0.72 : 1;

  const n = camadas.length;
  const S = Math.min(W * 0.31, H * 0.37);
  const cx = W / 2;
  const cy = H * 0.72;
  const vaga = ALTURA / n; // espessura de uma competência com 100
  const cos = Math.cos(giro);
  const sen = Math.sin(giro);
  const pj = (x: number, y: number, z: number): Ponto => [cx + (x * cos - y * sen) * S, cy + (x * sen + y * cos) * S * 0.5 - z * S];
  const curva = (zRaio: number, zTela: number, dx = 0, k = 1): Ponto[] =>
    contorno(semente, zRaio / ALTURA).map(([x, y]) => pj(x * k + dx, y * k + dx * 0.25, zTela));
  const poli = (p: Ponto[]) => {
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  const maisADireita = (p: Ponto[]) => p.reduce((a, b) => (b[0] > a[0] ? b : a));

  /* chão da matéria e sombra da montanha */
  poli(curva(0, -0.02, 0, 1.34));
  g.fillStyle = chao;
  g.globalAlpha = noite ? 0.28 : 0.85;
  g.fill();
  g.globalAlpha = 1;
  g.save();
  g.translate(S * 0.09, S * 0.06);
  poli(curva(0, 0));
  g.fillStyle = `rgb(20 22 26 / ${noite ? 0.4 : 0.2})`;
  g.fill();
  g.restore();

  /** Um trecho da montanha inteira, de z0 a z1: laterais, tampa e pé num contorno só. */
  const trecho = (z0: number, z1: number) => {
    const niveis = Array.from({ length: 13 }, (_, i) => lerp(z0, z1, i / 12)).map((z) => curva(z, z));
    const lado = (s: number) => niveis.map((nivel) => nivel.reduce((a, b) => ((b[0] - a[0]) * s > 0 ? b : a)));
    return { esquerda: lado(-1), direita: lado(1), pe: niveis[0], tampa: niveis[niveis.length - 1] };
  };
  // Numa cena baixa (fim do quiz no celular) o mastro encolhe para a bandeira não sair do quadro.
  const e = clamp(H / 200, 0.66, 1);
  const bandeira = ([x, y]: Ponto, falta: boolean) => {
    g.strokeStyle = `rgb(${ink})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - 40 * e);
    g.stroke();
    poli([
      [x, y - 40 * e],
      [x + 22 * e, y - 33 * e],
      [x, y - 26 * e]
    ]);
    if (falta) g.setLineDash([3, 3]);
    else {
      g.fillStyle = mata;
      g.fill();
    }
    g.stroke();
    g.setLineDash([]);
  };

  /* o que falta: a montanha inteira por trás, clara e tracejada, com a bandeira no cume */
  const completa = camadas.every((c) => c.kind === "ok" && !c.revisao);
  if (!completa) {
    const { esquerda, direita, pe, tampa } = trecho(0, ALTURA);
    g.beginPath();
    [[...esquerda, ...[...direita].reverse()], pe, tampa].forEach((linha) => {
      linha.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    });
    g.fillStyle = `rgb(255 255 255 / ${noite ? 0.07 : 0.34})`;
    g.fill();
    g.strokeStyle = `rgb(${ink} / 0.6)`;
    g.lineWidth = 1.5;
    g.setLineDash([5, 5]);
    [esquerda, direita].forEach((linha) => {
      g.beginPath();
      linha.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    });
    poli(tampa);
    g.stroke();
    g.setLineDash([]);
  }

  /* camadas construídas: um bloco por competência */
  const feitas = camadas.filter((c) => c.kind !== null).length;
  let z = 0;
  let topo = pj(0, 0, 0);
  let nome: Ponto | null = null;
  for (let k = 0; k < feitas; k++) {
    const camada = camadas[k];
    // No fim do quiz a montanha já está de pé e só a camada treinada muda.
    const velho = antes?.get(camada.id);
    const valor = antes ? lerp(velho ?? camada.valor, camada.valor, saida(clamp((montagem - 0.25) / 0.75, 0, 1))) : camada.valor;
    const grossura = vaga * Math.max(valor / 100, 0.06); // 0 ainda aparece como uma lâmina
    const solta = Boolean(camada.revisao);
    const dx = solta ? FORA : 0;
    const chegou = antes ? 1 : saida(clamp((montagem - (k * 0.6) / feitas) / 0.4, 0, 1));
    const queda = (1 - chegou) * 0.45;
    const cor = corDaCamada(cores, k, n);
    const zt = z + grossura * 0.96;
    // A lateral sobe um pouco inclinada; o degrau para a camada de cima separa as duas.
    const raioCima = z + grossura * 0.5;
    const base = curva(z, z + queda, dx);
    const cima = curva(raioCima, zt + queda, dx);
    g.globalAlpha = chegou;
    base.forEach((a, i) => {
      const j = (i + 1) % base.length;
      const b = base[j];
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(...b);
      g.lineTo(...cima[j]);
      g.lineTo(...cima[i]);
      g.closePath();
      // Luz do alto-esquerda, como nas montanhas.
      const tom = rgbDe(cor, (0.74 + 0.14 * clamp(-(b[1] - a[1]) / 9, -1, 1)) * luz);
      g.fillStyle = tom;
      g.strokeStyle = tom;
      g.lineWidth = 0.8;
      g.fill();
      g.stroke();
    });
    /* riscos: a cada 20 pontos de domínio, só onde a lateral aparece */
    if ((RISCO / 100) * vaga * S > 5) {
      g.strokeStyle = `rgb(20 22 26 / ${noite ? 0.34 : 0.22})`;
      g.lineWidth = 1;
      for (let v = RISCO; v < valor - 4; v += RISCO) {
        const f = v / valor;
        const nivel = base.map((p, i): Ponto => [lerp(p[0], cima[i][0], f), lerp(p[1], cima[i][1], f)]);
        g.beginPath();
        nivel.forEach((p, i) => {
          const q = nivel[(i + 1) % nivel.length];
          if (q[0] > p[0]) return; // de costas para quem olha
          g.moveTo(...p);
          g.lineTo(...q);
        });
        g.stroke();
      }
    }
    poli(cima);
    g.fillStyle = rgbDe(cor, luz);
    g.fill();
    const destaque = k === marca || (antes !== undefined && velho !== undefined && velho !== camada.valor);
    g.lineWidth = destaque ? 3 : solta ? 2 : 1;
    g.strokeStyle = destaque || solta ? `rgb(${ink})` : "rgb(20 22 26 / 0.34)";
    if (solta && !destaque) g.setLineDash([6, 4]);
    g.stroke();
    g.setLineDash([]);
    if (k === marca) nome = maisADireita(cima);
    g.globalAlpha = 1;
    z += grossura;
    if (k === feitas - 1) topo = pj((0.1 * raioCima) / ALTURA + dx, (-0.06 * raioCima) / ALTURA + dx * 0.25, zt);
  }

  /* não começou: a faixa dela só aparece quando a linha da lista está em destaque */
  if (marca >= feitas) {
    const z0 = z + (marca - feitas) * vaga;
    const { esquerda, direita, pe, tampa } = trecho(z0, z0 + vaga);
    g.beginPath();
    [[...esquerda, ...[...direita].reverse()], pe, tampa].forEach((linha) => {
      linha.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    });
    g.fillStyle = `rgb(255 255 255 / ${noite ? 0.16 : 0.6})`;
    g.fill();
    poli(tampa);
    g.lineWidth = 3;
    g.strokeStyle = `rgb(${ink})`;
    g.stroke();
    nome = maisADireita(tampa);
  }

  /* bandeira de pé: tudo na meta e nada a revisar. Senão, tracejada no cume que falta, e na
     beirada dele quando o boneco já está perto. */
  if (!completa) {
    const cume = pj(0.1, -0.06, ALTURA);
    const perto = Math.abs(topo[0] - cume[0]) < 44 && topo[1] - cume[1] < 90;
    bandeira(perto ? maisADireita(curva(ALTURA, ALTURA)) : cume, true);
  } else if (montagem >= 1) bandeira([topo[0] + 18, topo[1]], false);

  return { topo, nome };
};

/* ---------- palco ---------- */

/* A montanha se monta camada a camada só na primeira vez de cada matéria; depois já aparece pronta. */
const montadas = new Set<number>();

/** Troque a `key` ao trocar de matéria. */
export const PalcoMaquete = ({ cena, descricao, boneco: comBoneco = true, gira: podeGirar = true }: {
  cena: CenaMaquete;
  descricao: string;
  boneco?: boolean;
  /** Falso onde a maquete é só ilustração (fim do quiz, prática). */
  gira?: boolean;
}) => {
  const t = useT();
  const palco = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const boneco = useRef<HTMLSpanElement>(null);
  const nome = useRef<HTMLSpanElement>(null);
  const chamada = useRef<HTMLElement>(null);
  const atual = useRef(cena);
  atual.current = cena;
  const giro = useRef(0.5);
  const montagem = useRef(0);
  const para = useRef<() => void>(() => undefined);
  const arrasto = useRef<number | null>(null);
  const [altura, setAltura] = useState(72);

  const pinta = () => {
    const cv = tela.current;
    if (!cv) return;
    const r = desenha(cv, atual.current, giro.current, montagem.current);
    if (!r) return;
    const h = Math.round(clamp(cv.clientHeight * 0.17, 44, 72));
    setAltura(h);
    if (boneco.current) {
      boneco.current.style.transform = `translate(${r.topo[0] - h / 3}px, ${r.topo[1] - h * 0.95}px)`;
      boneco.current.style.opacity = atual.current.antes ? "1" : String(clamp((montagem.current - 0.8) / 0.2, 0, 1));
    }
    const el = nome.current;
    const fio = chamada.current;
    if (!el || !fio) return;
    el.hidden = fio.hidden = !r.nome;
    if (r.nome) {
      const x = Math.min(r.nome[0] + 26, cv.clientWidth - el.offsetWidth - 8);
      // Sem lugar ao lado, o nome cobriria a montanha: a lista ao lado já diz qual é.
      el.style.visibility = fio.style.visibility = x < r.nome[0] - 24 ? "hidden" : "";
      const y = clamp(r.nome[1] - el.offsetHeight / 2, 8, cv.clientHeight - el.offsetHeight - 8);
      el.style.transform = `translate(${x}px, ${y}px)`;
      fio.style.transform = `translate(${r.nome[0]}px, ${r.nome[1]}px)`;
      fio.style.width = `${Math.max(0, x - r.nome[0])}px`;
    }
  };
  const desenhar = useRef(pinta);
  desenhar.current = pinta;

  // Redesenha quando os dados ou o destaque mudam.
  useLayoutEffect(() => desenhar.current());

  // Monta uma vez (o pai troca a `key` a cada matéria) e acompanha tamanho e tema.
  useEffect(() => {
    const redesenha = () => desenhar.current();
    const tamanho = new ResizeObserver(redesenha);
    if (palco.current) tamanho.observe(palco.current);
    const tema = new MutationObserver(redesenha);
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const sistema = window.matchMedia("(prefers-color-scheme: dark)");
    sistema.addEventListener("change", redesenha);
    const { antes, semente } = atual.current;
    const pronta = !antes && montadas.has(semente);
    montadas.add(semente);
    montagem.current = pronta ? 1 : 0;
    if (pronta) redesenha();
    else para.current = anima(900, (k) => {
      montagem.current = k;
      redesenha();
    });
    return () => {
      para.current();
      tamanho.disconnect();
      tema.disconnect();
      sistema.removeEventListener("change", redesenha);
    };
  }, []);

  /** Qualquer gesto do aluno interrompe a montagem e mostra o resultado. */
  const termina = () => {
    para.current();
    montagem.current = 1;
  };
  const gira = (delta: number) => {
    termina();
    giro.current += delta;
    desenhar.current();
  };
  const aperta = (e: PointerEvent<HTMLDivElement>) => {
    arrasto.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    gira(0);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (arrasto.current === null) return;
    gira((e.clientX - arrasto.current) * 0.009);
    arrasto.current = e.clientX;
  };
  const solta = () => {
    arrasto.current = null;
  };
  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    gira(e.key === "ArrowLeft" ? -0.2 : 0.2);
  };

  const completa = cena.camadas.every((c) => c.kind === "ok" && !c.revisao);
  const gestos = podeGirar
    ? {
        tabIndex: 0,
        role: "group",
        "aria-label": t("Maquete. Arraste ou use as setas para os lados para girar.", "Model. Drag or use the left and right arrow keys to rotate."),
        onPointerDown: aperta,
        onPointerMove: move,
        onPointerUp: solta,
        onPointerCancel: solta,
        onKeyDown: tecla
      }
    : {};

  return (
    <div ref={palco} className={`maq-palco${podeGirar ? " gira" : ""}`} {...gestos}>
      <canvas ref={tela} role="img" aria-label={descricao} />
      {comBoneco && (
        <span ref={boneco} className="tri-boneco">
          <Caminhante pose={completa ? "festa" : "anda"} altura={altura} />
        </span>
      )}
      <i ref={chamada} className="maq-chamada" aria-hidden="true" hidden />
      <span ref={nome} className="tri-rotulo maq-nome" aria-hidden="true" hidden>
        {cena.camadas[cena.marca]?.nome}
      </span>
      {podeGirar && <p className="maq-dica" aria-hidden="true">{t("Arraste para girar", "Drag to rotate")}</p>}
    </div>
  );
};

/* ---------- lista ---------- */

export const descreveMaquete = (m: MateriaMaquete, t: (pt: string, en: string) => string) => {
  const camadas = m.camadas.map((c) => `${c.nome}, ${c.kind ? t(`${c.valor} de 100, `, `${c.valor} of 100, `) : ""}${nomeEstado(estadoDe(c.kind, Boolean(c.revisao)), t).toLowerCase()}`).join("; ");
  return t(`Montanha de ${m.nome} em camadas. Da base ao topo: ${camadas}.`, `${m.nome} mountain in layers. From base to top: ${camadas}.`);
};

/** "3 de 4 na meta, 1 para revisar": a revisão não tira a competência da meta, só pede retorno. */
export const resumoMaquete = (m: MateriaMaquete, t: (pt: string, en: string) => string) => {
  const naMeta = m.camadas.filter((c) => c.kind === "ok").length;
  const aRevisar = m.camadas.filter((c) => c.revisao).length;
  return (
    t(`${naMeta} de ${m.camadas.length} na meta`, `${naMeta} of ${m.camadas.length} at goal`) +
    (aRevisar ? t(`, ${aRevisar} para revisar`, `, ${aRevisar} to review`) : "")
  );
};

/** Camada em destaque: a que está sob o ponteiro ou com foco; sem isso, a escolhida. */
export const useDestaque = () => {
  const [fixa, setFixa] = useState<number | null>(null);
  const [passagem, setPassagem] = useState<number | null>(null);
  return {
    destaque: passagem ?? fixa,
    fixa,
    escolhe: (id: number) => {
      setFixa((f) => (f === id ? null : id));
      setPassagem(null);
    },
    passa: setPassagem,
    limpa: () => {
      setFixa(null);
      setPassagem(null);
    }
  };
};

/** As camadas do topo para a base, com a mesma cor do desenho. */
export const ListaCamadas = ({ materia, ligacao, tendencia }: {
  materia: MateriaMaquete;
  ligacao: ReturnType<typeof useDestaque>;
  tendencia?: MasteryTrendItem[];
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const cores = paletaDa(materia.id).camadas;
  const n = materia.camadas.length;
  const mudou = (c: Camada) => {
    const x = tendencia?.find((i) => i.competency_id === c.id && i.direcao !== "flat");
    if (!x) return "";
    const pts = plural(Math.max(1, Math.round(Math.abs(x.delta) * 100)), lang, ["ponto", "pontos"], ["point", "points"]);
    return x.direcao === "up" ? t(`Subiu ${pts} em 7 dias`, `Up ${pts} in 7 days`) : t(`Caiu ${pts} em 7 dias`, `Down ${pts} in 7 days`);
  };
  return (
    <ol className={`maq-lista${materia.camadas.some((c) => c.revisao?.ova_id != null) ? " com-acao" : ""}`} aria-label={t("Camadas, do topo para a base", "Layers, from top to base")}>
      {materia.camadas
        .map((c, k) => {
          const respostas = plural(c.respostas, lang, ["resposta", "respostas"], ["answer", "answers"]);
          const apoio = [c.respostas ? t(`${c.certas} ${c.certas === 1 ? "certa" : "certas"} em ${respostas}`, `${c.certas} correct out of ${respostas}`) : "", mudou(c), c.proxima ? t(`Próxima revisão em ${formatDate(c.proxima, lang)}`, `Next review on ${formatDate(c.proxima, lang)}`) : ""].filter(Boolean).join(". ");
          return (
            <li
              key={c.id}
              className={`maq-linha${ligacao.destaque === c.id ? " acesa" : ""}`}
              onPointerEnter={(e) => e.pointerType === "mouse" && ligacao.passa(c.id)}
              onPointerLeave={() => ligacao.passa(null)}
            >
              <button
                type="button"
                className="maq-camada"
                aria-pressed={ligacao.fixa === c.id}
                onClick={() => ligacao.escolhe(c.id)}
                onFocus={(e) => e.currentTarget.matches(":focus-visible") && ligacao.passa(c.id)}
                onBlur={() => ligacao.passa(null)}
              >
                <i className={`maq-cor${c.kind ? "" : " falta"}`} style={c.kind ? { background: `linear-gradient(to top, ${rgbDe(corDaCamada(cores, k, n))} ${c.valor}%, transparent ${c.valor}%)` } : undefined} aria-hidden="true" />
                <span className="maq-rotulo">
                  {c.nome}
                  {apoio && <small>{apoio}</small>}
                </span>
                <span className="maq-valor">
                  {c.kind && <b>{c.valor}</b>}
                  {/* Com o botão "Revisar" ao lado, o estado mostra a nota, e não repete a palavra. */}
                  <Estado estado={estadoDe(c.kind, Boolean(c.revisao) && c.revisao?.ova_id == null)} />
                </span>
              </button>
              {c.revisao && c.revisao.ova_id != null && (
                <a className="btn btn-gh btn-sm" href={linkRevisao(c.revisao.ova_id, [c.id])} aria-label={t(`Revisar ${c.nome}`, `Review ${c.nome}`)}>
                  {t("Revisar", "Review")}
                </a>
              )}
            </li>
          );
        })
        .reverse()}
    </ol>
  );
};

/** Só quando há camada respondida e abaixo da meta: sem isso a prática não tem o que montar. */
export const PraticarOQueFalta = ({ camadas }: { camadas: Camada[] }) => {
  const t = useT();
  if (!camadas.some((c) => c.kind === "mid" || c.kind === "low")) return null;
  return (
    <div className="maq-pe">
      <a href="#/pratica" className="btn btn-acc">{t("Praticar o que falta", "Practice what's missing")}</a>
    </div>
  );
};

/* ---------- peça de "Meu progresso" ---------- */

export const Maquete = ({ competencias, tendencia }: { competencias: CompetencyState[]; tendencia?: MasteryTrendItem[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [revisoes, setRevisoes] = useState<ReviewItem[]>([]);
  const [escolhida, setEscolhida] = useState<number | null>(null);
  const ligacao = useDestaque();

  useEffect(() => {
    let vivo = true;
    getReviews()
      .then((r) => vivo && setRevisoes(r.reviews))
      .catch(() => vivo && setRevisoes([])); // sem revisões, a maquete aparece assim mesmo
    return () => {
      vivo = false;
    };
  }, [lang]);

  const materias = useMemo(
    () => agrupaCamadas(competencias, revisoes, t("Matéria", "Course")),
    [competencias, revisoes, t]
  );

  if (!materias.length) return <p className="text-muted">{t("Ainda não há competências para mostrar.", "There are no learning outcomes to show yet.")}</p>;

  // Abre na matéria em que há mais coisa construída.
  const total = (m: MateriaMaquete) => m.camadas.reduce((s, c) => s + c.valor, 0);
  const materia = materias.find((m) => m.id === escolhida) ?? materias.reduce((a, b) => (total(b) > total(a) ? b : a));

  return (
    <div className="maq">
      <p className="max-w-[80ch] text-ink">
        {t("Cada camada é uma competência: quanto mais grossa, mais você sabe. O tracejado é o que falta. A nota sobe quando você acerta e cai quando erra ou fica tempo sem revisar. A meta é 80 de 100.", "Each layer is a learning outcome: the thicker it is, the more you know. The dashed part is what's left. Your score goes up when you answer correctly and down when you miss or go too long without a review. The goal is 80 out of 100.")}
      </p>

      {materias.length > 1 && (
        <div className="maq-materias" role="group" aria-label={t("Matéria", "Course")}>
          {materias.map((m) => (
            <button
              key={m.id}
              type="button"
              className="maq-materia"
              aria-pressed={m.id === materia.id}
              onClick={() => {
                setEscolhida(m.id);
                ligacao.limpa();
              }}
            >
              <span>{m.nome}</span>
              <small>{resumoMaquete(m, t)}</small>
            </button>
          ))}
        </div>
      )}

      <div className="maq-mesa">
        <PalcoMaquete
          key={materia.id}
          descricao={descreveMaquete(materia, t)}
          cena={{ camadas: materia.camadas, semente: materia.id, marca: materia.camadas.findIndex((c) => c.id === ligacao.destaque) }}
        />
        <div className="maq-painel">
          <ListaCamadas materia={materia} ligacao={ligacao} tendencia={tendencia} />
          <PraticarOQueFalta camadas={materia.camadas} />
        </div>
      </div>
    </div>
  );
};

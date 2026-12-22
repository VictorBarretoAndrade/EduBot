/*
MAQUETE — "O que você já sabe". Uma montanha de papel por matéria; cada competência é
uma camada e a ESPESSURA dela é o domínio (0 a 100). Não iniciada = só o contorno
pontilhado. Revisão vencida = camada deslocada para fora, com contorno laranja.
Ordem da base ao cume: maior domínio embaixo, não iniciadas no topo.
*/
import { CSSProperties, KeyboardEvent, PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CompetencyState, ReviewItem, getReviews } from "../../services/api";
import { useLanguage, useT } from "../../i18n";
import { kindOf, masteryOf } from "../ui/DomainMountains";
import { StatusKind } from "../ui/Relevo";
import { Caminhante } from "./Caminhante";
import { anima, clamp, lerp, paletaDa, saida } from "./modelo";
import "./trilha.css";
import "./maquete.css";

interface Camada {
  id: number;
  nome: string;
  valor: number;
  kind: StatusKind | null;
  revisao?: ReviewItem;
}

interface Materia {
  id: number;
  nome: string;
  camadas: Camada[];
}

const agrupa = (competencias: CompetencyState[], revisoes: ReviewItem[], semNome: string): Materia[] => {
  const vencidas = new Map(revisoes.filter((r) => r.vencida).map((r) => [r.competency_id, r]));
  const mapa = new Map<number, Materia>();
  for (const c of competencias) {
    const id = c.subject_id ?? 0;
    const materia = mapa.get(id) ?? { id, nome: c.subject_nome || semNome, camadas: [] };
    const kind = kindOf(c);
    materia.camadas.push({
      id: c.competency_id,
      nome: c.nome,
      valor: kind ? masteryOf(c) : 0,
      kind,
      revisao: vencidas.get(c.competency_id)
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

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const rgb = (c: number[], k = 1) => `rgb(${c.map((v) => Math.round(clamp(v * k, 0, 255))).join(" ")})`;

const corDa = (cores: readonly string[], k: number, n: number) => {
  const p = (n > 1 ? k / (n - 1) : 0) * (cores.length - 1);
  const i = Math.min(cores.length - 2, Math.floor(p));
  const a = hex(cores[i]);
  const b = hex(cores[i + 1]);
  return a.map((v, j) => lerp(v, b[j], p - i));
};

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

interface Cena {
  camadas: Camada[];
  semente: number;
  cores: readonly string[];
  marca: number;
}

type Ponto = [number, number];

/** Desenha a maquete e devolve, em px, onde o aluno pisa e onde vai o nome da camada em destaque. */
const desenha = (cv: HTMLCanvasElement, cena: Cena, giro: number, montagem: number) => {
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

  const { camadas, semente, cores, marca } = cena;
  const estilo = getComputedStyle(cv);
  const token = (nome: string) => estilo.getPropertyValue(nome).trim();
  const ink = token("--ink");
  const trail = `rgb(${token("--trail")})`;
  const mata = `rgb(${token("--mata")})`;
  const noite = temaEscuro();
  const luz = noite ? 0.72 : 1;

  const n = camadas.length;
  const S = Math.min(W * 0.31, H * 0.36);
  const cx = W / 2;
  const cy = H * 0.72;
  const vaga = ALTURA / n; // espessura de uma competência com 100
  const cos = Math.cos(giro);
  const sen = Math.sin(giro);
  const pj = (x: number, y: number, z: number): Ponto => [cx + (x * cos - y * sen) * S, cy + (x * sen + y * cos) * S * 0.5 - z * S];
  const curva = (zRaio: number, zTela: number, dx = 0): Ponto[] =>
    contorno(semente, zRaio / ALTURA).map(([x, y]) => pj(x + dx, y + dx * 0.25, zTela));
  const poli = (p: Ponto[]) => {
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  const maisADireita = (p: Ponto[]) => p.reduce((a, b) => (b[0] > a[0] ? b : a));

  /* sombra no chão */
  g.save();
  g.translate(S * 0.1, S * 0.06);
  poli(curva(0, 0));
  g.fillStyle = `rgb(20 22 26 / ${noite ? 0.4 : 0.18})`;
  g.fill();
  g.restore();

  /* fantasma da montanha completa: as duas encostas e o cume */
  const niveis = Array.from({ length: 13 }, (_, i) => (i / 12) * ALTURA).map((z) => curva(z, z));
  g.strokeStyle = `rgb(${ink} / 0.2)`;
  g.lineWidth = 1;
  [-1, 1].forEach((lado) => {
    g.beginPath();
    niveis.forEach((nivel, i) => {
      const [x, y] = nivel.reduce((a, b) => ((b[0] - a[0]) * lado > 0 ? b : a));
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.stroke();
  });
  poli(niveis[niveis.length - 1]);
  g.stroke();

  /* camadas construídas, em folhas finas do mesmo tom */
  const feitas = camadas.filter((c) => c.kind !== null).length;
  const folhaMax = ALTURA / 16;
  let z = 0;
  let topo = pj(0, 0, 0);
  let nome: Ponto | null = null;
  for (let k = 0; k < feitas; k++) {
    const camada = camadas[k];
    const grossura = vaga * Math.max(camada.valor / 100, 0.08); // 0 ainda aparece como uma lâmina
    const solta = Boolean(camada.revisao);
    const dx = solta ? FORA : 0;
    const chegou = saida(clamp((montagem - (k * 0.6) / feitas) / 0.4, 0, 1));
    const queda = (1 - chegou) * 0.45;
    const cor = corDa(cores, k, n);
    const folhas = Math.max(1, Math.ceil(grossura / folhaMax));
    const passo = grossura / folhas;
    g.globalAlpha = chegou;
    for (let f = 0; f < folhas; f++) {
      const z0 = z + f * passo;
      const zr = z0 + passo / 2;
      const base = curva(zr, z0 + queda, dx);
      const cima = curva(zr, z0 + passo * 0.92 + queda, dx);
      base.forEach((a, i) => {
        const j = (i + 1) % base.length;
        const b = base[j];
        g.beginPath();
        g.moveTo(...a);
        g.lineTo(...b);
        g.lineTo(...cima[j]);
        g.lineTo(...cima[i]);
        g.closePath();
        const tom = rgb(cor, (0.72 + 0.12 * clamp(-(b[1] - a[1]) / 9, -1, 1)) * luz);
        g.fillStyle = tom;
        g.strokeStyle = tom;
        g.lineWidth = 0.8;
        g.fill();
        g.stroke();
      });
      poli(cima);
      g.fillStyle = rgb(cor, luz);
      g.fill();
      const ultima = f === folhas - 1;
      g.lineWidth = ultima && (k === marca || solta) ? 3 : 1;
      g.strokeStyle =
        ultima && k === marca ? `rgb(${ink})` : solta ? trail : `rgb(20 22 26 / ${ultima ? 0.34 : 0.12})`;
      g.stroke();
      if (ultima && k === marca) nome = maisADireita(cima);
    }
    g.globalAlpha = 1;
    z += grossura;
    if (k === feitas - 1) topo = pj((0.1 * z) / ALTURA + dx, (-0.06 * z) / ALTURA + dx * 0.25, z);
  }

  /* o que ainda não começou: só o contorno */
  for (let k = feitas; k < n; k++) {
    const zk = z + (k - feitas + 1) * vaga;
    const solta = Boolean(camadas[k].revisao);
    const p = curva(zk, zk, solta ? FORA : 0);
    poli(p);
    g.setLineDash([3, 5]);
    g.lineWidth = k === marca ? 3 : 1.4;
    g.strokeStyle = solta ? trail : `rgb(${ink} / ${k === marca ? 0.95 : 0.45})`;
    g.stroke();
    g.setLineDash([]);
    if (k === marca) nome = maisADireita(p);
  }

  /* bandeira no cume: tudo na meta e nada a revisar */
  const completa = camadas.every((c) => c.kind === "ok" && !c.revisao);
  if (completa && montagem >= 1) {
    const x = topo[0] + 18;
    const y = topo[1];
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - 40);
    g.lineWidth = 2;
    g.strokeStyle = `rgb(${ink})`;
    g.stroke();
    poli([
      [x, y - 40],
      [x + 22, y - 33],
      [x, y - 26]
    ]);
    g.fillStyle = mata;
    g.fill();
    g.stroke();
  }

  return { topo, nome, completa };
};

/* ---------- palco ---------- */

const Palco = ({ cena, chao, descricao }: { cena: Cena; chao: string; descricao: string }) => {
  const t = useT();
  const palco = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const boneco = useRef<HTMLSpanElement>(null);
  const nome = useRef<HTMLSpanElement>(null);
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
      boneco.current.style.opacity = String(clamp((montagem.current - 0.8) / 0.2, 0, 1));
    }
    const el = nome.current;
    if (el) {
      el.hidden = !r.nome;
      if (r.nome) {
        const x = clamp(r.nome[0] + 10, 8, Math.max(8, cv.clientWidth - el.offsetWidth - 8));
        const y = clamp(r.nome[1] - el.offsetHeight / 2, 8, cv.clientHeight - el.offsetHeight - 8);
        el.style.transform = `translate(${x}px, ${y}px)`;
      }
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
    montagem.current = 0;
    para.current = anima(900, (k) => {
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

  return (
    <div
      ref={palco}
      className="maq-palco"
      style={{ "--maq-chao": chao } as CSSProperties}
      tabIndex={0}
      role="group"
      aria-label={t("Maquete. Arraste ou use as setas para os lados para girar.", "Model. Drag or use the left and right arrow keys to rotate.")}
      onPointerDown={aperta}
      onPointerMove={move}
      onPointerUp={solta}
      onPointerCancel={solta}
      onKeyDown={tecla}
    >
      <canvas ref={tela} role="img" aria-label={descricao} />
      <span ref={boneco} className="tri-boneco">
        <Caminhante pose={completa ? "festa" : "anda"} altura={altura} />
      </span>
      <span ref={nome} className="tri-rotulo maq-nome" aria-hidden="true" hidden>
        {cena.camadas[cena.marca]?.nome}
      </span>
      <p className="maq-dica" aria-hidden="true">{t("Arraste para girar", "Drag to rotate")}</p>
    </div>
  );
};

/* ---------- peça ---------- */

export const Maquete = ({ competencias }: { competencias: CompetencyState[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [revisoes, setRevisoes] = useState<ReviewItem[]>([]);
  const [escolhida, setEscolhida] = useState<number | null>(null);
  const [fixa, setFixa] = useState<number | null>(null);
  const [foco, setFoco] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);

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
    () => agrupa(competencias, revisoes, t("Matéria", "Course")),
    [competencias, revisoes, t]
  );

  const titulo = <h2 id="maq-titulo" className="h-sec text-ink">{t("O que você já sabe", "What you already know")}</h2>;

  if (!materias.length) {
    return (
      <section className="maq" aria-labelledby="maq-titulo">
        {titulo}
        <p className="mt-2 text-muted">{t("Ainda não há competências para mostrar.", "There are no learning outcomes to show yet.")}</p>
      </section>
    );
  }

  // Abre na matéria em que há mais coisa construída.
  const total = (m: Materia) => m.camadas.reduce((s, c) => s + c.valor, 0);
  const materia = materias.find((m) => m.id === escolhida) ?? materias.reduce((a, b) => (total(b) > total(a) ? b : a));
  const { camadas } = materia;
  const paleta = paletaDa(materia.id);
  const destaque = sobre ?? foco ?? fixa;

  const estado = (c: Camada) => {
    if (c.revisao) return t("revisar", "review");
    if (c.kind === "ok") return t("na meta", "on target");
    if (c.kind === "mid") return t("a caminho", "on the way");
    if (c.kind === "low") return t("abaixo", "below");
    return t("não começou", "not started");
  };

  const naMeta = camadas.filter((c) => c.kind === "ok" && !c.revisao).length;
  const aRevisar = camadas.filter((c) => c.revisao).length;
  const resumo =
    t(`${naMeta} de ${camadas.length} na meta.`, `${naMeta} of ${camadas.length} on target.`) +
    (aRevisar ? " " + t(`${aRevisar} para revisar.`, `${aRevisar} to review.`) : "");
  const descricao = t(
    `Montanha de ${materia.nome}. Da base ao topo: ${camadas.map((c) => `${c.nome}, ${c.kind ? `${c.valor} de 100, ` : ""}${estado(c)}`).join("; ")}.`,
    `${materia.nome} mountain. From base to top: ${camadas.map((c) => `${c.nome}, ${c.kind ? `${c.valor} of 100, ` : ""}${estado(c)}`).join("; ")}.`
  );

  const troca = (id: number) => {
    setEscolhida(id);
    setFixa(null);
    setFoco(null);
    setSobre(null);
  };

  return (
    <section className="maq" aria-labelledby="maq-titulo">
      {titulo}
      <p className="mt-1 text-muted">
        {t("Cada camada é uma competência. Quanto mais você domina, mais grossa ela fica.", "Each layer is a learning outcome. The more you master it, the thicker it gets.")}
      </p>

      {materias.length > 1 && (
        <div className="maq-materias" role="group" aria-label={t("Matéria", "Course")}>
          {materias.map((m) => (
            <button key={m.id} type="button" className="maq-materia" aria-pressed={m.id === materia.id} onClick={() => troca(m.id)}>
              {m.nome}
            </button>
          ))}
        </div>
      )}

      <p className="maq-resumo" role="status">{resumo}</p>

      <div className="maq-mesa">
        <Palco
          key={materia.id}
          chao={paleta.chao}
          descricao={descricao}
          cena={{ camadas, semente: materia.id, cores: paleta.camadas, marca: camadas.findIndex((c) => c.id === destaque) }}
        />
        <ol className="maq-lista" aria-label={t("Camadas, do topo para a base", "Layers, from top to base")}>
          {camadas
            .map((c, k) => (
              <li
                key={c.id}
                className={`maq-linha${c.revisao ? " maq-solta" : ""}${c.kind ? "" : " maq-falta"}`}
                style={{ "--maq-cor": rgb(corDa(paleta.camadas, k, camadas.length)) } as CSSProperties}
                onPointerEnter={(e) => e.pointerType === "mouse" && setSobre(c.id)}
                onPointerLeave={() => setSobre(null)}
              >
                <button
                  type="button"
                  className="maq-camada"
                  aria-pressed={fixa === c.id}
                  onClick={() => {
                    setFixa(fixa === c.id ? null : c.id);
                    setFoco(null);
                    setSobre(null);
                  }}
                  onFocus={(e) => e.currentTarget.matches(":focus-visible") && setFoco(c.id)}
                  onBlur={() => setFoco(null)}
                >
                  <span className="maq-rotulo">{c.nome}</span>
                  <span className="maq-valor">
                    {c.kind && <b>{c.valor}</b>}
                    <span>{estado(c)}</span>
                  </span>
                </button>
                {c.revisao && c.revisao.ova_id != null && (
                  <a
                    className="btn btn-gh btn-sm maq-revisar"
                    href={`#/modulo/${c.revisao.ova_id}/quiz`}
                    aria-label={t(`Revisar ${c.nome}`, `Review ${c.nome}`)}
                  >
                    {t("Revisar", "Review")}
                  </a>
                )}
              </li>
            ))
            .reverse()}
        </ol>
      </div>
    </section>
  );
};

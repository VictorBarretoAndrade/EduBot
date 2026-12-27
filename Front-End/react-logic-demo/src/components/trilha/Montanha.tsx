/*
A montanha de uma matéria, no quadro da tela inicial (variante "quadro") e na página da
matéria (variante "grande"). O desenho sai de modelo.ts + paisagem.ts; aqui ficam o SVG,
o boneco e a caminhada.

O boneco lembra onde estava na última vez que o aluno viu a montanha: quem volta de uma
leitura vê a caminhada do ponto antigo até o novo. O SVG é decorativo (aria-hidden); quem
usa a peça dá o mesmo conteúdo em texto.
*/
import { Fragment, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import { plural } from "../../services/format";
import { safeGet, safeSet } from "../../services/storage";
import { Caminhante } from "./Caminhante";
import { anima, clamp, corDoModulo, lerp, paletaDa, suave, type EstadoBandeira, type Trilha } from "./modelo";
import { feitoAte, lugarDo, montaLinha, montaPaisagem, pontoDoBoneco, pontoEm, traco, type Caixa, type Linha, type Ponto } from "./paisagem";
import { nomeDaEtapa } from "./textos";
import "./trilha.css";
import "./montanha.css";

type Medida = { W: number; H: number };

/** Tamanho em px do elemento, acompanhando o contêiner (não a janela). */
export const useMedida = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState<Medida | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mede = () => {
      const W = Math.round(el.clientWidth);
      const H = Math.round(el.clientHeight);
      if (W && H) setMedida((m) => (m && m.W === W && m.H === H ? m : { W, H }));
    };
    mede();
    const ro = new ResizeObserver(mede);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, medida] as const;
};

const NUVEM = "M0 0H92C104 0 104-16 90-17C88-32 66-36 58-25C48-40 22-36 23-19C8-22-8-2 0 0Z";

export const Bandeira = ({ em, estado, escala = 1 }: { em: Ponto; estado: EstadoBandeira; escala?: number }) => (
  <g transform={`translate(${em[0]} ${em[1]}) scale(${escala})`}>
    <g className="mon-mastro" transform={estado === "caida" ? "rotate(52)" : undefined}>
      <path d="M0 0V-42" stroke="rgb(var(--ink))" strokeWidth="2.6" strokeLinecap="round" />
      <path
        d="M1-42L28-33L1-24Z"
        fill={estado === "falta" ? "rgb(var(--surface))" : "rgb(var(--mata))"}
        stroke="rgb(var(--ink))"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeDasharray={estado === "falta" ? "4 3" : undefined}
      />
    </g>
  </g>
);

interface CenarioProps {
  trilha: Trilha;
  linha: Linha;
  caixa: Caixa;
  W: number;
  H: number;
  lugar: number;
  grande: boolean;
  /** Prévia do professor: sem andamento do aluno, todas as bandeiras de pé e sem linha laranja. */
  neutra: boolean;
}

const Cenario = memo(({ trilha, linha, caixa, W, H, lugar, grande, neutra }: CenarioProps) => {
  const id = useId().replace(/:/g, "");
  const cor = (k: number) => corDoModulo(trilha.id, k, trilha.modulos.length);
  const p = useMemo(() => montaPaisagem(trilha, linha, caixa, W, H, lugar, grande), [trilha, linha, caixa, W, H, lugar, grande]);
  const tamanho = grande ? 1.05 : clamp(2.6 / trilha.modulos.length, 0.42, 0.66);
  return (
    <svg className="mon-svg" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        <linearGradient id={`ceu${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--ceu-alto)" }} />
          <stop offset=".85" style={{ stopColor: "var(--ceu-baixo)" }} />
        </linearGradient>
        <clipPath id={`rec${id}`}>
          <path d={p.silhueta} />
        </clipPath>
      </defs>
      <rect width={W} height={H} fill={`url(#ceu${id})`} />
      {(grande || lugar === 0) && <circle cx={W * (!grande ? 0.26 : W < 640 ? 0.17 : 0.5)} cy={H * (W < 640 && grande ? 0.13 : 0.17)} r={!grande ? 20 : W < 640 ? 24 : 34} fill="var(--sol)" />}
      <path d={p.serra1} fill="var(--serra-1)" />
      <path d={p.serra2} fill="var(--serra-2)" />
      <g fill="var(--sol)" opacity=".75">
        {grande ? (
          <>
            <path d={NUVEM} transform={`translate(${W * 0.56} ${H * 0.2}) scale(1.05)`} />
            <path d={NUVEM} transform={`translate(${W * 0.9} ${H * 0.34}) scale(.8)`} />
          </>
        ) : (
          <path d={NUVEM} transform={`translate(${W * (lugar % 2 ? 0.12 : 0.7)} ${H * (lugar % 2 ? 0.24 : 0.4)}) scale(.5)`} />
        )}
      </g>
      <path d={p.silhueta} fill={cor(0)} />
      <g clipPath={`url(#rec${id})`}>
        {p.faixas.map((d, k) => (
          <g key={k}>
            <path d={d} fill="#14161a" opacity=".2" transform={`translate(0 ${6 * p.escala})`} />
            <path d={d} fill={cor(k + 1)} />
          </g>
        ))}
        <path d={p.sombra} fill="#14161a" opacity=".15" />
      </g>
      <path d={p.silhueta} fill="var(--noite)" />
      <path
        d={traco(linha.pontos.slice(0, linha.bandeiras[linha.bandeiras.length - 1] + 1))}
        fill="none"
        stroke="rgb(var(--ink))"
        strokeWidth={grande ? 3.4 : 2.4}
        strokeLinecap="round"
        strokeDasharray={`.1 ${grande ? 9 : 6.5}`}
      />
      {!neutra && (
        <path
          data-feito=""
          fill="none"
          stroke="rgb(var(--trail))"
          strokeWidth={grande ? 7 : 4.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {linha.bandeiras.map((b, k) => (
        <Bandeira key={k} em={linha.pontos[b]} estado={neutra ? "falta" : trilha.modulos[k].bandeira} escala={tamanho} />
      ))}
      <g fill="var(--mata-frente)">
        <path d={p.chao} />
        {p.pinheiros.map((d, k) => (
          <path key={k} d={d} />
        ))}
      </g>
    </svg>
  );
});
Cenario.displayName = "Cenario";

/* Onde o boneco estava na última vez, por aluno e matéria (só nesta aba). */
const chave = (alunoId: number, materiaId: number) => `learnia.trilha.${alunoId}.${materiaId}`;

/**
 * Boneco + linha laranja, movidos direto no DOM (sem render por quadro). Uma mudança de
 * tamanho reposiciona sem animar; uma mudança de progresso anda do ponto atual ao novo.
 */
const useCaminhada = (trilha: Trilha, linha: Linha | null, altura: number, alunoId: number, ativo: boolean) => {
  const cena = useRef<HTMLDivElement>(null);
  const atual = useRef<number | null>(null);
  const [andando, setAndando] = useState(false);

  useLayoutEffect(() => {
    if (!linha) return;
    const poe = (u: number) => {
      atual.current = u;
      const el = cena.current;
      if (!el) return;
      const [x, y] = pontoDoBoneco(linha, u, altura * 0.62);
      el.querySelector("[data-feito]")?.setAttribute("d", feitoAte(trilha, linha, u));
      const boneco = el.querySelector<HTMLElement>("[data-boneco]");
      if (boneco) boneco.style.transform = `translate(${x - altura / 3}px, ${y - altura * 0.965}px)`;
      const voce = el.querySelector<HTMLElement>("[data-voce]");
      if (voce) voce.style.transform = `translate(${x}px, ${y - altura - 32}px) translateX(-50%)`;
    };
    const destino = lugarDo(trilha, linha);
    if (!ativo) {
      poe(destino);
      return;
    }
    if (atual.current === null) {
      const guardado = Number(safeGet("session", chave(alunoId, trilha.id)) ?? NaN);
      atual.current = Number.isFinite(guardado) ? clamp(guardado, 0, linha.pontos.length - 1) : destino;
    }
    const origem = atual.current;
    safeSet("session", chave(alunoId, trilha.id), String(destino));
    if (Math.abs(destino - origem) < 0.02) {
      poe(destino);
      return;
    }
    poe(origem);
    setAndando(true);
    const para = anima(
      clamp(Math.abs(destino - origem) * 190, 600, 1900),
      (k) => poe(lerp(origem, destino, suave(k))),
      () => setAndando(false)
    );
    return () => {
      para();
      setAndando(false);
    };
  }, [trilha, linha, altura, alunoId, ativo]);

  return [cena, andando] as const;
};

// ---------------------------------------------------------------------------
// Quadro da tela inicial
// ---------------------------------------------------------------------------
/** Parada da Rota que cai nesta montanha: o mesmo número aparece na lista. */
export interface ParadaNaMontanha {
  n: number;
  mod: number;
  /** null = revisão (fica na bandeira). */
  etapa: number | null;
  feita: boolean;
}

export const MontanhaQuadro = ({ trilha, lugar, alunoId, aqui, neutra = false, paradas = [] }: {
  trilha: Trilha;
  /** Posição na grade: continua a serra do vizinho. */
  lugar: number;
  alunoId: number;
  /** É a matéria em que o aluno está agora. */
  aqui: boolean;
  neutra?: boolean;
  paradas?: ParadaNaMontanha[];
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const [ref, m] = useMedida();
  // O cume deixa lugar para o boneco e a placa "Você" em cima dele.
  const caixa = useMemo<Caixa | null>(
    () => m && { x0: m.W * 0.1, x1: m.W * 0.86 * paletaDa(trilha.id).cume, y0: m.H * 0.86, y1: Math.max(m.H * 0.27, clamp(m.H * 0.17, 50, 70) + 44), xr: m.W * 1.06 },
    [m, trilha.id]
  );
  const linha = useMemo(() => caixa && montaLinha(trilha, caixa), [trilha, caixa]);
  const altura = m ? clamp(m.H * 0.17, 50, 70) : 60;
  const [cena] = useCaminhada(trilha, linha, altura, alunoId, false);
  // O boneco e a placa "Você" ficam à esquerda da bandeira do topo: o que vai sobre ela desvia.
  const eu = aqui && !neutra && linha ? pontoDoBoneco(linha, lugarDo(trilha, linha), altura * 0.62) : null;
  const desvia = (x: number, meia: number) => (eu && eu[0] < x && x - eu[0] < 30 + meia ? eu[0] + 32 + meia : x);
  const parada = linha && pontoDoBoneco(linha, lugarDo(trilha, linha), 34);
  const pausada = !neutra && !aqui && trilha.comecou && trilha.proxima !== null;
  // Uma etiqueta por bandeira caída; com muitas, só a mais alta, com o total.
  const naRota = new Set(paradas.filter((p) => p.etapa === null).map((p) => p.mod));
  const caidas = trilha.modulos.flatMap((x, k) => (x.bandeira === "caida" && !naRota.has(k) ? [{ k, n: x.revisoes.length }] : []));
  const etiquetas = caidas.length > 2 ? [{ k: caidas[caidas.length - 1].k, n: trilha.revisoes }] : caidas;

  // Número das paradas da rota: acima da bandeira a revisar ou logo abaixo do passo, sem encostar no anterior.
  const numeros: { n: number; x: number; y: number; feita?: boolean }[] = [];
  if (m && linha)
    for (const { n, mod, etapa, feita } of paradas) {
      const [a, b] = etapa === null ? [0, 0] : linha.trechos[mod][etapa];
      const [px, py] = etapa === null ? linha.pontos[linha.bandeiras[mod]] : pontoEm(linha.pontos, lerp(a, b, 0.62));
      let x = clamp(etapa === null ? desvia(px, 13) : px + 14, 16, m.W - 16);
      let y = Math.max(6, py + (etapa === null ? -58 : 10));
      const antes = numeros[numeros.length - 1];
      if (antes && Math.hypot(x - antes.x, y - antes.y) < 34) {
        x = clamp(antes.x + 32, 16, m.W - 16);
        y = Math.min(y, antes.y - 10);
      }
      numeros.push({ n, x, y, feita });
    }

  return (
    <div ref={ref} className="mon-quadro" data-quadro="">
      {m && caixa && linha && parada && (
        <div ref={cena} className="mon-cena">
          <Cenario trilha={trilha} linha={linha} caixa={caixa} W={m.W} H={m.H} lugar={lugar} grande={false} neutra={neutra} />
          {aqui && !neutra && (
            <>
              <span data-boneco="" className="tri-boneco"><Caminhante altura={altura} /></span>
              <span data-voce="" className="tri-voce">{t("Você", "You")}</span>
            </>
          )}
          {pausada && (
            <>
              <svg className="mon-barraca" width="28" height="22" viewBox="-22 -30 44 32" style={{ transform: `translate(${parada[0]}px, ${parada[1] - 19}px)` }}>
                <path d="M-20 0L0-28L20 0Z" fill="#fbfaf5" stroke="#14161a" strokeWidth="2.6" strokeLinejoin="round" />
                <path d="M-6 0L0-17L6 0Z" fill="#14161a" />
              </svg>
              {/* Dentro da montanha, à direita da trilha, para não cobri-la. Com a parada da
                  rota ali, o número diz mais que "em pausa". */}
              {paradas.length === 0 && <span className="tri-rotulo" style={{ transform: `translate(${parada[0] - 8}px, ${parada[1] + 8}px)` }}>{t("Em pausa", "Paused")}</span>}
            </>
          )}
          {!neutra &&
            etiquetas.map(({ k, n }) => {
              const [x, y] = linha.pontos[linha.bandeiras[k]];
              return (
                <span key={k} className="tri-rotulo" style={{ transform: `translate(${clamp(desvia(x, 42), 48, m.W - 48)}px, ${Math.max(4, y - 56)}px) translateX(-50%)` }}>
                  {plural(n, lang, ["revisão", "revisões"], ["review", "reviews"])}
                </span>
              );
            })}
          {numeros.map(({ n, x, y, feita }) => (
            <span key={n} className={`tri-num mon-num${feita ? " feita" : ""}`} style={{ transform: `translate(${x}px, ${y}px) translateX(-50%)` }}>
              {n}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Montanha grande, na página da matéria
// ---------------------------------------------------------------------------
interface Placa {
  k: number;
  x: number;
  y: number;
  w: number;
  /** Encosta na bandeira pela direita (senão, começa em `x`). */
  aDireita: boolean;
}

/** Placas das bandeiras: a do módulo atual, a do topo e as que couberem sem cobrir nada. */
const poePlacas = (trilha: Trilha, linha: Linha, m: Medida, larga: boolean, altura: number, minX: number): Placa[] => {
  // No celular a placa é só "Módulo 2": o nome inteiro está no painel, logo embaixo.
  const w = larga ? 196 : 82;
  const eu = pontoEm(linha.pontos, lugarDo(trilha, linha));
  const ocupado = [{ x: eu[0] - 46, y: eu[1] - altura - 36, w: 92, h: altura + 40 }];
  const ultimo = trilha.modulos.length - 1;
  const ordem = [ultimo, trilha.posicao.mod, ...trilha.modulos.map((_, k) => k)].filter((k, i, a) => a.indexOf(k) === i);
  const placas: Placa[] = [];
  ordem.forEach((k) => {
    if (placas.length >= 4) return;
    const [fx, fy] = linha.pontos[linha.bandeiras[k]];
    // Nome longo ocupa duas linhas; a placa termina acima do platô, sem encostar na trilha.
    const h = larga ? (k === trilha.proxima?.mod ? 34 : trilha.modulos[k].ova.ova_name.length > 21 ? 82 : 62) : 28;
    const x = clamp(fx - w - (larga ? 14 : 8), minX, m.W - w - 8);
    // Sem espaço ao lado (o painel está ali), a placa vai para cima da bandeira, sem cobri-la.
    const emCima = x + w > fx - 6;
    const livre = (emCima ? [fy - h - 56, fy - h - 80] : [fy - h - 10, fy - h - 34, fy - h - 64]).find((y) => {
      const topo = Math.max(8, y);
      return !ocupado.some((o) => x < o.x + o.w && x + w > o.x && topo < o.y + o.h && topo + h > o.y);
    });
    if (livre === undefined) return;
    const y = Math.max(8, livre);
    ocupado.push({ x, y, w, h });
    placas.push({ k, x, y, w, aDireita: !emCima });
  });
  return placas;
};

export const MontanhaGrande = ({ trilha, alunoId, larga, reservado, festa = false }: {
  trilha: Trilha;
  alunoId: number;
  /** Contêiner largo: o painel fica por cima, à esquerda, e a montanha começa depois dele. */
  larga: boolean;
  /** px ocupados pelo painel à esquerda (só na versão larga). */
  reservado: number;
  festa?: boolean;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const [ref, m] = useMedida();
  const caixa = useMemo<Caixa | null>(() => {
    if (!m) return null;
    const x0 = larga ? reservado + 40 : 26;
    return {
      x0,
      x1: larga ? Math.min(m.W * 0.86, x0 + m.H * 1.2) : m.W * 0.82,
      y0: m.H * 0.86,
      y1: m.H * (larga ? 0.24 : 0.32),
      xr: m.W * 1.05
    };
  }, [m, larga, reservado]);
  const linha = useMemo(() => caixa && montaLinha(trilha, caixa), [trilha, caixa]);
  const altura = larga ? clamp((m?.H ?? 560) * 0.14, 70, 92) : 60;
  const [cena, andando] = useCaminhada(trilha, linha, altura, alunoId, true);
  // Rótulos só depois da caminhada: durante, eles cruzariam o caminho do boneco.
  const [assentou, setAssentou] = useState(true);
  useEffect(() => setAssentou(!andando), [andando]);
  const placas = useMemo(
    () => (m && linha ? poePlacas(trilha, linha, m, larga, altura, larga ? reservado + 8 : 8) : []),
    [m, linha, trilha, larga, altura, reservado]
  );
  // Os nomes dos passos ficam no trecho que o aluno vai fazer agora.
  const trecho = trilha.proxima;

  return (
    <div ref={ref} className="mon-tela">
      {m && caixa && linha && (
        <div ref={cena} className="mon-cena">
          <Cenario trilha={trilha} linha={linha} caixa={caixa} W={m.W} H={m.H} lugar={0} grande neutra={false} />
          {placas.map(({ k, x, y, w, aDireita }) => {
            const modulo = trilha.modulos[k];
            const lugar = aDireita ? `translate(${x + w}px, ${y}px) translateX(-100%)` : `translate(${x}px, ${y}px)`;
            return (
              <div key={k} className={`mon-placa${larga ? "" : " curta"}`} style={{ maxWidth: w, transform: lugar }} aria-hidden="true">
                {/* O módulo de agora já tem o nome no painel ao lado. */}
                {(!larga || k !== trecho?.mod) && <b>{larga ? modulo.ova.ova_name : t(`Módulo ${k + 1}`, `Module ${k + 1}`)}</b>}
                <span>
                  {modulo.bandeira === "caida"
                    ? plural(modulo.revisoes.length, lang, ["revisão", "revisões"], ["review", "reviews"])
                    : modulo.bandeira === "feita"
                      ? t(`Módulo ${k + 1} concluído`, `Module ${k + 1} completed`)
                      : t(`Fim do módulo ${k + 1}`, `End of module ${k + 1}`)}
                </span>
              </div>
            );
          })}
          {trecho &&
            assentou &&
            trilha.modulos[trecho.mod].etapas.map((e, j) => {
              if (!larga && j !== trecho.etapa) return null;
              const [a, b] = linha.trechos[trecho.mod][j];
              const [x, y] = pontoEm(linha.pontos, (a + b) / 2);
              const [fx, fy] = linha.pontos[b];
              const quiz = e.tipo === "quiz";
              return (
                <Fragment key={e.tipo}>
                  {/* O ponto marca onde o passo termina; o do quiz é a própria bandeira. */}
                  {!quiz && <i className="mon-ponto" aria-hidden="true" style={{ transform: `translate(${fx}px, ${fy}px) translate(-50%, -50%)` }} />}
                  <span className="tri-rotulo mon-etapa" aria-hidden="true" style={{ transform: `translate(${x + (quiz ? 16 : 10)}px, ${y + (quiz ? -12 : 14)}px)` }}>
                    {nomeDaEtapa(e.tipo, t)}
                  </span>
                </Fragment>
              );
            })}
          <span data-boneco="" className="tri-boneco">
            <Caminhante altura={altura} andando={andando} pose={festa && !andando ? "festa" : "anda"} />
          </span>
          <span data-voce="" className="tri-voce" aria-hidden="true">{t("Você", "You")}</span>
        </div>
      )}
    </div>
  );
};

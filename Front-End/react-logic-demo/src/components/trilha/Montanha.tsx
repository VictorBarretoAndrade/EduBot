/*
A montanha de uma matéria, no quadro da tela inicial (variante "quadro") e na página da
matéria (variante "grande"). O desenho sai de modelo.ts + paisagem.ts; aqui ficam o SVG,
o boneco e a caminhada.

O boneco lembra onde estava na última vez que o aluno viu a montanha: quem volta de uma
leitura vê a caminhada do ponto antigo até o novo. O SVG é decorativo (aria-hidden); quem
usa a peça dá o mesmo conteúdo em texto.
*/
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import { plural } from "../../services/format";
import { safeGet, safeSet } from "../../services/storage";
import { Caminhante } from "./Caminhante";
import { anima, clamp, lerp, paletaDa, suave, type EstadoBandeira, type TipoEtapa, type Trilha } from "./modelo";
import { feitoAte, lugarDo, montaLinha, montaPaisagem, pontoEm, traco, type Caixa, type Linha, type Ponto } from "./paisagem";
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
  const cores = paletaDa(trilha.id).camadas;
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
      {(grande || lugar === 0) && <circle cx={W * (grande ? 0.5 : 0.26)} cy={H * 0.17} r={grande ? 34 : 20} fill="var(--sol)" />}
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
      <path d={p.silhueta} fill={cores[0]} />
      <g clipPath={`url(#rec${id})`}>
        {p.faixas.map((d, k) => (
          <g key={k}>
            <path d={d} fill="#14161a" opacity=".13" transform={`translate(0 ${5 * p.escala})`} />
            <path d={d} fill={cores[k + 1]} />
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
      const [x, y] = pontoEm(linha.pontos, u);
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
export const MontanhaQuadro = ({ trilha, lugar, alunoId, aqui, neutra = false }: {
  trilha: Trilha;
  /** Posição na grade: continua a serra do vizinho. */
  lugar: number;
  alunoId: number;
  /** É a matéria em que o aluno está agora. */
  aqui: boolean;
  neutra?: boolean;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const [ref, m] = useMedida();
  const caixa = useMemo<Caixa | null>(
    () => m && { x0: m.W * 0.1, x1: m.W * 0.76, y0: m.H * 0.86, y1: m.H * 0.27, xr: m.W * 1.06 },
    [m]
  );
  const linha = useMemo(() => caixa && montaLinha(trilha, caixa), [trilha, caixa]);
  const altura = m ? clamp(m.H * 0.17, 50, 70) : 60;
  const [cena] = useCaminhada(trilha, linha, altura, alunoId, false);
  const parada = linha && pontoEm(linha.pontos, lugarDo(trilha, linha));
  const pausada = !neutra && !aqui && trilha.comecou && trilha.proxima !== null;
  // Uma etiqueta por bandeira caída; com muitas, só a mais alta, com o total.
  const caidas = trilha.modulos.flatMap((x, k) => (x.bandeira === "caida" ? [{ k, n: x.revisoes.length }] : []));
  const etiquetas = caidas.length > 2 ? [{ k: caidas[caidas.length - 1].k, n: trilha.revisoes }] : caidas;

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
              <span className="tri-rotulo" style={{ transform: `translate(${parada[0] + 14}px, ${parada[1] + 8}px) translateX(-50%)` }}>{t("Em pausa", "Paused")}</span>
            </>
          )}
          {!neutra &&
            etiquetas.map(({ k, n }) => {
              const [x, y] = linha.pontos[linha.bandeiras[k]];
              return (
                <span key={k} className="tri-rotulo" style={{ transform: `translate(${clamp(x, 48, m.W - 48)}px, ${Math.max(4, y - 56)}px) translateX(-50%)` }}>
                  {plural(n, lang, ["revisão", "revisões"], ["review", "reviews"])}
                </span>
              );
            })}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Montanha grande, na página da matéria
// ---------------------------------------------------------------------------
const nomeEtapa = (tipo: TipoEtapa, t: ReturnType<typeof useT>) =>
  tipo === "leitura" ? t("Leitura", "Reading") : tipo === "atividades" ? t("Atividades", "Activities") : "Quiz";

interface Placa {
  k: number;
  x: number;
  y: number;
  w: number;
}

/** Placas das bandeiras: a do módulo atual, a do topo e as que couberem sem cobrir nada. */
const poePlacas = (trilha: Trilha, linha: Linha, m: Medida, larga: boolean, altura: number, minX: number): Placa[] => {
  const w = larga ? 196 : 132;
  const eu = pontoEm(linha.pontos, lugarDo(trilha, linha));
  const ocupado = [{ x: eu[0] - 46, y: eu[1] - altura - 36, w: 92, h: altura + 40 }];
  const ultimo = trilha.modulos.length - 1;
  const ordem = [ultimo, trilha.posicao.mod, ...trilha.modulos.map((_, k) => k)].filter((k, i, a) => a.indexOf(k) === i);
  const placas: Placa[] = [];
  ordem.forEach((k) => {
    if (placas.length >= (larga ? 4 : 2)) return;
    const [fx, fy] = linha.pontos[linha.bandeiras[k]];
    // Nome longo ocupa duas linhas; a placa termina acima do platô, sem encostar na trilha.
    const duas = trilha.modulos[k].ova.ova_name.length > (larga ? 21 : 13);
    const h = (larga ? 62 : 58) + (duas ? 20 : 0);
    const x = clamp(fx - w - (larga ? 14 : 8), minX, m.W - w - 8);
    const livre = [fy - h - 10, fy - h - 34, fy - h - 64].find((y) => {
      const topo = Math.max(8, y);
      return !ocupado.some((o) => x < o.x + o.w && x + w > o.x && topo < o.y + o.h && topo + h > o.y);
    });
    if (livre === undefined) return;
    const y = Math.max(8, livre);
    ocupado.push({ x, y, w, h });
    placas.push({ k, x, y, w });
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
      x1: larga ? Math.min(m.W * 0.88, x0 + m.H * 1.15) : m.W * 0.82,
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
          {placas.map(({ k, x, y, w }) => {
            const modulo = trilha.modulos[k];
            return (
              <div key={k} className="mon-placa" style={{ width: w, transform: `translate(${x}px, ${y}px)` }} aria-hidden="true">
                <b>{modulo.ova.ova_name}</b>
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
              const quiz = e.tipo === "quiz";
              return (
                <span key={e.tipo} className="tri-rotulo mon-etapa" aria-hidden="true" style={{ transform: `translate(${x + (quiz ? 16 : 6)}px, ${y + (quiz ? -12 : 18)}px)` }}>
                  {nomeEtapa(e.tipo, t)}
                </span>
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

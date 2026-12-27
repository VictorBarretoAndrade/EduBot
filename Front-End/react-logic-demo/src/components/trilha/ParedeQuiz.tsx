/*
A parede do quiz: uma agarra numerada por acerto, com a trilha passando por todas até a
bandeira. Só desenha: quem decide se o aluno subiu ou escorregou é o OvaQuiz (a correção
é no servidor).

Coordenadas: o "mundo" pode ser mais alto que o quadro (muitas questões); a
câmera desce ou sobe para manter o boneco à vista.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { Caminhante } from "./Caminhante";
import { anima, clamp, lerp, saida, sorteio, suave } from "./modelo";
import "./trilha.css";
import "./parede.css";

export interface ParedeQuizProps {
  /** Quantas agarras (uma por questão). */
  total: number;
  /** Quantas já foram conquistadas (acertos). */
  altura: number;
  /** Cada incremento faz o boneco escorregar e a corda segurar. */
  escorregoes: number;
  /** Escolhe o recorte da rocha: a mesma matéria tem sempre a mesma parede. */
  materiaId: number;
  /** A cor do módulo na montanha. */
  cor: string;
}

const PASSO_MINIMO = 28;
const QUEDA = 36;

export const ParedeQuiz = ({ total, altura, escorregoes, materiaId, cor }: ParedeQuizProps) => {
  const t = useT();
  const quadro = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  // Posição desenhada: `u` é a altura em agarras (fracionária durante a subida).
  const [u, setU] = useState(altura);
  const [dy, setDy] = useState(0);
  const uRef = useRef(altura);
  const escorregoesRef = useRef(escorregoes);

  useEffect(() => {
    const el = quadro.current;
    if (!el) return;
    const mede = () => setTam({ w: el.clientWidth, h: el.clientHeight });
    mede();
    const ro = new ResizeObserver(mede);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const de = uRef.current;
    if (de === altura) return;
    return anima(620, (k) => {
      uRef.current = lerp(de, altura, suave(k));
      setU(uRef.current);
    });
  }, [altura]);

  useEffect(() => {
    if (escorregoesRef.current === escorregoes) return;
    escorregoesRef.current = escorregoes;
    const cancela = anima(760, (k) => setDy(k < 0.3 ? QUEDA * saida(k / 0.3) : QUEDA * (1 - suave((k - 0.3) / 0.7))));
    return () => {
      cancela();
      setDy(0);
    };
  }, [escorregoes]);

  const { w, h } = tam;
  const n = Math.max(1, total);
  const largo = w >= 340 && h >= 400;
  const alturaBoneco = largo ? 88 : 56;
  const topoParede = alturaBoneco + 16;
  const primeiraAlta = topoParede + alturaBoneco + 24;
  const base = largo ? 40 : 20;
  const passo = Math.max((h - base - primeiraAlta) / n, PASSO_MINIMO);
  const mundo = Math.max(h, primeiraAlta + passo * n + base);
  const cx = w / 2;
  const largura = Math.min(420, w * 0.74);

  const ponto = (j: number): [number, number] => [
    cx + (j <= 0 || j >= n ? 0 : (j % 2 ? -1 : 1) * largura * 0.13),
    lerp(mundo - base, primeiraAlta, j / n)
  ];

  const rocha = useMemo(() => {
    const r = sorteio(materiaId * 977 + 41);
    const esquerda: [number, number][] = [];
    const direita: [number, number][] = [];
    for (let y = topoParede; y <= mundo + 46; y += 46) {
      esquerda.push([cx - largura / 2 + (r() - 0.5) * 34, y]);
      direita.push([cx + largura / 2 + (r() - 0.5) * 34, y]);
    }
    const linha = (p: [number, number][]) => p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
    const silhueta = `${linha([...esquerda, ...direita.reverse()])}Z`;
    const rachas = Array.from({ length: 9 }, () => {
      const x = cx + (r() - 0.5) * largura * 0.8;
      const y = lerp(topoParede + 30, mundo - 40, r());
      return linha([[x, y], [x + 18 * (r() - 0.5), y + 22], [x + 30 * (r() - 0.5), y + 44]]);
    }).join("");
    const base: [number, number][] = [];
    for (let x = 0; x <= w + 18; x += 18) base.push([x, mundo * 0.72 + Math.sin(x / 58) * 10]);
    const sombra = `${linha([[0, mundo + 50], ...base, [w + 18, mundo + 50]])}Z`;
    return { silhueta, rachas, sombra };
  }, [materiaId, w, cx, largura, mundo, topoParede]);

  const noTopo = total > 0 && altura >= total && u >= total;
  const [gx, gy] = [
    lerp(ponto(Math.floor(u))[0], ponto(Math.ceil(u))[0], u - Math.floor(u)),
    lerp(mundo - base, primeiraAlta, u / n)
  ];
  const pes = noTopo ? topoParede + 2 : gy + dy;
  // No recorte baixo do celular os pés ficam perto da borda, para a próxima agarra aparecer inteira.
  const camera = clamp(pes - h * (largo ? 0.68 : 0.84), 0, Math.max(0, mundo - h));
  // A trilha passa por dentro das agarras (logo acima das mãos, sem o chapéu cobrir) e chega à bandeira.
  const agarra = (j: number): [number, number] => [ponto(j)[0], ponto(j)[1] - alturaBoneco - 6];
  const trilha: [number, number][] = [[cx, mundo - 8], ...Array.from({ length: total }, (_, i) => agarra(i + 1)), [cx + largura * 0.26, topoParede + 4]];
  const risco = (p: [number, number][]) => p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const ate = Math.floor(u);
  const feito = u <= 0 ? [] : [...trilha.slice(0, ate + 1), ...(u > ate ? [[lerp(trilha[ate][0], trilha[ate + 1][0], u - ate), lerp(trilha[ate][1], trilha[ate + 1][1], u - ate)] as [number, number]] : [])];
  const ancora: [number, number] = [cx + 30, topoParede + 4];
  const bandeiraX = cx + largura * 0.26;
  const clip = `parede-rocha-${materiaId}`;

  return (
    <div
      ref={quadro}
      className="parede-cena"
      role="img"
      aria-label={t(
        `Parede de escalada. Você subiu ${altura} de ${total} agarras.${altura >= total && total > 0 ? " Você está no topo." : ""}`,
        `Climbing wall. You climbed ${altura} of ${total} holds.${altura >= total && total > 0 ? " You are at the top." : ""}`
      )}
    >
      {w > 0 && h > 0 && (
        <div className="parede-mundo" style={{ height: mundo, transform: `translate3d(0, ${-camera}px, 0)` }}>
          <svg width={w} height={mundo} viewBox={`0 0 ${w} ${mundo}`} aria-hidden="true">
            <defs>
              <clipPath id={clip}>
                <path d={rocha.silhueta} />
              </clipPath>
            </defs>
            <path d={rocha.silhueta} fill={cor} />
            <g clipPath={`url(#${clip})`}>
              <path d={rocha.sombra} fill="#14161a" opacity="0.12" />
              <path d={`M${cx + largura * 0.24} 0H${w}V${mundo}H${cx + largura * 0.32}Z`} fill="#14161a" opacity="0.12" />
              <path d={rocha.rachas} fill="none" stroke="#14161a" strokeOpacity="0.32" strokeWidth="2" />
            </g>
            <path d={rocha.silhueta} className="parede-noite" />
            {/* A corda só existe durante a subida: é ela que segura no erro. */}
            {!noTopo && (
              <path
                className="parede-corda"
                d={`M${ancora[0]} ${ancora[1]}Q${gx + 34} ${lerp(ancora[1], pes, 0.6)} ${gx + 4} ${pes - alturaBoneco * 0.42}`}
              />
            )}
            <path className="parede-falta" d={risco(trilha)} />
            <path className="parede-feito" d={risco(noTopo ? trilha : feito)} />
            {Array.from({ length: total }, (_, i) => {
              const [x, y] = agarra(i + 1);
              return (
                <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} className={i < altura ? "parede-agarra feita" : "parede-agarra"}>
                  <path d="M-18 1Q-17-13 0-13T18-1Q16 13-1 13T-18 1Z" />
                  {i < altura ? <path className="visto" d="M-6 0.5L-1.5 5L7-4.5" /> : <text y="5" textAnchor="middle">{i + 1}</text>}
                </g>
              );
            })}
            <g transform={`translate(${bandeiraX} ${topoParede + 4})`}>
              <path className="parede-mastro" d="M0 0V-48" />
              <path className={noTopo ? "parede-pano parede-pano-feito" : "parede-pano"} d="M1-48L33-38L1-27Z" />
            </g>
          </svg>
          <span className="tri-boneco" style={{ transform: `translate3d(${gx - alturaBoneco / 3}px, ${pes - alturaBoneco}px, 0)` }}>
            <Caminhante pose={noTopo ? "festa" : "escala"} altura={alturaBoneco} />
          </span>
        </div>
      )}
    </div>
  );
};

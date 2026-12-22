/*
A parede do quiz: uma agarra por questão, bandeira no topo. Só desenha — quem
decide se o aluno subiu ou escorregou é o OvaQuiz (correção no servidor).

Coordenadas: o "mundo" pode ser mais alto que o quadro (muitas questões); a
câmera desce ou sobe para manter o boneco à vista.
*/
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { Caminhante } from "./Caminhante";
import { anima, clamp, lerp, paletaDa, saida, sorteio, suave } from "./modelo";
import "./trilha.css";
import "./parede.css";

export interface ParedeQuizProps {
  /** Quantas agarras (uma por questão). */
  total: number;
  /** Quantas já foram conquistadas (acertos). */
  altura: number;
  /** Cada incremento faz o boneco escorregar e a corda segurar. */
  escorregoes: number;
  /** Escolhe a paleta: a mesma matéria tem sempre a mesma parede. */
  materiaId: number;
}

const PASSO_MINIMO = 28;
const QUEDA = 36;

export const ParedeQuiz = ({ total, altura, escorregoes, materiaId }: ParedeQuizProps) => {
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
  const alturaBoneco = largo ? 88 : 64;
  const topoParede = alturaBoneco + 16;
  const primeiraAlta = topoParede + alturaBoneco + 6;
  const base = largo ? 40 : 28;
  const passo = Math.max((h - base - primeiraAlta) / n, PASSO_MINIMO);
  const mundo = Math.max(h, primeiraAlta + passo * n + base);
  const cx = w / 2;
  const largura = Math.min(420, w * 0.74);
  const paleta = paletaDa(materiaId).camadas;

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
    const faixas = [0.64, 0.3].map((f, j) => {
      const y = mundo * (1 - f);
      const q: [number, number][] = [];
      for (let x = 0; x <= w + 18; x += 18) q.push([x, y + Math.sin(x / 58 + j * 2) * 10]);
      return `${linha([[0, 0], ...q, [w + 18, 0]])}Z`;
    });
    return { silhueta, rachas, faixas };
  }, [materiaId, w, cx, largura, mundo, topoParede]);

  const noTopo = total > 0 && altura >= total && u >= total;
  const [gx, gy] = [
    lerp(ponto(Math.floor(u))[0], ponto(Math.ceil(u))[0], u - Math.floor(u)),
    lerp(mundo - base, primeiraAlta, u / n)
  ];
  const pes = noTopo ? topoParede + 2 : gy + dy;
  const camera = clamp(pes - h * 0.68, 0, Math.max(0, mundo - h));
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
            <path d={rocha.silhueta} fill={paleta[1]} />
            <g clipPath={`url(#${clip})`}>
              <path d={rocha.faixas[0]} fill={paleta[2]} />
              <path d={rocha.faixas[1]} fill={paleta[3]} />
              <path d={`M${cx + largura * 0.24} 0H${w}V${mundo}H${cx + largura * 0.32}Z`} fill="#14161a" opacity="0.12" />
              <path d={rocha.rachas} fill="none" stroke="#14161a" strokeOpacity="0.32" strokeWidth="2" />
            </g>
            <path d={rocha.silhueta} className="parede-noite" />
            {/* No topo ele já está de pé em cima da parede: sem corda. */}
            {!noTopo && (
              <path
                className="parede-corda"
                d={`M${ancora[0]} ${ancora[1]}Q${gx + 34} ${lerp(ancora[1], pes, 0.6)} ${gx + 4} ${pes - alturaBoneco * 0.42}`}
              />
            )}
            {Array.from({ length: total }, (_, i) => {
              const [x, y] = ponto(i + 1);
              return (
                <path
                  key={i}
                  className={i < altura ? "parede-agarra parede-agarra-feita" : "parede-agarra"}
                  d={`M${x - 15} ${y - alturaBoneco + 10}q4-13 16-12t15 9q-3 11-16 11t-15-8Z`}
                />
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

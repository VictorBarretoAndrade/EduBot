/*
A trilha de UM módulo, que é também a navegação dele: cada passo é uma coluna, com o
terreno em cima (leitura = encosta, atividades = degraus, quiz = paredão até a bandeira)
e o botão embaixo. A linha laranja e o boneco andam conforme o aluno lê.
*/
import { useEffect, useId, useMemo, useRef } from "react";
import { useT } from "../../i18n";
import { Marca } from "../ui/Relevo";
import { Caminhante } from "./Caminhante";
import { Bandeira, useMedida } from "./Montanha";
import { corDoModulo, lerp, sorteio, type TipoEtapa } from "./modelo";
import { pontoEm, traco, type Ponto } from "./paisagem";
import { serraDeFundo, sombraDaBase } from "./terreno";
import "./trilha.css";
import "./trecho.css";

export interface PassoDoModulo {
  tipo: TipoEtapa;
  /** 0 a 1. */
  p: number;
  nome: string;
  situacao: string;
}

const SOBE: Record<TipoEtapa, number> = { leitura: 0.38, atividades: 0.36, quiz: 1 };
const N = 16;

const montaTrecho = (tipos: TipoEtapa[], W: number, H: number, alto: number) => {
  const col = W / tipos.length;
  const y0 = H - 22;
  const y1 = alto + 8;
  const soma = tipos.reduce((s, x) => s + SOBE[x], 0);
  const sorte = sorteio(41);
  const inicio = alto * 0.45;
  const P: Ponto[] = [[inicio, y0]];
  let y = y0;
  tipos.forEach((tipo, i) => {
    const a = i === 0 ? inicio : i * col;
    const b = i === tipos.length - 1 ? W - Math.min(64, col * 0.42) : (i + 1) * col;
    const dy = ((y0 - y1) * SOBE[tipo]) / soma;
    for (let j = 1; j <= N; j++) {
      const f = j / N;
      const z = j < N ? (sorte() - 0.5) * 2.4 : 0;
      const sobe =
        tipo === "quiz"
          ? f < 0.44 ? f * 0.2 : f < 0.62 ? 0.088 + ((f - 0.44) / 0.18) * 0.88 : 0.968 + ((f - 0.62) / 0.38) * 0.032
          : tipo === "atividades" ? Math.min(1, (Math.floor(f * 3) + Math.min(1, ((f * 3) % 1) * 3.4)) / 3) : f;
      P.push([lerp(a, b, f), y - dy * sobe + z]);
    }
    y -= dy;
  });
  return P;
};

/** Qual módulo da matéria é este (0 = o primeiro): decide a cor, a mesma da montanha. */
export interface LugarNaMateria {
  materiaId: number;
  k: number;
  total: number;
}

const Cena = ({ lugar, passos }: { lugar: LugarNaMateria; passos: PassoDoModulo[] }) => {
  const id = useId().replace(/:/g, "");
  const [ref, m] = useMedida();
  const tipos = passos.map((x) => x.tipo).join();
  const alto = m && m.W < 520 ? 46 : 60;
  const g = useMemo(() => {
    if (!m) return null;
    const P = montaTrecho(tipos.split(",") as TipoEtapa[], m.W, m.H, alto);
    const chao = `${traco([[-6, m.H + 4], [-6, P[0][1]], ...P, [m.W + 6, P[P.length - 1][1]], [m.W + 6, m.H + 4]])}Z`;
    return { P, chao, sombra: sombraDaBase(m.W, m.H, m.H * 0.8), serra: serraDeFundo(m.W, m.H) };
  }, [m, tipos, alto]);
  // Abrir ou fechar o tutor muda a largura: o boneco vai junto, sem andar. Só o avanço anima.
  const largura = useRef<number | undefined>(undefined);
  const mesmaLargura = largura.current === m?.W;
  useEffect(() => {
    largura.current = m?.W;
  });

  const aberto = passos.findIndex((x) => x.p < 1);
  const completo = aberto < 0;
  const fim = passos.length * N;
  const onde = completo ? fim - 5 : (aberto + passos[aberto].p) * N;
  const eu = g && pontoEm(g.P, onde);
  return (
    <div ref={ref} className="tre-cena" aria-hidden="true">
      {m && g && eu && (
        <>
          <svg width={m.W} height={m.H} viewBox={`0 0 ${m.W} ${m.H}`}>
            <defs><clipPath id={`tre${id}`}><path d={g.chao} /></clipPath></defs>
            <path d={g.serra[0]} fill="var(--serra-1)" />
            <path d={g.serra[1]} fill="var(--serra-2)" />
            <g clipPath={`url(#tre${id})`}>
              <path d={g.chao} fill={corDoModulo(lugar.materiaId, lugar.k, lugar.total)} />
              <path d={g.sombra} fill="#14161a" opacity=".12" />
              <path d={g.chao} fill="var(--noite)" />
            </g>
            <path d={traco(g.P)} className="tre-falta" />
            {passos.map((x, i) => {
              const ate = (i + x.p) * N;
              if (x.p <= 0) return null;
              return <path key={x.tipo} className="tre-feito" d={traco([...g.P.slice(i * N, Math.floor(ate) + 1), pontoEm(g.P, Math.min(ate, fim))])} />;
            })}
            <Bandeira em={g.P[g.P.length - 1]} estado={completo ? "feita" : "falta"} escala={m.W < 520 ? 0.7 : 0.86} />
          </svg>
          <span className={`tri-boneco${mesmaLargura ? " tre-boneco" : ""}`} style={{ transform: `translate(${eu[0] - alto / 3}px, ${eu[1] - alto * 0.965}px)` }}>
            <Caminhante altura={alto} />
          </span>
        </>
      )}
    </div>
  );
};

export const TrechoModulo = ({ lugar, passos, ativo, comCena = true, onIr }: {
  lugar: LugarNaMateria;
  passos: PassoDoModulo[];
  ativo: TipoEtapa;
  comCena?: boolean;
  onIr: (tipo: TipoEtapa) => void;
}) => {
  const t = useT();
  const agora = passos.find((x) => x.p < 1)?.tipo;
  return (
    <div className="tre">
      {comCena && <Cena lugar={lugar} passos={passos} />}
      <nav data-guia="passos-modulo" aria-label={t("Passos do módulo", "Module steps")}>
        <ol className="tre-passos" style={{ gridTemplateColumns: `repeat(${passos.length}, minmax(0, 1fr))` }}>
          {passos.map((x) => (
            <li key={x.tipo}>
              <button type="button" data-guia={`passo-${x.tipo}`} aria-current={x.tipo === ativo ? "step" : undefined} onClick={() => onIr(x.tipo)}>
                <Marca estado={x.p >= 1 ? "feita" : x.tipo === agora ? "agora" : "falta"} />
                <span>
                  <b>{x.nome}</b>
                  <small>{x.situacao}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
};

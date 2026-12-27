/*
Curvas de nível de fundo (decorativas, aria-hidden): linhas em Curva, a cada 5 a curva
mestra, com deriva lenta de 60 s. Com "reduzir movimento", tudo parado. As curvas vêm de
relevoTopo.ts (gerado por design/relevo/gerador/build_app.py).
*/
import { TOPO_FAIXA } from "./relevoTopo";

export const TopoMap = ({ className = "" }: { variant?: "faixa"; className?: string }) => (
  <svg
    viewBox="0 0 1200 260"
    preserveAspectRatio="xMidYMid slice"
    className={`topo pointer-events-none absolute inset-0 h-full w-full ${className}`}
    aria-hidden="true"
  >
    <g className="deriva">
      {TOPO_FAIXA.map((c, i) => (
        <path key={i} d={c.d} className={c.em ? "em" : undefined} />
      ))}
    </g>
  </svg>
);

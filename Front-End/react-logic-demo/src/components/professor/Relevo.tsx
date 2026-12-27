/*
A montanha da matéria nas telas do professor: a mesma luz e a mesma cor por módulo da
montanha do aluno (corDoModulo), só que baixa e larga. Onde a cor muda, um módulo acaba. Sem
sol, nuvem nem pinheiro: aqui ela é marca da matéria (cartão, tabela) ou eixo de um gráfico.
*/
import { memo, useId, useMemo } from "react";
import { corDoModulo, lerp, sorteio, type Trilha } from "../trilha/modelo";
import { montaPaisagem, traco, type Linha, type Ponto } from "../trilha/paisagem";
import "../trilha/trilha.css";

export interface Perfil {
  W: number;
  H: number;
  /** Onde a trilha começa (0%) e termina (100%), e o fim do topo. */
  x0: number;
  x1: number;
  x2: number;
  y0: number;
  y1: number;
}

/** Pontos da linha em cada módulo. */
const PASSOS = 7;
/** Em cada módulo, uma encosta suave que termina em paredão, como leitura e quiz na trilha do aluno. */
const subida = (f: number, modulos: number) => {
  const p = f * modulos;
  const i = Math.min(modulos - 1, Math.floor(p));
  return lerp(f, (i + (p - i) ** 2.6) / modulos, 0.5);
};

/** A linha por onde se sobe: `x` cresce por igual do 0% ao 100%, e cada módulo tem a mesma largura. */
export const linhaDoPerfil = (subjectId: number, c: Perfil, modulos: number): Ponto[] => {
  const r = sorteio(subjectId * 977 + 13);
  const pontos: Ponto[] = [[c.x0 * 0.4, c.y0 + 1.5], [c.x0, c.y0]];
  const total = PASSOS * modulos;
  for (let k = 1; k <= total; k++) {
    const f = k / total;
    pontos.push([lerp(c.x0, c.x1, f), lerp(c.y0, c.y1, subida(f, modulos)) + (k % PASSOS ? (r() - 0.5) * 4 : 0)]);
  }
  pontos.push([c.x2, c.y1 + 1]);
  return pontos;
};

/** Altura da encosta em `x`. */
export const alturaEm = (pontos: Ponto[], x: number): number => {
  const i = pontos.findIndex((p) => p[0] >= x);
  if (i < 0) return pontos[pontos.length - 1][1];
  if (i === 0) return pontos[0][1];
  const [a, b] = [pontos[i - 1], pontos[i]];
  return lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0] || 1));
};

export const Relevo = memo(({ subjectId, perfil, pontos, modulos, trilha = false, className = "" }: {
  subjectId: number;
  perfil: Perfil;
  pontos: Ponto[];
  modulos: number;
  /** Desenha o caminho pontilhado sobre a encosta. */
  trilha?: boolean;
  className?: string;
}) => {
  const id = useId().replace(/:/g, "");
  const { W, H, x0, x1, y0, y1 } = perfil;
  const p = useMemo(() => {
    // paisagem.ts só lê o id da matéria, os pontos e onde cada módulo termina.
    const linha: Linha = { pontos, trechos: [], bandeiras: Array.from({ length: modulos }, (_, k) => 1 + (k + 1) * PASSOS) };
    return montaPaisagem({ id: subjectId } as Trilha, linha, { x0, x1, y0, y1, xr: W * 1.04 }, W, H, 0, false);
  }, [subjectId, pontos, modulos, W, H, x0, x1, y0, y1]);
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id={`ceu${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--ceu-alto)" }} />
          <stop offset=".85" style={{ stopColor: "var(--ceu-baixo)" }} />
        </linearGradient>
        <clipPath id={`rec${id}`}><path d={p.silhueta} /></clipPath>
      </defs>
      <rect width={W} height={H} fill={`url(#ceu${id})`} />
      <path d={p.silhueta} fill={corDoModulo(subjectId, 0, modulos)} />
      <g clipPath={`url(#rec${id})`}>
        {p.faixas.map((d, k) => (
          <g key={k}>
            <path d={d} fill="#14161a" opacity=".2" transform={`translate(0 ${6 * p.escala})`} />
            <path d={d} fill={corDoModulo(subjectId, k + 1, modulos)} />
          </g>
        ))}
        <path d={p.sombra} fill="#14161a" opacity=".15" />
      </g>
      <path d={p.silhueta} fill="var(--noite)" />
      {trilha && <path d={traco(pontos.slice(1))} fill="none" stroke="rgb(var(--ink))" strokeWidth="2.6" strokeLinecap="round" strokeDasharray=".1 7" />}
    </svg>
  );
});
Relevo.displayName = "Relevo";

const FAIXA: Perfil = { W: 360, H: 84, x0: 26, x1: 236, x2: 268, y0: 74, y1: 20 };
const SELO: Perfil = { W: 60, H: 40, x0: 6, x1: 36, x2: 42, y0: 36, y1: 9 };

/** Marca da matéria: `faixa` no topo do cartão, `selo` ao lado do nome em lista. Sem saber
    quantos módulos a matéria tem, a montanha fica de uma cor só. */
export const MarcaMateria = ({ subjectId, tamanho, modulos = 1 }: { subjectId: number; tamanho: "faixa" | "selo"; modulos?: number }) => {
  const perfil = tamanho === "faixa" ? FAIXA : SELO;
  const n = Math.max(1, modulos);
  const pontos = useMemo(() => linhaDoPerfil(subjectId, perfil, n), [subjectId, perfil, n]);
  return <Relevo subjectId={subjectId} perfil={perfil} pontos={pontos} modulos={n} className={`prof-marca ${tamanho}`} />;
};

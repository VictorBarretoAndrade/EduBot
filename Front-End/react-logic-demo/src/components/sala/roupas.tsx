/*
Tronco, braços e roupa. O tronco é um contorno girado em torno do eixo e achatado; cada roupa é o
mesmo contorno com uma folga, então qualquer uma veste os dois corpos.
*/
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { clareza, mistura } from "../../services/avatar";
import type { Visual } from "./personagens";

const { lerp } = THREE.MathUtils;
const ACHATA = 0.64;

interface Corpo {
  perfil: THREE.Vector2[];
  /** Onde o braço se prende e a grossura dele. */
  ombro: number;
  braco: number;
  busto: number;
}
const contorno = (p: [number, number][]) => new THREE.SplineCurve(p.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(48);
const CORPOS: Record<string, Corpo> = {
  masculino: { perfil: contorno([[0.7, -3.1], [0.71, -2.6], [0.75, -2.1], [0.81, -1.76], [0.8, -1.5], [0.7, -1.29], [0.5, -1.14], [0.33, -1.03]]), ombro: 0.76, braco: 1, busto: 0 },
  feminino: { perfil: contorno([[0.76, -3.1], [0.66, -2.65], [0.6, -2.25], [0.67, -1.85], [0.71, -1.52], [0.63, -1.29], [0.46, -1.14], [0.31, -1.03]]), ombro: 0.67, braco: 0.86, busto: 0.075 }
};
export const corpoDe = (id: string) => CORPOS[id] ?? CORPOS.masculino;

const busto = (c: Corpo, a: number, y: number) =>
  c.busto * Math.exp(-Math.pow((Math.abs(a) - 0.46) / 0.34, 2)) * Math.exp(-Math.pow((y + 1.82) / 0.2, 2));

function raioEm({ perfil }: Corpo, y: number) {
  const i = perfil.findIndex((p) => p.y >= y);
  if (i <= 0) return perfil[i === 0 ? 0 : perfil.length - 1].x;
  const [a, b] = [perfil[i - 1], perfil[i]];
  return a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
}

/** Ponto na roupa, no ângulo `a` a partir da frente, e o giro para encarar para fora. */
function naRoupa(c: Corpo, a: number, y: number, fora: number): { position: [number, number, number]; "rotation-y": number } {
  const r = raioEm(c, y) + fora;
  return { position: [r * Math.sin(a), y, r * ACHATA * Math.cos(a) + busto(c, a, y)], "rotation-y": Math.atan2(Math.sin(a) * ACHATA, Math.cos(a)) };
}

interface Peca { folga: number; /** Abertura na frente. */ vao?: number; /** Só uma tira na frente, desta largura. */ tira?: number; /** Altura da borda de cima em cada ângulo. */ topo?: (a: number) => number; saia?: number }

function pecaDoTronco(c: Corpo, { folga, vao = 0, tira, topo, saia = 0 }: Peca) {
  const pontos = c.perfil.map((p) => new THREE.Vector2(p.x + folga, p.y + folga * 0.5));
  // No LatheGeometry o ângulo 0 aponta para +z, a frente do personagem.
  const g = tira ? new THREE.LatheGeometry(pontos, 6, -tira / 2, tira) : new THREE.LatheGeometry(pontos, 72, vao / 2, Math.PI * 2 - vao);
  const p = g.attributes.position;
  const [baixo, alto] = [pontos[0].y, pontos[pontos.length - 1].y];
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i));
    let y = p.getY(i);
    if (topo) y = baixo + ((y - baixo) / (alto - baixo)) * (topo(a) - baixo);
    const r = raioEm(c, y - folga * 0.5) + folga + saia * Math.pow(Math.max(0, -2.25 - y), 1.3);
    p.setXYZ(i, r * Math.sin(a), y, r * ACHATA * Math.cos(a) + busto(c, a, y));
  }
  g.computeVertexNormals();
  return g;
}

/** Gola virada, aberta na frente. */
function geometriaDaGola(abre: number, folga = 0) {
  const perfil = [[0.36, -1.1], [0.38, -0.93], [0.43, -0.9], [0.51, -1.02], [0.6, -1.19]].map(([r, y]) => new THREE.Vector2(r + folga, y));
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(perfil).getPoints(20), 48, abre / 2, Math.PI * 2 - abre);
  g.scale(1, 1, 0.9);
  g.computeVertexNormals();
  return g;
}

/** Pele. A sombra come os tons escuros e puxa para o laranja: eles ganham um pouco de luz própria,
    mais neutra, para ficarem do tom que a pessoa escolheu. */
export function Pele({ cor }: { cor: string }) {
  const escura = 1 - THREE.MathUtils.smoothstep(clareza(cor), 0.3, 0.66);
  return <meshStandardMaterial color={mistura(cor, "#564745", 0.22 * escura)} roughness={0.62 + 0.12 * escura} emissive={mistura(cor, "#6d5a62", 0.4)} emissiveIntensity={0.3 * escura} />;
}

const Tecido = ({ cor }: { cor: string }) => <meshStandardMaterial color={cor} roughness={0.92} side={THREE.DoubleSide} />;

export function Tronco({ visual }: { visual: Visual }) {
  const { roupa, corRoupa, corDetalhe, camiseta } = visual;
  const c = corpoDe(visual.corpo);
  const g = useMemo(() => ({
    // O que está por baixo: a camiseta, ou a pele no decote do vestido.
    dentro: pecaDoTronco(c, { folga: 0 }),
    fora: roupa === "jaqueta" ? pecaDoTronco(c, { folga: 0.05, vao: 0.85 })
      : roupa === "vestido" ? pecaDoTronco(c, { folga: 0.04, saia: 0.5, topo: (a) => -1.2 - 0.27 * Math.pow(Math.max(0, Math.cos(a)), 3) })
      : roupa === "jardineira" ? pecaDoTronco(c, { folga: 0.045 })
      : pecaDoTronco(c, { folga: 0.05 }),
    // Peitilho da jardineira: sobe na frente e fica baixo dos lados e atrás.
    peitilho: roupa === "jardineira" ? pecaDoTronco(c, { folga: 0.075, topo: (a) => (Math.abs(a) < 0.62 ? -1.62 : -2.12) }) : null,
    botoes: roupa === "camisa" ? pecaDoTronco(c, { folga: 0.066, tira: 0.2, topo: () => -1.2 }) : null,
    alcas: roupa === "jardineira" ? [-1, 1].map((k) => geometriaDaAlca(c, k)) : [],
    gola: roupa === "jaqueta" ? geometriaDaGola(1.1) : roupa === "camisa" ? geometriaDaGola(0.36, -0.015) : null
  }), [c, roupa]);
  useEffect(() => () => Object.values(g).flat().forEach((x) => x?.dispose()), [g]);

  const pano = <Tecido cor={corRoupa} />;
  const metal = <meshStandardMaterial color={corDetalhe} metalness={0.7} roughness={0.35} />;
  const claro = <meshStandardMaterial color={corDetalhe} roughness={0.8} />;
  return (
    <>
      <mesh geometry={g.dentro} castShadow receiveShadow>{roupa === "vestido" ? <Pele cor={visual.pele} /> : <Tecido cor={camiseta} />}</mesh>
      <mesh geometry={g.fora} castShadow receiveShadow><Tecido cor={roupa === "jardineira" ? camiseta : corRoupa} /></mesh>

      {roupa === "jaqueta" && [-1, 1].map((k) => (
        <group key={k} {...naRoupa(c, k * 0.86, -1.88, 0.075)}>
          <mesh castShadow><boxGeometry args={[0.27, 0.26, 0.04]} />{pano}</mesh>
          <mesh position={[0, 0.08, 0.025]} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.024, 0.024, 0.02, 16]} />{metal}</mesh>
        </group>
      ))}
      {roupa === "jaqueta" && [-1.5, -1.85, -2.2, -2.55].map((y) => (
        <group key={y} {...naRoupa(c, 0.52, y, 0.065)}><mesh rotation-x={Math.PI / 2}><cylinderGeometry args={[0.03, 0.03, 0.03, 18]} />{metal}</mesh></group>
      ))}
      {g.gola && <mesh geometry={g.gola} castShadow>{pano}</mesh>}

      {g.botoes && <mesh geometry={g.botoes} receiveShadow>{pano}</mesh>}
      {roupa === "camisa" && [-1.42, -1.72, -2.02, -2.32, -2.62].map((y) => (
        <group key={y} {...naRoupa(c, 0, y, 0.05)}>
          <mesh position={[0, 0, 0.018]} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.027, 0.027, 0.016, 18]} />{claro}</mesh>
        </group>
      ))}

      {(roupa === "camiseta" || roupa === "jardineira") && (
        <mesh position={[0, -1.07, 0.01]} rotation-x={Math.PI / 2 + 0.08} scale={[1, 0.9, 1]}><torusGeometry args={[visual.corpo === "feminino" ? 0.36 : 0.38, 0.045, 14, 48]} /><Tecido cor={roupa === "camiseta" ? corRoupa : camiseta} /></mesh>
      )}

      {roupa === "moletom" && (
        <>
          <mesh position={[0, -1.2, -0.42]} rotation-x={0.35} scale={[0.5, 0.36, 0.2]} castShadow><sphereGeometry args={[1, 32, 24]} />{pano}</mesh>
          {/* Capuz caído em volta do pescoço e os cordões. */}
          <mesh position={[0, -1.08, -0.05]} rotation-x={Math.PI / 2 + 0.2} scale={[1, 0.88, 1.2]} castShadow receiveShadow><torusGeometry args={[0.4, 0.14, 20, 48]} />{pano}</mesh>
          {[-1, 1].map((k) => <mesh key={k} {...naRoupa(c, k * 0.17, -1.52, 0.062)} rotation-x={-0.06}><capsuleGeometry args={[0.019, 0.26, 4, 10]} />{claro}</mesh>)}
        </>
      )}

      {roupa === "jardineira" && g.peitilho && (
        <>
          <mesh geometry={g.peitilho} castShadow receiveShadow>{pano}</mesh>
          {g.alcas.map((alca, i) => <mesh key={i} geometry={alca} castShadow>{pano}</mesh>)}
          {[-1, 1].map((k) => <group key={k} {...naRoupa(c, k * 0.44, -1.7, 0.11)}><mesh rotation-x={Math.PI / 2}><cylinderGeometry args={[0.042, 0.042, 0.025, 20]} />{metal}</mesh></group>)}
          <mesh {...naRoupa(c, 0, -2.0, 0.1)}><boxGeometry args={[0.3, 0.24, 0.03]} />{pano}</mesh>
        </>
      )}

      {roupa === "vestido" && (
        <mesh position={[0, -2.25, 0]} scale={[1, 1, ACHATA]}><cylinderGeometry args={[raioEm(c, -2.2) + 0.055, raioEm(c, -2.3) + 0.055, 0.11, 56, 1, true]} /><Tecido cor={corDetalhe} /></mesh>
      )}
    </>
  );
}

/** Alça da jardineira: uma fita do peitilho às costas, por cima do ombro. */
function geometriaDaAlca(c: Corpo, lado: number) {
  const ponto = (s: number) => new THREE.Vector3(...naRoupa(c, lado * lerp(0.42, Math.PI - 0.42, s), lerp(s < 0.5 ? -1.72 : -2.2, -1.13, Math.pow(Math.sin(Math.PI * s), 0.7)), 0.07).position);
  const passos = 48;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= passos; i++) {
    const s = i / passos;
    const p = ponto(s);
    const reta = ponto(Math.min(1, s + 0.01)).sub(ponto(Math.max(0, s - 0.01))).normalize();
    const fora = new THREE.Vector3(p.x, 0.35 * Math.sin(Math.PI * s), p.z / (ACHATA * ACHATA)).normalize();
    const lateral = reta.clone().cross(fora).normalize();
    for (const [l, f] of [[-0.06, 0], [-0.05, 0.03], [0.05, 0.03], [0.06, 0]]) {
      const q = p.clone().addScaledVector(lateral, l).addScaledVector(fora, f);
      pos.push(q.x, q.y, q.z);
    }
    if (i < passos) for (let k = 0; k < 3; k++) { const a = i * 4 + k; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------- braços ---------- */

const CURTA = new Set(["camiseta", "vestido", "jardineira"]);

/** Braço do ombro ao punho; `cotovelo` dobra a parte de baixo. A mão entra por `children`. */
export function Braco({ visual, cotovelo, children }: { visual: Visual; cotovelo: React.RefObject<THREE.Group>; children: React.ReactNode }) {
  const f = corpoDe(visual.corpo).braco;
  const curta = CURTA.has(visual.roupa);
  const pano = <Tecido cor={visual.roupa === "jardineira" ? visual.camiseta : visual.corRoupa} />;
  const pele = <Pele cor={visual.pele} />;
  const deBaixo = curta ? pele : pano;
  return (
    <group scale={[f, 1, f]}>
      <mesh castShadow><sphereGeometry args={[0.235, 28, 22]} />{pano}</mesh>
      {curta ? (
        <>
          <mesh position={[0, -0.21, 0]} castShadow><cylinderGeometry args={[0.235, 0.232, 0.42, 28, 1, true]} />{pano}</mesh>
          <mesh position={[0, -0.41, 0]} rotation-x={Math.PI / 2}><torusGeometry args={[0.218, 0.018, 10, 32]} />{pano}</mesh>
          <mesh position={[0, -0.45, 0]} castShadow><cylinderGeometry args={[0.18, 0.15, 0.6, 28]} />{pele}</mesh>
        </>
      ) : <mesh position={[0, -0.37, 0]} castShadow><cylinderGeometry args={[0.235, 0.19, 0.74, 28]} />{pano}</mesh>}
      <group ref={cotovelo} position={[0, -0.74, 0]}>
        <mesh castShadow><sphereGeometry args={[curta ? 0.15 : 0.19, 24, 18]} />{deBaixo}</mesh>
        {curta ? <mesh position={[0, -0.33, 0]} castShadow><cylinderGeometry args={[0.15, 0.105, 0.66, 24]} />{pele}</mesh> : (
          <>
            <mesh position={[0, -0.27, 0]} castShadow><cylinderGeometry args={[0.19, 0.155, 0.54, 24]} />{pano}</mesh>
            <mesh position={[0, -0.52, 0]} castShadow><cylinderGeometry args={[0.172, 0.172, 0.12, 24, 1, true]} />{pano}</mesh>
            <mesh position={[0, -0.55, 0]} rotation-x={Math.PI / 2}><circleGeometry args={[0.17, 24]} /><meshStandardMaterial color="#1d2430" side={THREE.DoubleSide} /></mesh>
          </>
        )}
        {children}
      </group>
    </group>
  );
}

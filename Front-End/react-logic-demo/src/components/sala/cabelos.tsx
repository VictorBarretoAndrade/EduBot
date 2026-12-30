/*
Os cabelos e o lenço, em formas simples.

Três peças resolvem quase tudo:
  - calota: a cabeça um pouco maior; abaixo da linha do cabelo ela some para dentro da pele;
  - massa: um volume atrás do rosto. A testa e as bochechas saem dele, e o encontro dos dois é a
    linha do cabelo;
  - tubo: rabo, tranças e mechas, com grossura que muda ao longo do caminho.
*/
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Visual } from "./personagens";
import { naPele } from "./rosto";

const { smoothstep, lerp } = THREE.MathUtils;
type Ponto = [number, number, number];

/* ---------- peças ---------- */

function deforma(g: THREE.BufferGeometry, f: (u: number, v: number, w: number) => Ponto) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...f(p.getX(i), p.getY(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}

/** `linha`: altura em que o cabelo começa; `relevo`: quanto ele sai da cabeça. */
function calota(linha: (u: number, w: number) => number, relevo: (u: number, v: number, w: number) => number, macia = 0.14) {
  const g = new THREE.SphereGeometry(1, 120, 90);
  // Quanto cada ponto já é cabelo cheio: o degradê usa isto para ir da cor da pele à do cabelo.
  const p = g.attributes.position;
  const cheio = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const l = linha(p.getX(i), p.getZ(i));
    // Na testa a passagem é curta; dos lados e na nuca, longa.
    cheio[i] = smoothstep(p.getY(i), l - 0.02, l + lerp(0.5, 0.1, smoothstep(p.getZ(i), 0, 0.4)));
  }
  g.setAttribute("cheio", new THREE.BufferAttribute(cheio, 1));
  return deforma(g, (u, v, w) => {
    const l = linha(u, w);
    const r = 0.95 + smoothstep(v, l - macia * 0.36, l + macia * 0.64) * relevo(u, v, w);
    const [x, y, z] = naPele(u, v, w);
    return [x * r, y * r, z * r];
  });
}

/** Testa alta e nuca baixa, com uma risca leve para o lado. */
const linhaComum = (u: number, w: number) => (w > 0 ? 0.02 + 0.68 * Math.pow(w, 0.6) - 0.16 * u * w : nuca(0.02, w)) - costeleta(w);
/** Atrás da orelha a linha desce em "U" até perto do pescoço. */
const nuca = (daOrelha: number, w: number, ate = 0.74) => daOrelha - ate * Math.pow(-w, 0.75);
const costeleta = (w: number) => 0.3 * Math.exp(-Math.pow((w - 0.17) / 0.09, 2));
/** Cabelo puxado para trás: a testa aparece mais e as orelhas ficam livres. */
const linhaPresa = (_u: number, w: number) => (w > 0 ? 0.08 + 0.62 * Math.pow(w, 0.55) : nuca(0.08, w, 0.7));
/** Cabelo comprido repartido no meio: cobre as têmporas. */
const linhaRepartida = (u: number, w: number) => (w > 0 ? lerp(0.74, -0.35, smoothstep(Math.abs(u), 0.12, 1.1)) * Math.pow(w, 0.35) : -0.3);

interface Massa {
  topo: number;
  base: number;
  /** Meia largura e meia profundidade em cada altura (0 = topo, 1 = base). */
  larga: (s: number) => number;
  funda: (s: number) => number;
  centro: number;
  /** Nada passa deste z: é o que deixa o rosto livre. */
  frente: (y: number) => number;
  onda?: (ang: number, y: number) => number;
}
function massa(m: Massa) {
  return deforma(new THREE.SphereGeometry(1, 96, 72), (u, v, w) => {
    const s = (1 - v) / 2;
    const y = lerp(m.topo, m.base, s);
    // Em cima acompanha a cabeça, redondo; embaixo desce quase reto até a ponta.
    const gordo = v > 0 ? Math.sqrt(1 - Math.pow(v, 2.3)) : Math.pow(1 - Math.pow(-v, 5), 0.4);
    const n = Math.hypot(u, w) || 1;
    const ang = Math.atan2(u, -w);
    const r = gordo * (1 + (m.onda?.(ang, y) ?? 0));
    const z = m.centro + (w / n) * m.funda(s) * r;
    const teto = m.frente(y);
    // Encosta no limite aos poucos, para a borda sair redonda.
    return [(u / n) * m.larga(s) * r, y, z > teto - 0.18 ? teto - 0.18 * Math.exp(-(z - teto + 0.18) / 0.18) : z];
  });
}

function tubo(pontos: Ponto[], raio: (s: number) => number, passos = 40, lados = 14) {
  const curva = new THREE.CatmullRomCurve3(pontos.map((p) => new THREE.Vector3(...p)));
  const { normals, binormals } = curva.computeFrenetFrames(passos);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= passos; i++) {
    const s = i / passos;
    const c = curva.getPoint(s);
    // As pontas fecham em meia-lua.
    const r = raio(s) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, 1 - Math.min(s, 1 - s) * 12), 2)));
    for (let j = 0; j <= lados; j++) {
      const a = (j / lados) * Math.PI * 2;
      const d = normals[i].clone().multiplyScalar(Math.cos(a) * r).addScaledVector(binormals[i], Math.sin(a) * r);
      pos.push(c.x + d.x, c.y + d.y, c.z + d.z);
      if (i < passos && j < lados) {
        const q = i * (lados + 1) + j;
        idx.push(q, q + 1, q + lados + 1, q + 1, q + lados + 2, q + lados + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Cacho em espiral: um tubo que dá voltas em torno do caminho. */
function espiral(pontos: Ponto[], voltas: number, giro: number, grossura: number, fase: number) {
  const caminho = new THREE.CatmullRomCurve3(pontos.map((p) => new THREE.Vector3(...p)));
  const passos = Math.round(voltas * 9);
  const { normals, binormals } = caminho.computeFrenetFrames(passos);
  const dentro: Ponto[] = [];
  for (let i = 0; i <= passos; i++) {
    const s = i / passos;
    const c = caminho.getPointAt(s);
    const a = fase + s * voltas * Math.PI * 2;
    // Rente à raiz, solto no meio, mais fino na ponta.
    const r = giro * Math.min(1, s * 5) * (1 - 0.35 * s);
    c.addScaledVector(normals[i], Math.cos(a) * r).addScaledVector(binormals[i], Math.sin(a) * r);
    dentro.push([c.x, c.y, c.z]);
  }
  return tubo(dentro, (s) => grossura * (1 - 0.35 * s), passos, 7);
}

/** Mecha chata: larga de frente, fina de lado. */
const mecha = (pontos: Ponto[], larga: (s: number) => number, chata = 2.2) =>
  deforma(tubo(pontos.map(([x, y, z]) => [x, y, z * chata] as Ponto), larga, 48, 18), (x, y, z) => [x, y, z / chata]);

/** Bolinhas espalhadas por igual numa superfície: cachos. */
function cachos(quantos: number, raio: number, onde: (u: number, v: number, w: number, i: number) => Ponto | null) {
  const bolas: THREE.BufferGeometry[] = [];
  const base = new THREE.IcosahedronGeometry(1, 2);
  for (let i = 0; i < quantos; i++) {
    const v = 1 - (2 * (i + 0.5)) / quantos;
    const a = i * 2.39996;
    const h = Math.sqrt(1 - v * v);
    const p = onde(h * Math.sin(a), v, h * Math.cos(a), i);
    if (!p) continue;
    // Três tamanhos, um pouco fora de fila.
    const r = raio * [0.86, 1, 1.12][i % 3];
    const fora = (n: number) => (((Math.sin(i * n) * 43758.5453) % 1) * raio) * 0.25;
    bolas.push(base.clone().scale(r, r, r).translate(p[0] + fora(78.2), p[1] + fora(37.7), p[2] + fora(4.4)));
  }
  base.dispose();
  const tudo = mergeGeometries(bolas);
  bolas.forEach((b) => b.dispose());
  return tudo;
}

function junta(partes: THREE.BufferGeometry[]) {
  const tudo = mergeGeometries(partes);
  partes.forEach((p) => p.dispose());
  return tudo;
}

/* ---------- estilos ---------- */

const fios = (u: number, w: number, f = 26) => 0.012 * Math.sin(Math.atan2(u, w) * f);

const ESTILOS: Record<string, () => THREE.BufferGeometry[]> = {
  curto: () => [calota(linhaComum, (u, v, w) => {
    const cacho = 0.03 * Math.sin(u * 9 + v * 5) * Math.sin(w * 8 - v * 6) + 0.012 * Math.sin(u * 19 - w * 13);
    const topete = 0.13 * Math.max(0, w) * smoothstep(v, 0.5, 0.85) * (1 + 0.5 * u);
    return 0.115 + 0.05 * Math.max(0, v) + topete + cacho;
  })],
  // Rente dos lados, alto e reto em cima.
  degrade: () => [calota((_u, w) => (w > 0 ? 0.1 + 0.58 * Math.pow(w, 0.5) : nuca(0.1, w, 0.78)) - costeleta(w), (u, v, w) => {
    const alto = smoothstep(v, 0.52, 0.72);
    return 0.068 + alto * (0.17 + 0.05 * w) + alto * 0.022 * Math.sin(u * 23 + w * 9) * Math.sin(w * 21);
  })],
  raspado: () => [calota((_u, w) => (w > 0 ? 0.06 + 0.62 * Math.pow(w, 0.5) : nuca(0.06, w)) - costeleta(w), () => 0.066, 0.05)],
  careca: () => [],
  cachos: () => [
    calota(linhaComum, () => 0.12),
    cachos(230, 0.135, (u, v, w) => {
      if (v < linhaComum(u, w) + 0.07) return null;
      const [x, y, z] = naPele(u, v, w);
      const r = 1.09 + 0.07 * Math.max(0, v);
      return [x * r, y * r, z * r];
    })
  ],
  // Uma peça só: a testa abre redonda e o volume cresce por igual.
  afro: () => [
    calota((u, w) => (w > 0 ? -0.08 + 0.72 * Math.pow(w, 0.55) : nuca(-0.08, w, 0.56)), (u, v, w) => {
      const crespo = 0.03 * Math.sin(u * 21 + 1) * Math.sin(v * 23) * Math.sin(w * 22 + 2) + 0.016 * Math.sin(u * 41 + v * 13) * Math.sin(w * 39 - v * 33);
      return 0.4 + 0.06 * Math.max(0, v) + crespo * 1.3;
    }, 0.36)
  ],
  chanel: () => [
    // Franja reta na altura da sobrancelha.
    calota((u, w) => (w > 0 ? lerp(-0.2, 0.52, Math.pow(w, 0.4)) : -0.4), (u, v, w) => 0.13 + 0.03 * Math.max(0, v) + fios(u, w)),
    massa({ topo: 1.17, base: -0.98, centro: -0.12, larga: (s) => 1.02 + 0.07 * Math.sin(Math.PI * s), funda: () => 0.98, frente: (y) => 0.34 - 0.14 * smoothstep(y, 0.1, 0.9), onda: (a, y) => 0.012 * Math.sin(a * 24) * smoothstep(-y, -0.8, 0.4) })
  ],
  liso: () => [
    calota(linhaRepartida, (u, v, w) => 0.12 + 0.02 * Math.max(0, v) - 0.05 * Math.exp(-Math.pow(u / 0.05, 2)) * Math.max(0, v) + fios(u, w)),
    massa({ topo: 1.16, base: -1.95, centro: -0.14, larga: (s) => 1.0 + 0.07 * Math.sin(Math.PI * Math.min(1, s * 1.3)) - 0.16 * s * s, funda: (s) => 0.97 - 0.34 * s * s, frente: (y) => (y > -0.8 ? 0.3 : lerp(-0.4, 0.3, smoothstep(y, -1.3, -0.8))), onda: (a, y) => 0.014 * Math.sin(a * 26) * smoothstep(-y, -0.8, 0.4) }),
    // Duas mechas que passam na frente do ombro.
    ...[-1, 1].map((k) => mecha([[k * 0.76, 0.62, -0.12], [k * 0.9, 0.1, 0.0], [k * 0.96, -0.45, 0.08], [k * 0.9, -0.95, 0.2], [k * 0.7, -1.4, 0.5], [k * 0.6, -1.9, 0.6]], (s) => 0.2 * Math.min(1, 0.2 + s * 3) * (1 - 0.5 * s * s)))
  ],
  // Mechas em espiral que nascem no alto e abrem para os lados.
  cacheado: () => {
    const mechas: THREE.BufferGeometry[] = [];
    [[17, 0.62, 1.85, 1.02], [21, 0.3, 1.95, 1.1], [15, 0.86, 1.6, 1.0]].forEach(([n, alto, ate, abre], camada) => {
      for (let i = 0; i < n; i++) {
        const a = lerp(-ate, ate, (i + (camada % 2) * 0.5) / n + 0.25 / n);
        const [sx, cz] = [Math.sin(a), -Math.cos(a)];
        const frente = Math.max(0, Math.abs(a) - 1.35) * 0.55;
        const fim = -1.45 - 0.16 * Math.sin(i * 2.7 + camada);
        mechas.push(espiral(
          [[sx * 0.22, 1.16, cz * 0.22], [sx * 0.78, alto * 0.25 + 0.72, cz * 0.8], [sx * 1.02 * abre, 0.18, cz * 1.04 * abre], [sx * 1.12 * abre, -0.65, cz * 1.0 * abre + frente * 0.4], [sx * 1.02 * abre, fim, cz * 0.88 + frente]],
          8.5 + (i % 3), 0.075, 0.082, i * 1.7
        ));
      }
    });
    return [
      calota(linhaRepartida, (u, v, w) => 0.13 + 0.03 * Math.sin(v * 24 + u * 7) * Math.sin(w * 11 + u * 9)),
      massa({ topo: 1.08, base: -1.35, centro: -0.14, larga: (s) => 0.94 + 0.1 * s, funda: () => 0.88, frente: (y) => lerp(-0.45, 0.1, smoothstep(y, -1.3, -0.5)) }),
      junta(mechas)
    ];
  },
  trancas: () => {
    const partes: THREE.BufferGeometry[] = [];
    // Duas camadas, de uma têmpora à outra, passando pela nuca.
    [[21, 0.1, 1.9], [18, 0.42, 1.68]].forEach(([n, alto, ate], camada) => {
      for (let i = 0; i < n; i++) {
        const a = lerp(-ate, ate, i / (n - 1));
        const [sx, cz] = [Math.sin(a), -Math.cos(a)];
        const sai = 1.0 + camada * 0.07;
        // As da frente caem por cima do ombro.
        const cai = Math.max(0, Math.abs(a) - 1.4) * 0.5;
        partes.push(tubo(
          [[sx * 0.52, alto * 0.6 + 0.72, cz * 0.52], [sx * 0.82, alto * 0.6 + 0.44, cz * 0.8], [sx * 0.97 * sai, alto * 0.6 - 0.05, cz * 0.94 * sai], [sx * 1.02 * sai, -0.6, cz * 0.95 * sai], [sx * 0.98, -1.25, cz * 0.9 + cai], [sx * 0.9, -1.9 - 0.12 * Math.sin(i * 2.1), cz * 0.85 + cai * 1.9]],
          (s) => 0.075 * (1 + 0.2 * Math.sin(s * 88)) * (1 - 0.3 * s), 100, 8
        ));
      }
    });
    return [
      calota((_u, w) => (w > 0 ? 0.7 * Math.pow(w, 0.6) : 1.1 * Math.max(-0.75, w)), (u, v, w) => {
        // Divisões da raiz, em quadros.
        const risco = Math.min(1, 6 * Math.min(Math.abs(Math.sin(u * 9)), Math.abs(Math.sin(w * 9 + 0.6))));
        return 0.055 + 0.07 * risco * smoothstep(v, 0.1, 0.4);
      }),
      junta(partes)
    ];
  },
  rabo: () => [
    calota(linhaPresa, (u, v, w) => 0.09 + 0.02 * v + fios(u, w, 30)),
    tubo([[0.06, 0.9, -0.6], [0.14, 1.2, -0.88], [0.32, 1.02, -1.14], [0.52, 0.3, -1.14], [0.62, -0.5, -0.98], [0.56, -1.2, -0.88]], (s) => 0.12 + 0.19 * Math.sin(Math.PI * Math.min(1, s * 1.15)) + 0.012 * Math.sin(s * 30), 60, 20)
  ],
  coque: () => [
    calota(linhaPresa, (u, v, w) => 0.09 + 0.02 * v + fios(u, w, 30)),
    deforma(new THREE.SphereGeometry(0.4, 48, 36), (x, y, z) => {
      const volta = 1 + 0.045 * Math.sin(Math.atan2(z, x) * 3 + y * 16);
      return [x * volta, y * 0.88 * volta + 1.3, z * volta - 0.24];
    })
  ]
};

/** Lenço: cobre a cabeça, contorna o rosto e cai em volta do pescoço. */
function lenco(): THREE.BufferGeometry[] {
  const rosto = (u: number, v: number) => Math.hypot(u / 0.74, (v + 0.07) / 0.74);
  const pescoco = new THREE.LatheGeometry(
    new THREE.SplineCurve([[0.76, -0.42], [0.85, -0.72], [0.86, -0.98], [0.94, -1.2], [1.07, -1.44], [1.12, -1.74]].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(48), 72
  );
  return [
    deforma(new THREE.SphereGeometry(1, 96, 72), (u, v, w) => {
      const fora = w > 0 ? smoothstep(rosto(u, v), 0.94, 1.12) : 1;
      const dobra = 0.012 * Math.sin(v * 16 + u * 5) * smoothstep(-w, -0.5, 0.1);
      const r = 0.9 + fora * 0.23 + dobra;
      const [x, y, z] = naPele(u, v, w);
      return [x * r, y * r, z * r];
    }),
    deforma(pescoco, (x, y, z) => {
      const a = Math.atan2(x, z);
      // Dobras em diagonal, saindo do queixo; a barra cai mais na frente e nunca reta.
      const solta = smoothstep(-y, 0.9, 1.7);
      const dobra = 1 + (0.015 + 0.03 * solta) * Math.sin(y * 6 + Math.abs(a) * 7);
      const barra = solta * (0.2 * Math.max(0, Math.cos(a)) + 0.07 * Math.sin(a * 3 + 0.8));
      // Na frente ele abre para não cortar o queixo.
      const baixo = 0.34 * Math.max(0, Math.cos(a)) * smoothstep(y, -1.0, -0.45);
      return [x * dobra, y - baixo - barra, z * dobra * 0.84 + 0.02];
    }),
    // A ponta que cruza o peito.
    mecha([[-0.66, -0.74, 0.42], [-0.28, -1.05, 0.76], [0.18, -1.3, 0.88], [0.5, -1.6, 0.87], [0.62, -2.0, 0.7]], (s) => 0.27 * Math.min(1, 0.3 + s * 3) * (1 - 0.45 * s * s), 4)
  ];
}

/** Quanto o cabelo passa do alto da cabeça: a cena abre espaço para ele. */
export const sobraDoCabelo = (id: string) => (id === "afro" ? 0.36 : id === "coque" ? 0.52 : id === "rabo" ? 0.28 : id === "cachos" ? 0.12 : 0);

/** Cabelo volumoso precisa de mais largura, para não ser cortado na borda da cena. */
export const larguraDoCabelo = (id: string) => (id === "cacheado" ? 3 : id === "afro" || id === "trancas" ? 2.8 : 0);

// Trança e cacho custam a montar, e o editor usa cada um várias vezes: monta uma e entrega cópias.
const prontos: Record<string, THREE.BufferGeometry[]> = {};
function pecas(id: string) {
  prontos[id] ??= id === "lenco" ? lenco() : (ESTILOS[id] ?? ESTILOS.curto)();
  return prontos[id].map((g) => g.clone());
}

export function Cabelo({ visual }: { visual: Visual }) {
  const lencoNaCabeca = visual.cabelo === "lenco";
  const partes = useMemo(() => pecas(visual.cabelo), [visual.cabelo]);
  useEffect(() => () => partes.forEach((g) => g.dispose()), [partes]);
  const esfuma = visual.cabelo === "degrade" || visual.cabelo === "raspado";
  useMemo(() => {
    if (!esfuma) return;
    const [pele, pelo, c] = [new THREE.Color(visual.pele), new THREE.Color(visual.corCabelo), new THREE.Color()];
    partes.forEach((g) => {
      const cheio = g.attributes.cheio;
      const cores = new Float32Array(cheio.count * 3);
      for (let i = 0; i < cheio.count; i++) c.lerpColors(pele, pelo, 0.45 + 0.55 * cheio.getX(i)).toArray(cores, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(cores, 3));
    });
  }, [partes, esfuma, visual.pele, visual.corCabelo]);
  return (
    <>
      {partes.map((g, i) => (
        <mesh key={`${visual.cabelo}${i}`} geometry={g} castShadow receiveShadow={lencoNaCabeca}>
          <meshStandardMaterial key={String(esfuma)} vertexColors={esfuma} color={esfuma ? "#ffffff" : lencoNaCabeca ? visual.corLenco : visual.corCabelo} roughness={lencoNaCabeca ? 0.95 : 0.82} side={THREE.DoubleSide} />
        </mesh>
      ))}
      {visual.cabelo === "rabo" && (
        <mesh position={[0.13, 1.1, -0.68]} rotation={[0.9, 0, -0.3]}><torusGeometry args={[0.13, 0.05, 12, 28]} /><meshStandardMaterial color={visual.corRoupa} roughness={0.8} /></mesh>
      )}
    </>
  );
}

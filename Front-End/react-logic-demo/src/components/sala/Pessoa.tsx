/*
Um personagem da sala, da cintura para cima, montado com formas simples do three.js.

O movimento segue o que está acontecendo na conversa, não um laço solto:
  - quem ouve olha para quem fala e acena de leve;
  - quem pensa desvia o olhar para cima e leva a mão ao queixo;
  - quem fala gesticula, olha ora para a pessoa, ora para o aluno na tela, e a boca segue o som.
Com "reduzir movimento", ficam só a boca, o olhar e a troca de pose, sem balanço nem gesto.
*/
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mistura } from "../../services/avatar";
import { Cabelo } from "./cabelos";
import type { Visual } from "./personagens";
import { bocaDe, linhasDaBoca, naPele, zDaPele, CENTRO_DA_BOCA, type FormaDaBoca } from "./rosto";
import { Braco, corpoDe, Pele, Tronco } from "./roupas";

export type Pose = "parado" | "ouvindo" | "pensando" | "falando";

interface PessoaProps {
  visual: Visual;
  pose: Pose;
  /** Para que lado fica a outra pessoa: 1 à direita, -1 à esquerda. */
  lado: 1 | -1;
  boca?: () => string;
  /** Muda a cada frase: a cabeça marca o começo dela. */
  batida?: string;
  calmo: boolean;
}

const { damp } = THREE.MathUtils;

/* ---------- geometrias ---------- */

function geometriaDaCabeca() {
  const g = new THREE.SphereGeometry(1, 56, 44);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...naPele(p.getX(i), p.getY(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}

/** Fita em relevo pousada na pele ao longo de uma curva: bigode e cavanhaque. */
function fitaNaPele(curva: (s: number) => [number, number], largura: (s: number) => number, relevo: number, passos = 36) {
  const atraves = 8;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= passos; i++) {
    const s = i / passos;
    const [x, y] = curva(s);
    const [xa, ya] = curva(Math.max(0, s - 0.01));
    const [xb, yb] = curva(Math.min(1, s + 0.01));
    const n = Math.hypot(xb - xa, yb - ya) || 1;
    const [nx, ny] = [-(yb - ya) / n, (xb - xa) / n];
    const ponta = Math.min(1, Math.min(s, 1 - s) * 9);
    for (let j = 0; j <= atraves; j++) {
      const k = (j / atraves) * 2 - 1;
      const px = x + nx * k * largura(s) * Math.sqrt(ponta);
      const py = y + ny * k * largura(s) * Math.sqrt(ponta);
      pos.push(px, py, zDaPele(px, py) - 0.01 + relevo * Math.sqrt(1 - k * k) * ponta);
    }
  }
  const linha = atraves + 1;
  for (let i = 0; i < passos; i++) for (let j = 0; j < atraves; j++) {
    const a = i * linha + j;
    idx.push(a, a + linha, a + 1, a + 1, a + linha, a + linha + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function retanguloRedondo(l: number, a: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-l + r, -a);
  s.lineTo(l - r, -a); s.quadraticCurveTo(l, -a, l, -a + r);
  s.lineTo(l, a - r); s.quadraticCurveTo(l, a, l - r, a);
  s.lineTo(-l + r, a); s.quadraticCurveTo(-l, a, -l, a - r);
  s.lineTo(-l, -a + r); s.quadraticCurveTo(-l, -a, -l + r, -a);
  return s;
}

function geometriaDoAro() {
  const fora = retanguloRedondo(0.325, 0.245, 0.085);
  fora.holes.push(retanguloRedondo(0.266, 0.186, 0.06));
  const g = new THREE.ExtrudeGeometry(fora, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.025);
  return g;
}

/** Barba cheia: uma casca no queixo e nas bochechas, com um vão em volta da boca. */
function geometriaDaBarba(relevo: number) {
  const g = new THREE.SphereGeometry(1, 96, 80);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [u, v, w] = [p.getX(i), p.getY(i), p.getZ(i)];
    const [x, y, z] = naPele(u, v, w);
    // Sobe em costeleta até a orelha e desce na bochecha.
    const alto = THREE.MathUtils.lerp(-0.3, 0.12, THREE.MathUtils.smoothstep(Math.abs(u), 0.5, 0.95));
    const naBochecha = 1 - THREE.MathUtils.smoothstep(v, alto - 0.07, alto + 0.03);
    // Costeleta fina na orelha; a borda acompanha a mandíbula em vez de cair reta.
    const subida = THREE.MathUtils.smoothstep(v, -0.7, 0.05);
    const naFrente = THREE.MathUtils.smoothstep(w, -0.42 + 0.46 * subida, -0.18 + 0.36 * subida);
    const boca = THREE.MathUtils.smoothstep(Math.hypot(x / 0.34, (y - CENTRO_DA_BOCA - 0.0) / 0.13), 0.9, 1.3);
    const r = 0.97 + naBochecha * naFrente * boca * (0.03 + relevo * (1.15 - 0.85 * subida));
    p.setXYZ(i, x * r, y * r, z * r);
  }
  g.computeVertexNormals();
  return g;
}

/* ---------- boca ---------- */

const FATIAS = 26;
/** Também dividida na altura: esticada reta, a boca aberta afundava na curva do queixo. */
const CAMADAS = 6;

function faixaMole() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((FATIAS + 1) * (CAMADAS + 1) * 3), 3));
  const idx: number[] = [];
  const linha = CAMADAS + 1;
  for (let i = 0; i < FATIAS; i++) for (let j = 0; j < CAMADAS; j++) {
    const a = i * linha + j;
    idx.push(a, a + 1, a + linha, a + linha, a + 1, a + linha + 1);
  }
  g.setIndex(idx);
  return g;
}

function moldar(g: THREE.BufferGeometry, fora: number, linhas: (u: number) => { x: number; cima: number; baixo: number }) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i <= FATIAS; i++) {
    const { x, cima, baixo } = linhas((i / FATIAS) * 2 - 1);
    for (let j = 0; j <= CAMADAS; j++) {
      const y = cima + ((baixo - cima) * j) / CAMADAS;
      p.setXYZ(i * (CAMADAS + 1) + j, x, y, zDaPele(x, y) + fora);
    }
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}

function Boca({ visual, forma }: { visual: Visual; forma: React.MutableRefObject<FormaDaBoca & { sorriso: number }> }) {
  const g = useMemo(() => ({ dentro: faixaMole(), dentes: faixaMole(), lingua: faixaMole(), cima: faixaMole(), baixo: faixaMole() }), []);
  useEffect(() => () => Object.values(g).forEach((x) => x.dispose()), [g]);
  useFrame(() => {
    const f = forma.current;
    const linha = (u: number) => linhasDaBoca(u, f, f.sorriso);
    // Fechada, sobra um fio escuro entre os lábios.
    moldar(g.dentro, 0.006, (u) => { const l = linha(u); return { ...l, baixo: Math.min(l.baixo, l.cima - 0.016 * (1 - u * u)) }; });
    moldar(g.dentes, 0.014, (u) => {
      const l = linha(u);
      return { x: l.x, cima: l.cima, baixo: Math.max(l.baixo, l.cima - 0.055 * Math.min(1, f.abre * 3)) };
    });
    moldar(g.lingua, 0.01, (u) => {
      const l = linha(u * 0.7);
      return { x: l.x, cima: Math.min(l.cima, l.baixo + (l.cima - l.baixo) * 0.38 * (1 - u * u)), baixo: l.baixo };
    });
    moldar(g.cima, 0.018, (u) => {
      const l = linha(u);
      return { x: l.x * 1.03, cima: l.cima + 0.012 + 0.026 * (1 - u * u), baixo: l.cima - 0.002 };
    });
    moldar(g.baixo, 0.018, (u) => {
      const l = linha(u);
      return { x: l.x * 1.03, cima: Math.min(l.baixo, l.cima - 0.013 * (1 - u * u)), baixo: l.baixo - 0.014 - 0.036 * (1 - u * u) };
    });
  });
  const lado = THREE.DoubleSide;
  return (
    <>
      <mesh geometry={g.dentro} frustumCulled={false}><meshBasicMaterial color="#4a1d1c" side={lado} /></mesh>
      <mesh geometry={g.lingua} frustumCulled={false}><meshBasicMaterial color="#b8574f" side={lado} /></mesh>
      <mesh geometry={g.dentes} frustumCulled={false}><meshBasicMaterial color="#f4efe6" side={lado} /></mesh>
      <mesh geometry={g.cima} frustumCulled={false}><meshStandardMaterial color={visual.labio} roughness={0.6} side={lado} /></mesh>
      <mesh geometry={g.baixo} frustumCulled={false}><meshStandardMaterial color={visual.labio} roughness={0.6} side={lado} /></mesh>
    </>
  );
}

/* ---------- olhos ---------- */

const RAIO = 0.2;
const PALPEBRA = { aberta: -0.64, fechada: 0.55 };

function Olho({ x, visual, olhar, palpebra }: {
  x: number; visual: Visual;
  olhar: React.RefObject<THREE.Group>; palpebra: React.RefObject<THREE.Mesh>;
}) {
  const g = useMemo(() => {
    const calota = (r: number, ang: number) => new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, ang).rotateX(Math.PI / 2);
    return {
      iris: calota(RAIO * 1.012, 0.56), pupila: calota(RAIO * 1.02, 0.3),
      tampa: new THREE.SphereGeometry(RAIO * 1.07, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)
    };
  }, []);
  useEffect(() => () => Object.values(g).forEach((y) => y.dispose()), [g]);
  return (
    <group position={[x, 0.14, zDaPele(x, 0.14) - 0.115]}>
      <mesh><sphereGeometry args={[RAIO, 32, 24]} /><meshStandardMaterial color="#fbf8f2" roughness={0.35} /></mesh>
      <group ref={olhar}>
        <mesh geometry={g.iris}><meshStandardMaterial color={visual.olho} roughness={0.3} /></mesh>
        <mesh geometry={g.pupila}><meshBasicMaterial color="#120c09" /></mesh>
        <mesh position={[0.05, 0.065, RAIO * 0.87]}><sphereGeometry args={[0.02, 12, 12]} /><meshBasicMaterial color="#ffffff" /></mesh>
      </group>
      <mesh ref={palpebra} geometry={g.tampa} rotation-x={PALPEBRA.aberta}>
        <Pele cor={visual.pele} />
        {visual.cilios === "marcados" && (
          <>
            <mesh rotation-x={Math.PI / 2}><torusGeometry args={[RAIO * 1.08, 0.013, 10, 40, Math.PI]} /><meshStandardMaterial color="#1c1514" roughness={0.6} /></mesh>
            {[0.35, 0.62, 0.9].map((a, i) => (
              <mesh key={a} position={[Math.sign(x) * Math.cos(a) * RAIO * 1.16, 0.012 + i * 0.004, Math.sin(a) * RAIO * 1.16]} rotation={[0.5, 0, Math.sign(x) * -1.05]}>
                <capsuleGeometry args={[0.011, 0.055, 4, 8]} /><meshStandardMaterial color="#1c1514" roughness={0.6} />
              </mesh>
            ))}
          </>
        )}
      </mesh>
      <mesh geometry={g.tampa} rotation-x={Math.PI + 0.92}><Pele cor={visual.pele} /></mesh>
    </group>
  );
}

/* ---------- braços ---------- */

// [ombro para a frente, ombro para fora, giro do braço, cotovelo]. O lado de fora é espelhado.
type Braco = [number, number, number, number];
const SOLTO: Braco = [0.06, 0.16, 0, 0.3];
const POSES: Record<Pose, { perto: Braco; longe: Braco; tronco: number }> = {
  parado: { perto: SOLTO, longe: SOLTO, tronco: 0 },
  ouvindo: { perto: SOLTO, longe: SOLTO, tronco: 0.05 },
  // Mão no queixo, cotovelo junto do corpo.
  pensando: { perto: [0.95, -0.12, -0.62, 2.3], longe: SOLTO, tronco: 0 },
  falando: { perto: [0.35, 0.3, 0.75, 1.75], longe: SOLTO, tronco: 0.02 }
};

function Mao({ cor, espelho }: { cor: string; espelho: number }) {
  const m = <Pele cor={cor} />;
  return (
    <group position={[0, -0.76, 0]} scale={1.3}>
      <mesh position={[0, 0.14, 0]}><cylinderGeometry args={[0.085, 0.09, 0.2, 20]} />{m}</mesh>
      <mesh scale={[0.8, 1, 0.58]} castShadow><sphereGeometry args={[0.17, 24, 20]} />{m}</mesh>
      {[-0.085, -0.028, 0.03, 0.085].map((x, i) => (
        <mesh key={x} position={[x, -0.2 + Math.abs(i - 1.4) * 0.018, 0.015]} rotation-x={-0.25} castShadow>
          <capsuleGeometry args={[0.033, 0.12, 4, 10]} />{m}
        </mesh>
      ))}
      <mesh position={[0.14 * espelho, -0.06, 0.04]} rotation-z={0.7 * espelho} castShadow><capsuleGeometry args={[0.038, 0.1, 4, 10]} />{m}</mesh>
    </group>
  );
}

/** Meia largura e altura do arco do fone: as conchas encostam na orelha e o arco, no cabelo. */
const FONE: Record<string, [largo: number, alto: number]> = {
  careca: [0.92, 1.12], raspado: [0.93, 1.14], degrade: [0.95, 1.3], cachos: [0.98, 1.32], afro: [1.02, 1.55], chanel: [1.05, 1.24],
  liso: [1.05, 1.24], cacheado: [1.16, 1.32], trancas: [1.06, 1.22], rabo: [0.93, 1.19], coque: [0.93, 1.19], lenco: [1.01, 1.26]
};

/* ---------- a pessoa ---------- */

export function Pessoa({ visual, pose, lado, boca, batida, calmo }: PessoaProps) {
  const corpo = useRef<THREE.Group>(null);
  const cabeca = useRef<THREE.Group>(null);
  const olhos = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const palpebras = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)];
  const sobrancelhas = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const ombros = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const cotovelos = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const queixo = useRef<THREE.Group>(null);
  const forma = useRef({ abre: 0, larga: 1, sorriso: 0.7 });
  const estreia = useRef(true);
  const vida = useRef({ pisca: 0, proxima: 1 + Math.random() * 3, aceno: 0, proximoAceno: 1.5, naTela: 0, troca: 1.6, batida: 0, braco: 1 });

  useEffect(() => { if (batida) vida.current.batida = 1; }, [batida]);

  const g = useMemo(() => {
    const { barba, oculos } = visual;
    const grossa = { finas: 0.62, medias: 1, grossas: 1.4 }[visual.sobrancelhas] ?? 1;
    return {
      cabeca: geometriaDaCabeca(),
      aro: oculos === "retangular" ? geometriaDoAro() : null,
      bigode: ["bigode", "cavanhaque", "cheia", "rala"].includes(barba) ? fitaNaPele((s) => { const x = (s * 2 - 1) * 0.33; return [x, -0.325 - 0.4 * x * x]; }, () => (barba === "bigode" ? 0.062 : 0.05), barba === "rala" ? 0.022 : 0.045) : null,
      // Um "U" do canto da boca ao queixo: fino dos lados, cheio embaixo.
      barba: barba === "cavanhaque" ? fitaNaPele((s) => { const a = Math.PI * s; return [-0.335 * Math.cos(a), -0.365 - 0.385 * Math.sin(a)]; }, (s) => 0.042 + 0.085 * Math.pow(Math.sin(Math.PI * s), 2), 0.055, 48)
        : barba === "cheia" ? geometriaDaBarba(0.075) : barba === "rala" ? geometriaDaBarba(0.008) : null,
      // Sobrancelhas com arco, mais grossas perto do nariz.
      sobrancelha: [-1, 1].map((k) => fitaNaPele((s) => [k * (0.16 + 0.37 * s), 0.455 + 0.075 * Math.sin(Math.PI * (0.15 + s * 0.75))], (s) => (0.042 - 0.02 * s) * grossa, 0.045, 20))
    };
    // Só o que muda a forma: trocar a cor da roupa não refaz a cabeça.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visual.barba, visual.oculos, visual.sobrancelhas]);
  useEffect(() => () => Object.values(g).flat().forEach((x) => x?.dispose()), [g]);

  useFrame(({ clock }, bruto) => {
    const passo = Math.min(bruto, 0.1); // aba que volta do fundo não dá um salto
    // No primeiro quadro tudo já nasce no lugar: a foto das opções é tirada nele.
    const d = estreia.current ? 20 : passo;
    estreia.current = false;
    const t = clock.elapsedTime + (lado === 1 ? 0 : 2.3);
    const v = vida.current;
    const falando = pose === "falando";
    const ouvindo = pose === "ouvindo";
    const pensando = pose === "pensando";

    // Boca: abre rápido, fecha um pouco mais devagar.
    const alvo = falando && boca ? bocaDe(boca()) : bocaDe("sil");
    const f = forma.current;
    f.abre = damp(f.abre, alvo.abre, alvo.abre > f.abre ? 30 : 22, d);
    f.larga = damp(f.larga, alvo.larga, 20, d);
    f.sorriso = damp(f.sorriso, pensando ? 0.15 : falando ? 0.55 : 0.8, 5, d);
    // A barba estica a partir do bigode: só o queixo desce.
    if (queixo.current) {
      const e = 1 + f.abre * 0.24;
      queixo.current.scale.y = e;
      queixo.current.position.y = 0.36 * (e - 1);
    }

    // Piscada: mais comum quando a pessoa pensa ou troca o olhar.
    if (!calmo) {
      v.proxima -= passo;
      if (v.proxima <= 0) { v.pisca = 1; v.proxima = (pensando ? 1.4 : 2.4) + Math.random() * 3; }
    }
    v.pisca = Math.max(0, v.pisca - d / 0.17);
    const fecha = Math.sin(Math.PI * Math.min(1, v.pisca));
    // O traço dos cílios pesa: com ele a pálpebra sobe um pouco, para o olhar não ficar de sono.
    const baseDaPalpebra = PALPEBRA.aberta + (pensando ? -0.12 : 0) - (visual.cilios === "marcados" ? 0.2 : 0);
    palpebras.forEach((p) => { if (p.current) p.current.rotation.x = THREE.MathUtils.lerp(baseDaPalpebra, PALPEBRA.fechada, fecha); });

    // Olhar. Quem fala reveza entre a pessoa e o aluno na tela.
    v.troca -= passo;
    if (v.troca <= 0) { v.naTela = v.naTela ? 0 : 1; v.troca = 1.8 + Math.random() * 2.4; if (!calmo && Math.random() < 0.4) v.pisca = 1; }
    const praTela = falando ? v.naTela : pose === "parado" ? 1 : 0;
    const olhoY = pensando ? -lado * 0.22 : praTela ? -lado * 0.1 : lado * 0.22;
    const olhoX = pensando ? -0.16 : 0;
    olhos.forEach((o) => {
      if (!o.current) return;
      o.current.rotation.y = damp(o.current.rotation.y, olhoY, 16, d);
      o.current.rotation.x = damp(o.current.rotation.x, olhoX, 16, d);
    });

    // Aceno de quem ouve, de tempos em tempos.
    let aceno = 0;
    if (!calmo) {
      if (ouvindo) {
        v.proximoAceno -= passo;
        if (v.proximoAceno <= 0) { v.aceno = 1; v.proximoAceno = 2.6 + Math.random() * 2.6; }
      }
      v.aceno = Math.max(0, v.aceno - d / 0.75);
      aceno = Math.sin((1 - v.aceno) * Math.PI * 3) * v.aceno * 0.09;
      v.batida = Math.max(0, v.batida - d / 0.5);
      if (falando) aceno += Math.sin(v.batida * Math.PI) * 0.07;
    }
    if (cabeca.current) {
      const giro = pensando ? -lado * 0.16 : praTela ? -lado * 0.16 : lado * 0.18;
      const r = cabeca.current.rotation;
      const viva = calmo ? 0 : 1;
      r.y = damp(r.y, giro + viva * Math.sin(t * 0.7) * 0.03, 5, d);
      r.x = damp(r.x, (pensando ? -0.1 : ouvindo ? 0.03 : 0) + viva * Math.sin(t * 0.9) * 0.012, 5, d) + aceno * d * 14;
      r.z = damp(r.z, ouvindo ? lado * 0.07 : pensando ? -lado * 0.06 : viva * (falando ? Math.sin(t * 1.3) * 0.035 : 0), 4, d);
    }

    // Sobrancelhas: levantam no começo da frase e quando a pessoa pensa.
    sobrancelhas.forEach((s, i) => {
      if (!s.current) return;
      const sobe = pensando ? (i === 0 ? 0.075 : 0.02) : ouvindo ? 0.03 : falando ? 0.02 + v.batida * 0.05 : 0;
      s.current.position.y = damp(s.current.position.y, sobe, 10, d);
    });

    // Corpo e braços.
    if (corpo.current) {
      corpo.current.position.y = calmo ? 0 : Math.sin(t * 1.5) * 0.014;
      corpo.current.rotation.x = damp(corpo.current.rotation.x, POSES[pose].tronco, 4, d);
    }
    const perto = lado === 1 ? 1 : 0; // braço do lado da outra pessoa
    [0, 1].forEach((i) => {
      const ombro = ombros[i].current;
      const cotovelo = cotovelos[i].current;
      if (!ombro || !cotovelo) return;
      const fora = i === 1 ? 1 : -1;
      const [frente, abre, giro, dobra] = i === perto ? POSES[pose].perto : POSES[pose].longe;
      const gesto = falando && !calmo ? (i === perto ? 1 : 0.25) : 0;
      const fase = i === perto ? 0 : 1.9;
      const k = 5;
      ombro.rotation.x = damp(ombro.rotation.x, -frente - gesto * 0.09 * Math.sin(t * 2.1 + fase), k, d);
      ombro.rotation.z = damp(ombro.rotation.z, fora * (abre + gesto * 0.06 * Math.sin(t * 1.4 + fase)), k, d);
      ombro.rotation.y = damp(ombro.rotation.y, fora * (giro + gesto * 0.18 * Math.sin(t * 1.7 + fase)), k, d);
      cotovelo.rotation.x = damp(cotovelo.rotation.x, -dobra - gesto * 0.2 * Math.sin(t * 2.6 + fase), k, d);
    });
  });

  const pele = <Pele cor={visual.pele} />;
  // Barba por fazer é quase da cor da pele.
  const pelo = <meshStandardMaterial color={visual.barba === "rala" ? mistura(visual.pele, visual.pelo, 0.32) : mistura(visual.pelo, "#a07a5c", 0.14)} roughness={0.95} side={THREE.DoubleSide} />;
  const preto = <meshStandardMaterial color="#2a2a31" roughness={0.35} />;
  const [larguraDoFone, alturaDoFone] = FONE[visual.cabelo] ?? [0.95, 1.26];
  const pescoco = visual.corpo === "feminino" ? 0.24 : 0.27;
  const frenteDosOculos = zDaPele(0.33, 0.14) + 0.11;

  return (
    <group ref={corpo}>
      <Tronco visual={visual} />
      <mesh position={[0, -0.96, 0]} castShadow receiveShadow><cylinderGeometry args={[pescoco, pescoco + 0.05, 0.6, 32]} />{pele}</mesh>

      {/* Braços */}
      {[0, 1].map((i) => {
        const k = i === 1 ? 1 : -1;
        return (
          <group key={i} ref={ombros[i]} position={[k * corpoDe(visual.corpo).ombro, -1.5, 0]}>
            <Braco visual={visual} cotovelo={cotovelos[i]}><Mao cor={visual.pele} espelho={-k} /></Braco>
          </group>
        );
      })}

      {/* Cabeça */}
      <group ref={cabeca} position={[0, 0.12, 0.05]} scale={0.95}>
        <mesh geometry={g.cabeca} castShadow receiveShadow>{pele}</mesh>
        <Cabelo visual={visual} />
        {[-1, 1].map((k) => (
          <group key={k} position={[k * 0.86, 0.04, -0.05]} rotation-y={k * 0.35}>
            <mesh scale={[0.45, 1, 0.75]} castShadow><sphereGeometry args={[0.2, 24, 20]} />{pele}</mesh>
            {visual.acessorio === "argolas" && visual.cabelo !== "lenco" && <mesh position={[k * 0.04, -0.33, 0.02]} rotation-y={Math.PI / 2 - k * 0.5}><torusGeometry args={[0.13, 0.021, 12, 36]} /><meshStandardMaterial color="#d8a746" metalness={0.75} roughness={0.28} /></mesh>}
            {visual.acessorio === "aparelho" && visual.cabelo !== "lenco" && (
              <group>
                {/* Atrás da orelha, com o fio que entra nela. */}
                <mesh position={[k * 0.06, 0.13, -0.1]} rotation={[0.35, 0, k * -0.2]}><capsuleGeometry args={[0.05, 0.19, 8, 16]} /><meshStandardMaterial color="#3d7bb0" roughness={0.4} /></mesh>
                <mesh position={[k * 0.09, 0.1, 0.04]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.13, 0.013, 8, 24, Math.PI * 0.9]} /><meshStandardMaterial color="#dfe6ea" roughness={0.3} /></mesh>
                <mesh position={[k * 0.085, -0.03, 0.05]}><sphereGeometry args={[0.042, 14, 12]} /><meshStandardMaterial color="#3d7bb0" roughness={0.4} /></mesh>
              </group>
            )}
          </group>
        ))}
        <Olho x={-0.345} visual={visual} olhar={olhos[0]} palpebra={palpebras[0]} />
        <Olho x={0.345} visual={visual} olhar={olhos[1]} palpebra={palpebras[1]} />
        {[-1, 1].map((k, i) => (
          <group key={k} ref={sobrancelhas[i]}>
            <mesh geometry={g.sobrancelha[i]}><meshStandardMaterial color={visual.pelo} roughness={0.9} side={THREE.DoubleSide} /></mesh>
          </group>
        ))}
        {/* Nariz: ponte, ponta e as duas abas. */}
        <mesh position={[0, 0.02, zDaPele(0, 0.02) - 0.012]} rotation-x={-0.34} scale={[1.2, 1, 0.9]}><capsuleGeometry args={[0.062, 0.24, 8, 20]} />{pele}</mesh>
        <mesh position={[0, -0.13, zDaPele(0, -0.13) + 0.055]} scale={[1.05, 0.88, 1]}><sphereGeometry args={[0.1, 28, 22]} />{pele}</mesh>
        {[-1, 1].map((k) => (
          <mesh key={k} position={[k * 0.088, -0.15, zDaPele(0.088, -0.15) + 0.015]} scale={[1, 0.85, 1]}><sphereGeometry args={[0.06, 20, 16]} />{pele}</mesh>
        ))}
        <Boca visual={visual} forma={forma} />
        {g.bigode && <mesh geometry={g.bigode}>{pelo}</mesh>}
        {g.barba && <group ref={queixo}><mesh geometry={g.barba}>{pelo}</mesh></group>}
        {visual.acessorio === "fone" && (
          <group>
            <mesh rotation-x={visual.cabelo === "coque" ? 0.32 : 0.02} scale={[larguraDoFone, alturaDoFone, 1]}><torusGeometry args={[1, 0.052, 14, 60, Math.PI]} />{preto}</mesh>
            {[-1, 1].map((k) => (
              <group key={k} position={[k * (larguraDoFone + 0.02), -0.02, -0.02]} rotation-z={Math.PI / 2}>
                <mesh castShadow><cylinderGeometry args={[0.27, 0.27, 0.16, 32]} />{preto}</mesh>
                <mesh position={[0, -k * 0.09, 0]}><cylinderGeometry args={[0.17, 0.17, 0.03, 32]} /><meshStandardMaterial color={visual.corRoupa} roughness={0.5} /></mesh>
              </group>
            ))}
          </group>
        )}
        {g.aro === null && visual.oculos === "redondo" && (
          <group position={[0, 0.13, frenteDosOculos]}>
            {[-1, 1].map((k) => (
              <group key={k}>
                <mesh position={[k * 0.36, 0, -0.02]} rotation-y={k * 0.28}><torusGeometry args={[0.28, 0.026, 14, 48]} />{preto}</mesh>
                <mesh position={[k * 0.785, 0.04, -0.52]} rotation-y={k * -0.26}><boxGeometry args={[0.03, 0.045, 0.96]} />{preto}</mesh>
              </group>
            ))}
            <mesh position={[0, 0.05, 0.05]} rotation-z={Math.PI / 2}><capsuleGeometry args={[0.022, 0.09, 6, 12]} />{preto}</mesh>
          </group>
        )}
        {g.aro && (
          <group position={[0, 0.13, frenteDosOculos]}>
            {[-1, 1].map((k) => (
              <group key={k}>
                <mesh geometry={g.aro ?? undefined} position={[k * 0.37, 0, -0.02]} rotation-y={k * 0.28}>{preto}</mesh>
                <mesh position={[k * 0.775, 0.06, -0.53]} rotation-y={k * -0.18}><boxGeometry args={[0.035, 0.07, 0.9]} />{preto}</mesh>
              </group>
            ))}
            <mesh position={[0, 0.05, 0.055]}><boxGeometry args={[0.15, 0.06, 0.05]} />{preto}</mesh>
          </group>
        )}
      </group>
    </group>
  );
}

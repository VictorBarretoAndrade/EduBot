/* A cena 3D: o aluno à esquerda, o professor à direita, sobre fundo transparente (o quadro é HTML). */
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Canvas, useThree, type RootState } from "@react-three/fiber";
import * as THREE from "three";
import { Pessoa, type Pose } from "./Pessoa";
import { larguraDoCabelo, sobraDoCabelo } from "./cabelos";
import { SANVAL, type Visual } from "./personagens";

export interface CenaProps {
  /** A aparência do aluno. */
  visual: Visual;
  aluno: Pose;
  professor: Pose;
  bocaDoAluno: () => string;
  bocaDoProfessor: () => string;
  batida: string;
  aoFalhar: () => void;
}

export class SeFalhar extends Component<{ aoFalhar: () => void; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() { return { falhou: true }; }
  componentDidCatch() { this.props.aoFalhar(); }
  render() { return this.state.falhou ? null : this.props.children; }
}

/** Avisa quando o 3D cai. Sair da tela também derruba o contexto, meio segundo depois: esse não conta. */
export function useQueda(aoFalhar: () => void) {
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  return ({ gl }: RootState) => gl.domElement.addEventListener("webglcontextlost", () => { if (vivo.current) aoFalhar(); });
}

export function useCalmo() {
  const [calmo, setCalmo] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const muda = () => setCalmo(mq.matches);
    mq.addEventListener("change", muda);
    return () => mq.removeEventListener("change", muda);
  }, []);
  return calmo;
}

/** Da cintura ao alto da cabeça, na unidade dos personagens. */
const ALTURA = 3.7;
const LARGURA = 2.35;
/** Quanto da largura cada um ocupa. O professor é maior: é ele quem responde. */
const FATIA = { larga: { aluno: 0.2, professor: 0.3 }, estreita: { aluno: 0.38, professor: 0.6 } };

export function Luzes() {
  return (
    <>
      <hemisphereLight intensity={1.35} color="#fffaf0" groundColor="#cfc2b4" />
      <directionalLight position={[-2.5, 6, 5.5]} intensity={2} color="#fff4e2" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0006} shadow-normalBias={0.03} shadow-radius={6}>
        <orthographicCamera attach="shadow-camera" args={[-5, 5, 4, -4, 0.1, 20]} />
      </directionalLight>
      <directionalLight position={[3, 1, 6]} intensity={0.55} />
      {/* Contraluz: separa cabelo e óculos do fundo no tema escuro. */}
      <directionalLight position={[4, 3, -4]} intensity={1.4} color="#ffeedd" />
      <directionalLight position={[-4, 3, -4]} intensity={1.4} color="#ffeedd" />
    </>
  );
}

function Dupla({ visual, aluno, professor, bocaDoAluno, bocaDoProfessor, batida }: Omit<CenaProps, "aoFalhar">) {
  const { width, height } = useThree((s) => s.viewport);
  useThree((s) => s.size); // muda junto com a janela
  const calmo = useCalmo();
  // Mesmo corte do styles.css: abaixo dele os dois saem de trás do quadro.
  const largo = window.innerWidth > 900 && window.innerHeight > 560;
  const lugar = (quem: "aluno" | "professor") => {
    const largura = Math.max(LARGURA, quem === "aluno" ? larguraDoCabelo(visual.cabelo) : 0);
    const escala = Math.min((height * 0.97) / (ALTURA + (quem === "aluno" ? sobraDoCabelo(visual.cabelo) : 0)), (width * FATIA[largo ? "larga" : "estreita"][quem]) / largura);
    const borda = width / 2 - (largura / 2) * escala;
    // Sem o quadro no meio, os dois ficam perto um do outro.
    const x = (largo ? borda : Math.min(borda, LARGURA * 0.78 * escala)) * (quem === "aluno" ? -1 : 1);
    // A cintura some atrás da mesa, na borda de baixo.
    return { scale: escala, position: [x, -height / 2 + 2.42 * escala, 0] as [number, number, number] };
  };
  return (
    <>
      <group {...lugar("aluno")} rotation-y={0.42}>
        <Pessoa visual={visual} pose={aluno} lado={1} boca={bocaDoAluno} calmo={calmo} />
      </group>
      <group {...lugar("professor")} rotation-y={-0.42}>
        <Pessoa visual={SANVAL} pose={professor} lado={-1} boca={bocaDoProfessor} batida={batida} calmo={calmo} />
      </group>
    </>
  );
}

export default function Cena({ aoFalhar, ...resto }: CenaProps) {
  const aoCriar = useQueda(aoFalhar);
  return (
    <SeFalhar aoFalhar={aoFalhar}>
      <Canvas
        dpr={[1, 2]}
        shadows={{ type: THREE.PCFSoftShadowMap }}
        camera={{ position: [0, 0, 12], fov: 22 }}
        gl={{ antialias: true, alpha: true, toneMapping: THREE.NeutralToneMapping }}
        onCreated={aoCriar}
      >
        <Luzes />
        <Dupla {...resto} />
      </Canvas>
    </SeFalhar>
  );
}

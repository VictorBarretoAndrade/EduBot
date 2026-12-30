/* O avatar em 3D no editor: a prévia que gira e as fotos pequenas de cada opção. */
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Luzes, SeFalhar, useCalmo, useQueda } from "../sala/Cena";
import { larguraDoCabelo, sobraDoCabelo } from "../sala/cabelos";
import { Pessoa } from "../sala/Pessoa";
import { visualDe, type Avatar, type Campo } from "../../services/avatar";

interface PreviaProps {
  avatar: Avatar;
  giro: number;
  /** Na aba da roupa a câmera se afasta e mostra até a barra. */
  corpoTodo?: boolean;
  aoFalhar: () => void;
}

/** No giro zero a cabeça do personagem já olha um pouco de lado; isto a traz de frente. */
const DE_FRENTE = 0.2;

function NaPrevia({ avatar, giro, corpoTodo }: Omit<PreviaProps, "aoFalhar">) {
  const { height, width } = useThree((s) => s.viewport);
  const calmo = useCalmo();
  const grupo = useRef<THREE.Group>(null);
  const visual = useMemo(() => visualDe(avatar), [avatar]);
  const base = corpoTodo ? 3.02 : 2.45;
  const alto = base + 1.3 + sobraDoCabelo(avatar.cabelo);
  const escala = Math.min((height * 0.95) / alto, (width * 0.94) / Math.max(2.75, larguraDoCabelo(avatar.cabelo)));
  useFrame((_, d) => {
    if (!grupo.current) return;
    const alvo = DE_FRENTE + giro;
    grupo.current.rotation.y = calmo ? alvo : THREE.MathUtils.damp(grupo.current.rotation.y, alvo, 9, Math.min(d, 0.1));
  });
  return (
    <group ref={grupo} rotation-y={DE_FRENTE} scale={escala} position={[0, -height / 2 + base * escala, 0]}>
      <Pessoa visual={visual} pose="parado" lado={1} calmo={calmo} />
    </group>
  );
}

const GL = { antialias: true, alpha: true, toneMapping: THREE.NeutralToneMapping } as const;

export function Previa({ aoFalhar, ...resto }: PreviaProps) {
  const aoCriar = useQueda(aoFalhar);
  return (
    <SeFalhar aoFalhar={aoFalhar}>
      <Canvas dpr={[1, 2]} shadows={{ type: THREE.PCFSoftShadowMap }} camera={{ position: [0, 0, 12], fov: 22 }} gl={GL} onCreated={aoCriar}>
        <Luzes />
        <NaPrevia {...resto} />
      </Canvas>
    </SeFalhar>
  );
}

/* ---------- fotos das opções ---------- */

export interface Pedido { chave: string; campo: Campo; avatar: Avatar }

/** Centro da foto e altura que ela mostra, conforme o que está sendo escolhido. */
const QUADROS: Partial<Record<Campo, { y: number; alto: number; giro: number }>> = {
  corpo: { y: -0.72, alto: 4.3, giro: 0.25 }, roupa: { y: -1.75, alto: 2.35, giro: 0.35 },
  cabelo: { y: 0.08, alto: 3.3, giro: -0.4 }, sobrancelhas: { y: 0.4, alto: 1.7, giro: 0.15 },
  cilios: { y: 0.3, alto: 1.7, giro: 0.15 }, barba: { y: -0.3, alto: 1.75, giro: 0.3 },
  oculos: { y: 0.25, alto: 2.0, giro: 0.35 }, acessorio: { y: 0.1, alto: 2.45, giro: 1 }
};

function Estudio({ pedidos, aoTirar }: { pedidos: Pedido[]; aoTirar: (chave: string, foto: string) => void }) {
  const [vez, setVez] = useState(0);
  const pedido = pedidos[vez];
  const tirada = useRef("");
  const visual = useMemo(() => visualDe(pedido.avatar), [pedido]);
  const quadro = QUADROS[pedido.campo] ?? { y: 0, alto: 3, giro: 0.3 };
  // Prioridade 1: desenha depois de o personagem se posicionar, e lê a imagem antes de o navegador limpar a tela.
  useFrame(({ gl, scene, camera }) => {
    if (tirada.current === pedido.chave || gl.getContext().isContextLost()) return;
    tirada.current = pedido.chave;
    gl.render(scene, camera);
    aoTirar(pedido.chave, gl.domElement.toDataURL("image/webp", 0.9));
    if (vez + 1 < pedidos.length) setVez(vez + 1);
  }, 1);
  const escala = (2 * 12 * Math.tan(THREE.MathUtils.degToRad(11))) / quadro.alto;
  return (
    <group scale={escala} position={[0, -quadro.y * escala, 0]} rotation-y={quadro.giro}>
      <Pessoa key={pedido.chave} visual={visual} pose="parado" lado={1} calmo />
    </group>
  );
}

/** Um segundo palco, escondido, que fotografa uma opção por vez. Fica montado: criar e derrubar um 3D
    a cada escolha estouraria o limite do navegador, que derruba o mais antigo (a prévia). */
export function Fotografo({ pedidos, aoTirar }: { pedidos: Pedido[]; aoTirar: (chave: string, foto: string) => void }) {
  const fila = pedidos.map((p) => p.chave).join("|");
  const [falhou, setFalhou] = useState(false);
  const aoCriar = useQueda(() => setFalhou(true));
  if (falhou) return null;
  return (
    <div className="avatar-estudio" aria-hidden="true">
      <SeFalhar aoFalhar={() => setFalhou(true)}>
        <Canvas dpr={1} camera={{ position: [0, 0, 12], fov: 22 }} gl={GL} onCreated={aoCriar}>
          <Luzes />
          {pedidos.length > 0 && <Estudio key={fila} pedidos={pedidos} aoTirar={aoTirar} />}
        </Canvas>
      </SeFalhar>
    </div>
  );
}

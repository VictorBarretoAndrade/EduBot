/*
Os desenhos do produto fora dele: a montanha grande do login e os três desenhos das
boas-vindas. São as peças reais (trilha/), com uma matéria de exemplo. Carregados sob
demanda: o formulário de entrada não espera por eles.
*/
import { useMemo } from "react";
import { useT } from "../../i18n";
import { MontanhaGrande, MontanhaQuadro, useMedida } from "../trilha/Montanha";
import { PalcoMaquete, type Camada } from "../trilha/Maquete";
import { materiaExemplo } from "./exemplo";
import "./entrada.css";

/** Sem aluno: a lembrança de posição da montanha fica numa chave que nenhum aluno usa. */
const NINGUEM = 0;

export const CenaLogin = () => {
  const t = useT();
  const [ref, m] = useMedida();
  const larga = Boolean(m && m.W >= 520 && m.H >= 420);
  // Na cena pequena o boneco é grande perto do caminho: mais adiante, ele não tampa a bandeira.
  const trilha = useMemo(() => materiaExemplo(t, larga && m!.W >= 700 ? 0.3 : 0.95), [t, larga, m]);
  return (
    <div ref={ref} className="entrada-montanha" aria-hidden="true">
      {m && <MontanhaGrande trilha={trilha} alunoId={NINGUEM} larga={larga} reservado={0} />}
    </div>
  );
};

/** Passo 1: matéria = montanha. */
const DesenhoMateria = () => {
  const t = useT();
  const trilha = useMemo(() => materiaExemplo(t, 0.95), [t]);
  return <MontanhaQuadro trilha={trilha} lugar={1} alunoId={NINGUEM} aqui />;
};

/** Passo 2: o tempo escolhido vira uma lista de paradas. */
const DesenhoRota = () => {
  const t = useT();
  const paradas = [
    { nome: t("Revisar Limites", "Review Limits"), min: 4 },
    { nome: t("Continuar Derivadas", "Continue Derivatives"), min: 10 },
    { nome: t("Quiz de Derivadas", "Derivatives quiz"), min: 6 }
  ];
  return (
    <div className="grid h-full content-center justify-items-center gap-4 bg-surface-2 px-4">
      <div className="seg" aria-hidden="true">
        {[10, 20, 40].map((min) => (
          <button key={min} type="button" disabled tabIndex={-1} aria-pressed={min === 20}>
            {min} min
          </button>
        ))}
      </div>
      <ol className="w-full max-w-[320px]">
        {paradas.map(({ nome, min }, i) => (
          <li key={nome} className="flex items-center gap-3 py-1.5 text-ink">
            <span className="tri-num" aria-hidden="true">{i + 1}</span>
            <span className="min-w-0 flex-1 font-semibold">{nome}</span>
            <span className="whitespace-nowrap text-muted">{min} min</span>
          </li>
        ))}
      </ol>
    </div>
  );
};

/** Passo 3: a montanha por dentro, uma camada por competência. */
const DesenhoSaber = () => {
  const t = useT();
  const camadas = useMemo(
    () =>
      [
        { nome: t("Limites", "Limits"), valor: 92 },
        { nome: t("Regra da cadeia", "Chain rule"), valor: 64 },
        { nome: t("Integrais", "Integrals"), valor: 0 }
      ].map(({ nome, valor }, id) => ({ id, nome, valor, kind: valor >= 80 ? "ok" : valor ? "mid" : null, certas: 0, respostas: 0 }) as Camada),
    [t]
  );
  return <PalcoMaquete gira={false} descricao="" cena={{ camadas, semente: 1, marca: 1 }} />;
};

export const DesenhoPasso = ({ passo }: { passo: number }) =>
  passo === 0 ? <DesenhoMateria /> : passo === 1 ? <DesenhoRota /> : <DesenhoSaber />;

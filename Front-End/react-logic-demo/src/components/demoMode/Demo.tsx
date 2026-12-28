/*
O modo demonstração dentro do app: a faixa do alto e o tutorial guiado da visão atual.
O tutorial convida sozinho na primeira vez de cada visão; depois fica no botão "Tutorial".
*/
import { Suspense, lazy, useCallback, useState } from "react";
import { DemoKind, Session } from "../../services/api";
import { useT } from "../../i18n";
import { useToast } from "../ui/Toast";
import { estavaAberto, leGuardado, useGuardado } from "../tutorial/estado";
import type { Visao } from "../tutorial/roteiro";
import { DemoBanner } from "./DemoBanner";

const Guia = lazy(() => import("../tutorial/Guia").then((x) => ({ default: x.Guia })));
const Convite = lazy(() => import("../tutorial/Janelas").then((x) => ({ default: x.Convite })));
const Partes = lazy(() => import("../tutorial/Janelas").then((x) => ({ default: x.Partes })));

interface DemoProps {
  kind: Extract<DemoKind, Visao>;
  /** Conta (student_id): cada uma tem o próprio tutorial. */
  conta: number;
  /** false enquanto outra janela (privacidade) está na frente. */
  livre: boolean;
  onSwitched: (session: Session) => void;
}

export const Demo = ({ kind, conta, livre, onSwitched }: DemoProps) => {
  const t = useT();
  const toast = useToast();
  const { guardado, muda } = useGuardado(conta);
  const [aberto, setAberto] = useState<"convite" | "guia" | "partes" | null>(() =>
    guardado.situacao === "novo" ? "convite"
      : guardado.situacao !== "andamento" ? null
        : estavaAberto(conta) ? "guia" : "convite"
  );

  const comeca = async (parte?: string) => {
    const { ROTEIROS, passosDe } = await import("../tutorial/roteiro");
    const passos = passosDe(ROTEIROS[kind]);
    muda({ situacao: "andamento", passo: (passos.find((p) => p.parte === parte) ?? passos[0]).id });
    setAberto("guia");
  };
  const continua = () => {
    muda({ situacao: "andamento" });
    setAberto("guia");
  };
  const fecha = (aviso: string) => {
    setAberto(null);
    toast.notify(aviso);
    document.getElementById("demo-tutorial")?.focus({ preventScroll: true });
  };
  const noMeio = guardado.situacao === "andamento";
  const sai = useCallback(() => {
    muda({ situacao: "pausado" });
    fecha(t("Tutorial pausado. Para continuar, use “Tutorial”, no alto da página.", "Tutorial paused. To continue, use “Tutorial” at the top of the page."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muda, t]);
  const termina = useCallback((trocou = false) => {
    // Quem escolheu só algumas partes termina sem ter visto todas.
    void import("../tutorial/roteiro").then(({ ROTEIROS }) => {
      const ids = ROTEIROS[kind].map((p) => p.id);
      const { partes } = leGuardado(conta);
      const vistas = ids.filter((id, k) => k === ids.length - 1 || partes.includes(id));
      const todas = vistas.length === ids.length;
      muda({ situacao: todas ? "feito" : "pausado", passo: undefined, partes: vistas });
      if (trocou) return setAberto(null);
      fecha(todas
        ? t("Tutorial concluído. Para rever, use “Tutorial”, no alto da página.", "Tutorial complete. To go through it again, use “Tutorial” at the top of the page.")
        : t("Parte concluída. As outras estão em “Tutorial”, no alto da página.", "Part complete. The others are under “Tutorial” at the top of the page."));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muda, t, kind, conta]);

  return (
    <>
      <DemoBanner kind={kind} onSwitched={onSwitched} onTutorial={() => setAberto("partes")} />
      <Suspense fallback={null}>
        {livre && aberto === "convite" && (
          <Convite
            visao={kind}
            retomar={noMeio}
            onSim={() => (noMeio ? continua() : void comeca())}
            onNao={() => {
              muda({ situacao: noMeio ? "pausado" : "recusado" });
              setAberto(null);
            }}
          />
        )}
        {livre && aberto === "partes" && (
          <Partes
            visao={kind}
            guardado={guardado}
            onComecar={(p) => void comeca(p)}
            onContinuar={continua}
            onFechar={() => setAberto(noMeio ? "guia" : null)}
          />
        )}
        {livre && aberto === "guia" && <Guia visao={kind} conta={conta} guardado={guardado} muda={muda} onSair={sai} onFim={termina} />}
      </Suspense>
    </>
  );
};

/*
Migration 026 — faixa do modo DEMO ("Student View" do Canvas).

Aparece só nas contas de demonstração que podem trocar de visão (coordenador e
aluno de teste). O botão chama POST /demo/switch, que devolve a sessão da outra
conta do mesmo workspace. "Tutorial" abre o guia da visão atual (Demo.tsx).
*/
import { ArrowLeftRight, Compass, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { DemoKind, Session, switchDemoView } from "../../services/api";
import { useT } from "../../i18n";
import { useToast } from "../ui/Toast";

interface DemoBannerProps {
  kind: DemoKind;
  onSwitched: (session: Session) => void;
  onTutorial: () => void;
}

export const DemoBanner = ({ kind, onSwitched, onTutorial }: DemoBannerProps) => {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const coord = kind === "coordenador";

  const switchView = () => {
    setBusy(true);
    switchDemoView()
      .then(onSwitched)
      .catch(() => toast.error(t("Não foi possível trocar de visão agora.", "Couldn't switch views right now.")))
      .finally(() => setBusy(false));
  };

  return (
    <div className="border-b border-line bg-surface-2 text-ink">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2 lg:px-10">
        <p className="min-w-0 text-sm">
          {t("Demonstração, na visão de ", "Demo, viewing as ")}
          <strong className="font-semibold">{coord ? t("coordenador", "coordinator") : t("aluno de teste", "test student")}</strong>
          <span className="hidden text-muted lg:inline">
            {t(". Os alunos e os dados são de exemplo e só você vê.", ". Students and data are samples, and only you can see them.")}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button id="demo-tutorial" type="button" onClick={onTutorial} className="btn btn-sm -ml-3 hover:bg-surface lg:ml-0">
            <Compass size={16} aria-hidden="true" />
            {t("Tutorial", "Tutorial")}
          </button>
          <button type="button" data-guia="trocar-visao" onClick={switchView} disabled={busy} aria-busy={busy} className="btn btn-gh btn-sm">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <ArrowLeftRight size={16} aria-hidden="true" />}
            {coord ? t("Ver como aluno", "View as student") : t("Ver como coordenador", "View as coordinator")}
          </button>
        </div>
      </div>
    </div>
  );
};

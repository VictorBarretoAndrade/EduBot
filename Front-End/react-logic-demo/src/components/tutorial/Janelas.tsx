/* As duas janelas do tutorial: o convite ("Quer fazer o tutorial?") e a lista de partes. */
import { ChevronRight } from "lucide-react";
import { useT } from "../../i18n";
import { ExploradorAvatar } from "../brand/Explorador";
import { Modal } from "../entrada/Modal";
import { Marca } from "../ui/Relevo";
import { Guardado } from "./estado";
import { ROTEIROS, Visao } from "./roteiro";

interface ConviteProps {
  visao: Visao;
  /** Já tinha começado em outra visita. */
  retomar: boolean;
  onSim: () => void;
  onNao: () => void;
}

export const Convite = ({ visao, retomar, onSim, onNao }: ConviteProps) => {
  const t = useT();
  const coord = visao === "coordenador";
  return (
    <Modal
      tituloId="convite-titulo"
      onEscape={onNao}
      rodape={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onNao} className="btn btn-gh">{t("Agora não", "Not now")}</button>
          <button type="button" onClick={onSim} className="btn btn-pri">
            {retomar ? t("Continuar", "Continue") : t("Sim, quero fazer", "Yes, show me")}
          </button>
        </div>
      }
    >
      <div className="flex items-start gap-4">
        <ExploradorAvatar size={64} estado="encorajando" />
        <div className="min-w-0">
          <h1 id="convite-titulo" className="h-sec text-ink">
            {retomar
              ? t("Continuar o tutorial de onde parou?", "Pick up the tutorial where you left off?")
              : t("Quer fazer o tutorial?", "Want to take the tutorial?")}
          </h1>
          <p className="mt-2 text-ink">
            {coord
              ? t("O guia aponta onde clicar e explica cada tela da coordenação. Você aprende usando, em uns 5 minutos.",
                  "The guide points to where to click and explains each coordinator screen. You learn by doing, in about 5 minutes.")
              : t("Agora você é um aluno de teste. O guia mostra como o aluno estuda, pratica e acompanha o próprio progresso, em uns 4 minutos.",
                  "You're now a test student. The guide shows how students study, practice, and track their own progress, in about 4 minutes.")}
          </p>
        </div>
      </div>
      <h2 className="mt-6 text-sm text-muted">{t("Você vai passar por", "You'll go through")}</h2>
      <ol className="mt-2 grid gap-x-6 gap-y-1.5 text-ink sm:grid-cols-2">
        {ROTEIROS[visao].map((p, i) => (
          <li key={p.id} className="flex gap-2"><span className="text-muted" aria-hidden="true">{i + 1}.</span>{t(p.nome[0], p.nome[1])}</li>
        ))}
      </ol>
      <p className="mt-5 text-sm text-muted">
        {t("Dá para parar quando quiser. Ele fica em “Tutorial”, no alto da página.", "You can stop anytime. You'll find it under “Tutorial” at the top of the page.")}
      </p>
    </Modal>
  );
};

interface PartesProps {
  visao: Visao;
  guardado: Guardado;
  /** Parte escolhida, ou nada para começar do início. */
  onComecar: (parte?: string) => void;
  onContinuar: () => void;
  onFechar: () => void;
}

export const Partes = ({ visao, guardado, onComecar, onContinuar, onFechar }: PartesProps) => {
  const t = useT();
  const partes = ROTEIROS[visao];
  const noMeio = guardado.passo !== undefined && guardado.situacao !== "feito";
  const atual = noMeio ? guardado.passo!.split("/")[0] : null;
  return (
    <Modal
      tituloId="partes-titulo"
      onEscape={onFechar}
      rodape={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onFechar} className="btn btn-gh">{t("Fechar", "Close")}</button>
          <button type="button" onClick={() => (noMeio ? onContinuar() : onComecar())} className="btn btn-pri">
            {noMeio ? t("Continuar de onde parei", "Continue where I left off") : t("Começar do início", "Start from the beginning")}
          </button>
        </div>
      }
    >
      <h1 id="partes-titulo" className="h-sec text-ink">
        {visao === "coordenador" ? t("Tutorial da coordenação", "Coordinator tutorial") : t("Tutorial do aluno", "Student tutorial")}
      </h1>
      <p className="mt-1 text-ink">{t("Escolha uma parte ou siga na ordem.", "Pick a part or go in order.")}</p>
      <ol className="mt-4 divide-y divide-line border-y border-line">
        {partes.map((p) => {
          const vista = guardado.partes.includes(p.id);
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onComecar(p.id)} className="linha-abre !min-h-[52px]">
                <span className="flex min-w-0 items-center gap-3">
                  <Marca estado={p.id === atual ? "agora" : vista ? "feita" : "falta"} />
                  <span className="font-medium text-ink">{t(p.nome[0], p.nome[1])}</span>
                  <span className="sr-only">{p.id === atual ? t("(você está aqui)", "(you are here)") : vista ? t("(vista)", "(done)") : ""}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-sm text-muted">
                  {t(`${p.passos.length} passos`, `${p.passos.length} steps`)}
                  <ChevronRight size={18} aria-hidden="true" />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </Modal>
  );
};

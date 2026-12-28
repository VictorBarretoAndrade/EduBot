/*
A entrada do tutor no módulo: um botão só, no canto de baixo à direita, enquanto o chat está
fechado. O que o tutor tem a dizer no fim da leitura aparece no próprio texto (OvaReader),
porque um balão aqui cobria a leitura.
*/
import { ExploradorAvatar } from "../brand/Explorador";
import { useT } from "../../i18n";

interface StudyCompanionProps {
  /** Só o rosto, sem o texto: no quiz, para não cobrir a parede. */
  discreto?: boolean;
  onOpenTutor: () => void;
}

export const StudyCompanion = ({ discreto = false, onOpenTutor }: StudyCompanionProps) => {
  const t = useT();
  const rotulo = t("Perguntar ao tutor", "Ask the tutor");
  return (
    <div className="tutor-canto">
      <button type="button" data-guia="tutor" onClick={onOpenTutor} className={`tutor-botao${discreto ? " discreto" : ""}`} title={discreto ? rotulo : undefined} aria-label={rotulo}>
        <ExploradorAvatar size={40} estado="explicando" />
        <span>{rotulo}</span>
      </button>
    </div>
  );
};

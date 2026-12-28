/*
Um módulo na página da matéria: o nome, a bandeira que ele tem na montanha e os passos
(leitura, atividades, quiz), cada um com a situação e o link direto (#/modulo/:id/:passo).
*/
import { ArrowRight } from "lucide-react";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { BandeiraMini, Marca } from "./ui/Relevo";
import type { Etapa, ModuloTrilha } from "./trilha/modelo";
import { minutosAteABandeira } from "./trilha/rotaDados";
import { nomeDaEtapa, situacaoDaEtapa } from "./trilha/textos";

export const ModuleCard = ({ modulo, index, agora, neutro = false, onOpen }: {
  modulo: ModuloTrilha;
  index: number;
  /** O passo que o aluno faz agora, se for deste módulo. */
  agora?: Etapa;
  /** Prévia do professor: sem andamento. */
  neutro?: boolean;
  onOpen: () => void;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const { ova, etapas, bandeira, revisoes } = modulo;
  const min = minutosAteABandeira(modulo);
  const midias = ova.recursos.filter((r) => r.tipo === "video" || r.tipo === "podcast").length;

  const situacao = () => {
    if (revisoes.length) return plural(revisoes.length, lang, ["revisão para hoje", "revisões para hoje"], ["review due today", "reviews due today"]);
    if (bandeira === "feita") return t("Completo", "Complete");
    return t(`Cerca de ${min} min`, `About ${min} min`);
  };
  const detalhe = (e: Etapa): string => {
    if (e.tipo === "leitura" && midias) return plural(midias, lang, ["vídeo ou áudio", "vídeos e áudios"], ["video or audio", "videos and audio"]);
    if (e.tipo === "quiz" && ova.quiz && ova.quiz.respondidas > 0 && !neutro)
      return t(`${ova.quiz.acertos} de ${ova.quiz.respondidas} certas`, `${ova.quiz.acertos} of ${ova.quiz.respondidas} correct`);
    return "";
  };

  const sit = (e: Etapa) => {
    if (neutro) return e.tipo === "atividades" ? e.total : "";
    return situacaoDaEtapa(e, t);
  };

  return (
    <article className="card overflow-hidden" aria-labelledby={`modulo-${ova.ova_id}`}>
      <button type="button" onClick={onOpen} data-guia="modulo" className="mod-topo">
        {!neutro && <BandeiraMini estado={bandeira} className="h-7 w-7" />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-muted">{t(`Módulo ${index + 1}`, `Module ${index + 1}`)}{!neutro && `. ${situacao()}`}</span>
          <h3 id={`modulo-${ova.ova_id}`} className="text-lg font-semibold text-ink">{ova.ova_name}</h3>
        </span>
        <ArrowRight size={20} className="mod-seta" aria-hidden="true" />
      </button>
      <ul className="mod-passos">
        {etapas.map((e) => (
          <li key={e.tipo}>
            <a href={e.href} className={neutro ? "!pl-4" : undefined}>
              {!neutro && <Marca estado={e.p >= 1 ? "feita" : e === agora ? "agora" : "falta"} />}
              <span className="font-medium text-ink">{nomeDaEtapa(e.tipo, t)}</span>
              <span className="text-sm text-muted">{detalhe(e)}</span>
              <span className="mod-sit">{sit(e)}</span>
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
};

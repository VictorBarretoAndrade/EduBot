/*
A cena da matéria, com duas vistas da MESMA montanha:
  Caminho             onde o aluno está e o que falta (Escalada);
  O que você já sabe  cada camada é uma competência (Maquete).
Em contêiner largo o painel fica à esquerda, no mesmo lugar nas duas vistas; em contêiner
estreito, embaixo. Tudo o que a cena mostra está também no painel, em texto e com link.
*/
import { ArrowRight } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CompetencyState } from "../../services/api";
import { useT } from "../../i18n";
import { Marca } from "../ui/Relevo";
import { ListaCamadas, PalcoMaquete, PraticarOQueFalta, agrupaCamadas, descreveMaquete, resumoMaquete, useDestaque } from "./Maquete";
import { MontanhaGrande } from "./Montanha";
import { linkRevisao, type Trilha } from "./modelo";
import { acaoDa, nomeDaEtapa, passoDeAgora, situacaoDaEtapa } from "./textos";

const LARGURA_PAINEL = 356; // 20 de margem + 336 (montanha.css)
const LARGO = 800;

export type Vista = "caminho" | "sabe";

export const TrocaVista = ({ vista, onTroca }: { vista: Vista; onTroca: (v: Vista) => void }) => {
  const t = useT();
  return (
    <div className="seg mon-vistas" role="group" aria-label={t("O que mostrar na montanha", "What to show on the mountain")}>
      <button type="button" data-guia="vista-caminho" aria-pressed={vista === "caminho"} onClick={() => onTroca("caminho")}>{t("Caminho", "Path")}</button>
      <button type="button" data-guia="vista-sabe" aria-pressed={vista === "sabe"} onClick={() => onTroca("sabe")}>{t("O que já sei", "What I know")}</button>
    </div>
  );
};

/** Painel do caminho: o módulo de agora, passo a passo, e o que ficou pendente. */
const PainelCaminho = ({ trilha }: { trilha: Trilha }) => {
  const t = useT();
  const agora = passoDeAgora(trilha);
  const modulo = agora && trilha.modulos[agora.mod];
  const caidos = trilha.modulos.filter((m) => m.revisoes.length);
  const atras = agora
    ? trilha.modulos.slice(0, agora.mod).flatMap((m, i) => m.etapas.filter((e) => e.p < 1).map((e) => ({ e, i })))
    : [];

  return (
    <>
      {agora && modulo ? (
        <div>
          <p className="text-sm text-muted">{t(`Módulo ${agora.mod + 1} de ${trilha.modulos.length}`, `Module ${agora.mod + 1} of ${trilha.modulos.length}`)}</p>
          <h2 className="text-lg font-semibold text-ink">{modulo.ova.ova_name}</h2>
          <ul className="mon-etapas mt-2">
            {modulo.etapas.map((e) => (
              <li key={e.tipo}>
                <a href={e.href} className={e === agora.etapa ? "agora" : undefined} aria-current={e === agora.etapa ? "step" : undefined}>
                  <Marca estado={e.p >= 1 ? "feita" : e === agora.etapa ? "agora" : "falta"} />
                  <span>{nomeDaEtapa(e.tipo, t)}</span>
                  <span className="sit">{situacaoDaEtapa(e, t)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div>
          <h2 className="text-lg font-semibold text-ink">{t("Você chegou ao topo", "You reached the top")}</h2>
          <p className="mt-1 text-ink">
            {trilha.revisoes
              ? t("Falta revisar para as bandeiras ficarem de pé.", "Review what's due to keep the flags standing.")
              : t("Não há nada para revisar hoje.", "There's nothing to review today.")}
          </p>
        </div>
      )}

      {atras.length > 0 && (
        <div>
          <h3 className="text-sm text-muted">{t("Ficou para trás", "Left behind")}</h3>
          <ul>
            {atras.map(({ e, i }) => (
              <li key={`${i}-${e.tipo}`}>
                <a href={e.href} className="mon-pendente">{t(`${nomeDaEtapa(e.tipo, t)} do módulo ${i + 1}`, `Module ${i + 1}: ${nomeDaEtapa(e.tipo, t)}`)}</a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {caidos.length > 0 && (
        <div>
          <h3 className="text-sm text-muted">{t("Para revisar hoje", "To review today")}</h3>
          <ul>
            {caidos.flatMap((m) =>
              m.revisoes.map((r) => (
                <li key={r.review_id}>
                  <a href={linkRevisao(m.ova.ova_id, [r.competency_id])} className="mon-pendente">{r.competencia ?? m.ova.ova_name}</a>
                </li>
              ))
            )}
          </ul>
        </div>
      )}

      {agora ? (
        <a href={agora.etapa.href} className="btn btn-acc">
          {acaoDa(agora.etapa, t)}
          <ArrowRight size={18} className="arw" aria-hidden="true" />
        </a>
      ) : caidos.length > 0 ? (
        <a href={linkRevisao(caidos[0].ova.ova_id, caidos[0].revisoes.map((r) => r.competency_id))} className="btn btn-acc">
          {t("Revisar agora", "Review now")}
          <ArrowRight size={18} className="arw" aria-hidden="true" />
        </a>
      ) : null}
    </>
  );
};

const VistaSabe = ({ trilha, competencias }: { trilha: Trilha; competencias: CompetencyState[] }) => {
  const t = useT();
  const ligacao = useDestaque();
  const materia = useMemo(
    () => agrupaCamadas(competencias, trilha.modulos.flatMap((m) => m.revisoes), trilha.nome)[0],
    [competencias, trilha]
  );
  return (
    <>
      <div className="mon-tela">
        <PalcoMaquete
          descricao={descreveMaquete(materia, t)}
          cena={{ camadas: materia.camadas, semente: materia.id, marca: materia.camadas.findIndex((c) => c.id === ligacao.destaque) }}
        />
      </div>
      <div className="mon-painel sabe">
        <div className="px-4">
          <h2 className="text-lg font-semibold text-ink">{resumoMaquete(materia, t)}</h2>
          <p className="mt-1 text-sm text-muted">{t("Cada camada é uma competência: quanto mais grossa, mais você sabe. O tracejado é o que falta. A meta é 80 de 100.", "Each layer is a learning outcome: the thicker it is, the more you know. The dashed part is what's left. The goal is 80 out of 100.")}</p>
        </div>
        <ListaCamadas materia={materia} ligacao={ligacao} />
        <PraticarOQueFalta camadas={materia.camadas} />
      </div>
    </>
  );
};

export const Subida = ({ trilha, alunoId, vista, competencias }: { trilha: Trilha; alunoId: number; vista: Vista; competencias: CompetencyState[] }) => {
  const ref = useRef<HTMLDivElement>(null);
  // null até medir: a cena já nasce no formato certo, sem um quadro no formato estreito.
  const [larga, setLarga] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mede = () => setLarga(el.clientWidth >= LARGO);
    mede();
    const ro = new ResizeObserver(mede);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} data-guia="subida" className={`mon-subida${larga ? " larga" : ""}`}>
      {vista === "sabe" ? (
        <VistaSabe trilha={trilha} competencias={competencias} />
      ) : (
        <>
          {larga === null ? (
            <div className="mon-tela" />
          ) : (
            <MontanhaGrande
              trilha={trilha}
              alunoId={alunoId}
              larga={larga}
              reservado={LARGURA_PAINEL}
              festa={trilha.noTopo && trilha.revisoes === 0 && trilha.proxima === null}
            />
          )}
          <div className="mon-painel"><PainelCaminho trilha={trilha} /></div>
        </>
      )}
    </div>
  );
};

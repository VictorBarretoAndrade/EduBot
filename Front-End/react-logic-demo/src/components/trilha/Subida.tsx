/*
A cena grande da matéria com o painel "onde estou, o que falta". Em contêiner largo o
painel fica sobre a paisagem, à esquerda da montanha; em contêiner estreito, embaixo.
Tudo o que a cena mostra está também no painel, em texto e com link.
*/
import { ArrowRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { MontanhaGrande } from "./Montanha";
import type { Etapa, Trilha } from "./modelo";
import { acaoDa } from "./textos";

const LARGURA_PAINEL = 356; // 20 de margem + 336 (montanha.css)
const LARGO = 800;

const Marca = ({ estado }: { estado: "feita" | "agora" | "falta" }) => (
  <svg className="mon-marca" viewBox="0 0 18 18" aria-hidden="true">
    {estado === "feita" ? (
      <>
        <circle cx="9" cy="9" r="9" fill="rgb(var(--mata))" />
        <path d="M5 9.4L8 12.2L13.2 6.4" fill="none" stroke="rgb(var(--surface))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ) : (
      <>
        <circle cx="9" cy="9" r="7.8" fill="none" stroke={estado === "agora" ? "rgb(var(--trail))" : "rgb(var(--line-strong))"} strokeWidth="2.2" strokeDasharray={estado === "falta" ? "3 2.6" : undefined} />
        {estado === "agora" && <circle cx="9" cy="9" r="3.6" fill="rgb(var(--trail))" />}
      </>
    )}
  </svg>
);

export const Subida = ({ trilha, alunoId, onBack }: { trilha: Trilha; alunoId: number; onBack: () => void }) => {
  const t = useT();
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

  const total = trilha.modulos.length;
  const foco = trilha.proxima;
  const modulo = foco ? trilha.modulos[foco.mod] : null;
  const etapaAberta = modulo && foco ? modulo.etapas[foco.etapa] : null;
  // Quiz travado pela leitura mínima: o próximo passo real é a leitura.
  const alvo = etapaAberta?.travado && modulo ? modulo.etapas[0] : etapaAberta;
  const caidos = trilha.modulos.filter((m) => m.revisoes.length);
  const atras = trilha.modulos
    .map((m, i) => ({ m, i, abertas: m.etapas.filter((e) => e.p < 1) }))
    .filter((x) => foco !== null && x.i < foco.mod && x.abertas.length > 0);

  const nome = (e: Etapa) => (e.tipo === "leitura" ? t("Leitura", "Reading") : e.tipo === "atividades" ? t("Atividades", "Activities") : "Quiz");
  const sit = (e: Etapa) => {
    if (e.p >= 1) return e.tipo === "quiz" ? t("Feito", "Done") : e.tipo === "leitura" ? t("Feita", "Done") : t("Feitas", "Done");
    if (e.tipo === "leitura") return e.p > 0 ? t(`${Math.round(e.p * 100)}% lido`, `${Math.round(e.p * 100)}% read`) : t("A fazer", "To do");
    if (e.tipo === "atividades") return t(`${e.feitas} de ${e.total}`, `${e.feitas} of ${e.total}`);
    return e.travado ? t("Libera com a leitura", "Unlocks with reading") : t("A fazer", "To do");
  };

  return (
    <div ref={ref} className={`mon-subida${larga ? " larga" : ""}`}>
      {larga !== null && (
        <MontanhaGrande
          trilha={trilha}
          alunoId={alunoId}
          larga={larga}
          reservado={LARGURA_PAINEL}
          festa={trilha.noTopo && trilha.revisoes === 0 && trilha.proxima === null}
        />
      )}
      <div className="mon-painel">
        <button type="button" onClick={onBack} className="-my-2 min-h-[44px] justify-self-start text-muted underline underline-offset-4 hover:text-ink">
          {t("Todas as matérias", "All courses")}
        </button>
        <h1 className="text-balance text-[30px] font-bold leading-[1.05] tracking-[-0.035em] text-ink">{trilha.nome}</h1>

        {modulo && foco ? (
          <div>
            <p className="font-semibold text-ink">
              {t(`Módulo ${foco.mod + 1} de ${total}: ${modulo.ova.ova_name}`, `Module ${foco.mod + 1} of ${total}: ${modulo.ova.ova_name}`)}
            </p>
            <ul className="mon-etapas mt-2">
              {modulo.etapas.map((e) => (
                <li key={e.tipo}>
                  <a href={e.href} className={e === alvo ? "agora" : undefined} aria-current={e === alvo ? "step" : undefined}>
                    <Marca estado={e.p >= 1 ? "feita" : e === alvo ? "agora" : "falta"} />
                    <span>{nome(e)}</span>
                    <span className="sit">{sit(e)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-ink">
            {trilha.revisoes
              ? t("Você chegou ao topo. Falta revisar para a bandeira ficar de pé.", "You reached the top. Review what's due to keep the flag standing.")
              : t("Você chegou ao topo e não há nada para revisar hoje.", "You reached the top and there's nothing to review today.")}
          </p>
        )}

        {atras.length > 0 && (
          <div className="text-[15px] text-ink">
            <p className="text-muted">{t("Ficou para trás:", "Left behind:")}</p>
            <ul>
              {atras.flatMap(({ i, abertas }) =>
                abertas.map((e) => (
                  <li key={`${i}-${e.tipo}`}>
                    <a href={e.href} className="inline-block py-1.5 underline underline-offset-4">
                      {t(`${nome(e)} do módulo ${i + 1}`, `Module ${i + 1}: ${nome(e)}`)}
                    </a>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}

        {caidos.length > 0 && (
          <div className="text-[15px] text-ink">
            <p className="text-muted">{t("Para revisar hoje:", "To review today:")}</p>
            <ul>
              {caidos.flatMap((m) =>
                m.revisoes.map((r) => (
                  <li key={r.review_id}>
                    <a href={`#/modulo/${m.ova.ova_id}/quiz`} className="inline-block py-1.5 underline underline-offset-4">
                      {r.competencia ?? m.ova.ova_name}
                    </a>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}

        {alvo ? (
          <a href={alvo.href} className="btn btn-acc">
            {acaoDa(alvo, t)}
            <ArrowRight size={18} className="arw" aria-hidden="true" />
          </a>
        ) : caidos.length > 0 ? (
          <a href={`#/modulo/${caidos[0].ova.ova_id}/quiz`} className="btn btn-acc">
            {t("Revisar agora", "Review now")}
            <ArrowRight size={18} className="arw" aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </div>
  );
};

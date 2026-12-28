/* O que o professor passou com data e o aluno ainda não fez, na tela inicial. Some quando
   não há nada: a lista vazia não precisa de espaço. */
import { ArrowRight, CalendarClock } from "lucide-react";
import { useEffect, useState } from "react";
import { AtividadeParaFazer, getMinhasAtividades } from "../services/api";
import { useLanguage } from "../i18n";
import { formatDia } from "../services/format";
import { useCorte } from "./professor/comum";

export const ComPrazo = () => {
  const { t, lang } = useLanguage();
  const [lista, setLista] = useState<AtividadeParaFazer[]>([]);
  useEffect(() => {
    let vivo = true;
    // Sem a rota (servidor anterior) ou com falha, a tela fica como era.
    getMinhasAtividades()
      .then((r) => {
        if (vivo) setLista(r.atividades.filter((a) => a.situacao !== "feita" && a.situacao !== "feita_atrasada"));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [lang]);
  const [visiveis, mais] = useCorte(lista, 3, (n) => t(`Ver mais ${n}`, `Show ${n} more`));
  if (lista.length === 0) return null;

  const quando = (a: AtividadeParaFazer) => {
    if (a.dias < 0) return t(`O prazo era ${formatDia(a.prazo, lang)}. Ainda dá para fazer.`, `It was due ${formatDia(a.prazo, lang)}. You can still do it.`);
    if (a.dias === 0) return t("Vence hoje", "Due today");
    if (a.dias === 1) return t("Vence amanhã", "Due tomorrow");
    return t(`Até ${formatDia(a.prazo, lang)}`, `Due ${formatDia(a.prazo, lang)}`);
  };

  return (
    <section aria-labelledby="com-prazo">
      <h2 id="com-prazo" className="h-sec mb-3 text-ink">{t("Com prazo", "Due soon")}</h2>
      <ul className="divide-y divide-line border-y border-line">
        {visiveis.map((a) => (
          <li key={a.assignment_id} className="fazer-item">
            <CalendarClock size={20} className="mt-0.5 text-muted" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold text-ink">{a.modulo}</p>
              <p className="text-sm text-muted"><span className={a.dias <= 1 ? "font-semibold text-ink" : undefined}>{quando(a)}</span> · {a.materia}</p>
              {a.recado && (
                <p className="mt-1 max-w-[64ch] text-ink">
                  {a.professor && <span className="text-muted">{a.professor}: </span>}
                  {a.recado}
                </p>
              )}
            </div>
            <div className="fazer-acoes">
              <a href={`#/modulo/${a.ova_id}`} className="btn btn-gh btn-sm">
                {a.situacao === "fazendo" ? t("Continuar", "Continue") : t("Abrir", "Open")}
                <span className="sr-only">: {a.modulo}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            </div>
          </li>
        ))}
      </ul>
      {mais}
    </section>
  );
};

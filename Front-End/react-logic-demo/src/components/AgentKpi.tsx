/*
B.6 — KPI do agente Learnia: frase-resumo da eficácia global, barra empilhada
por tipo de intervenção (aceita/melhorou, dispensada/expirada e pendente) e
chips compactos por formato sugerido. Sem emoji e sem depender só de cor.
*/
import { AlertTriangle, BookOpen, FileText, Headphones, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { AgentKpi as AgentKpiType, AgentKpiByFormat, getAgentKpi } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { RelevoLoader } from "./brand/RelevoLoader";
import { noticeTypeLabel, resourceTypeLabel } from "../services/labels";

function rateColor(rate: number | null): string {
  if (rate == null) return "text-muted";
  if (rate >= 0.6) return "text-mata";
  if (rate >= 0.3) return "text-ink";
  return "text-trail-text";
}

function formatIcon(formato: string) {
  if (formato === "video") return <Video size={15} className="shrink-0 text-muted" aria-hidden="true" />;
  if (formato === "texto") return <BookOpen size={15} className="shrink-0 text-muted" aria-hidden="true" />;
  if (formato === "podcast") return <Headphones size={15} className="shrink-0 text-muted" aria-hidden="true" />;
  return <FileText size={15} className="shrink-0 text-muted" aria-hidden="true" />;
}

export const AgentKpi = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [kpis, setKpis] = useState<AgentKpiType[] | null>(null);
  const [byFormat, setByFormat] = useState<AgentKpiByFormat[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    getAgentKpi()
      .then((r) => {
        setKpis(r.kpis ?? []);
        setByFormat(r.kpis_por_formato ?? []);
      })
      .catch(() => setError(true));
  }, []);

  if (!error && kpis !== null && kpis.length === 0) return null;

  const totalEnviadas = kpis ? kpis.reduce((acc, k) => acc + k.total, 0) : 0;
  const totalClassificadas = kpis ? kpis.reduce((acc, k) => acc + k.classificadas, 0) : 0;
  const totalSucesso = kpis ? kpis.reduce((acc, k) => acc + k.aceita + k.melhorou, 0) : 0;
  const totalPendentes = kpis ? kpis.reduce((acc, k) => acc + k.pendente, 0) : 0;
  const taxaGeral = totalClassificadas > 0 ? Math.round((100 * totalSucesso) / totalClassificadas) : null;

  const describeRowCounts = (sucesso: number, rejeitada: number, pendente: number): string => {
    const partes: string[] = [];
    if (sucesso > 0) {
      partes.push(`${sucesso} ${sucesso === 1 ? t("aceita", "accepted") : t("aceitas", "accepted")}`);
    }
    if (rejeitada > 0) {
      partes.push(`${rejeitada} ${rejeitada === 1 ? t("dispensada", "dismissed") : t("dispensadas", "dismissed")}`);
    }
    if (pendente > 0) {
      partes.push(`${pendente} ${pendente === 1 ? t("pendente", "pending") : t("pendentes", "pending")}`);
    }
    return partes.length > 0 ? partes.join(" · ") : `0 ${t("intervenções", "interventions")}`;
  };

  return (
    <div className="card p-6">
      <h2 className="lab">
        <span>{t("Desempenho do agente Learnia", "Learnia agent performance")}</span>
      </h2>

      {error ? (
        <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-trail-text">
          <AlertTriangle size={16} aria-hidden="true" />
          {t("Não foi possível carregar o desempenho do agente.", "Couldn't load agent performance.")}
        </p>
      ) : kpis === null ? (
        <div className="flex justify-center py-6">
          <RelevoLoader size={32} />
          <span className="sr-only" role="status">{t("Carregando", "Loading")}</span>
        </div>
      ) : (
        <>
          <p className="mt-3 text-lg font-semibold leading-snug text-ink sm:text-xl num">
            {totalEnviadas}{" "}
            {totalEnviadas === 1
              ? t("intervenção enviada", "intervention sent")
              : t("intervenções enviadas", "interventions sent")}
            {" · "}
            {taxaGeral !== null ? (
              <span>
                {taxaGeral}% {t("aceitas ou com melhora", "accepted or improved")}
              </span>
            ) : (
              <span className="font-normal text-muted">
                {t("aguardando a resposta dos alunos", "awaiting student response")} ({totalPendentes}{" "}
                {totalPendentes === 1 ? t("pendente", "pending") : t("pendentes", "pending")})
              </span>
            )}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded border border-line bg-bg px-3.5 py-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-mata" aria-hidden="true" />
              {t("Aceita ou com melhora", "Accepted or improved")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-trail" aria-hidden="true" />
              {t("Dispensada ou expirada", "Dismissed or expired")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-ink/20" aria-hidden="true" />
              {t("Pendente", "Pending")}
            </span>
          </div>

          <ul className="mt-4 divide-y divide-line">
            {kpis.map((k) => {
              const sucesso = k.aceita + k.melhorou;
              const rejeitada = k.dispensada + k.expirada;
              const pendente = k.pendente;
              const soma = sucesso + rejeitada + pendente;
              const taxaTexto = k.taxa_aceitacao != null ? `${Math.round(k.taxa_aceitacao * 100)}%` : "—";

              return (
                <li
                  key={k.tipo}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:gap-4"
                >
                  <span className="text-sm font-semibold text-ink sm:w-48 sm:shrink-0">
                    {noticeTypeLabel(k.tipo, lang)}
                  </span>

                  <div
                    className="flex h-2.5 w-full flex-1 overflow-hidden rounded-full bg-surface-2"
                    aria-hidden="true"
                  >
                    {soma > 0 && sucesso > 0 && (
                      <div
                        className="h-full bg-mata"
                        style={{ width: `${(sucesso / soma) * 100}%` }}
                      />
                    )}
                    {soma > 0 && rejeitada > 0 && (
                      <div
                        className="h-full bg-trail"
                        style={{ width: `${(rejeitada / soma) * 100}%` }}
                      />
                    )}
                    {soma > 0 && pendente > 0 && (
                      <div
                        className="h-full bg-ink/20"
                        style={{ width: `${(pendente / soma) * 100}%` }}
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:shrink-0 sm:justify-end">
                    <span className="text-xs text-muted num">
                      {describeRowCounts(sucesso, rejeitada, pendente)}
                    </span>
                    <span
                      className={`num w-12 text-right text-sm font-bold ${rateColor(k.taxa_aceitacao)}`}
                      aria-label={`${t("Taxa de aceitação", "Acceptance rate")}: ${
                        k.taxa_aceitacao != null ? taxaTexto : t("sem dados classificados", "not classified yet")
                      }`}
                    >
                      {taxaTexto}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* P.3 — a que formato sugerido a turma responde melhor */}
          {byFormat.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="k k-muted">
                {t("Por formato sugerido", "By suggested format")}
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-2.5">
                {byFormat.map((f) => (
                  <div
                    key={f.formato}
                    className="inline-flex items-center gap-2 rounded border border-line bg-bg px-3 py-1.5 text-sm"
                  >
                    {formatIcon(f.formato)}
                    <span className="font-medium text-ink">{resourceTypeLabel(f.formato, lang)}</span>
                    <span className={`num font-bold ${rateColor(f.taxa_aceitacao)}`}>
                      {f.taxa_aceitacao != null ? `${Math.round(f.taxa_aceitacao * 100)}%` : "—"}
                    </span>
                    <span className="num text-xs text-muted">({f.total})</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

/*
Visão agregada das competências da turma para o coordenador: agrupa por matéria,
ordena das mais críticas (menor domínio médio) primeiro e mostra a distribuição
dos alunos nas 3 faixas (frágil, em desenvolvimento e na meta).
A barra empilhada é decorativa (aria-hidden); os números e marcas em texto
carregam toda a informação.
*/
import { MasteryColumn } from "../services/api";
import { useT } from "../i18n";

interface SubjectGroup {
  key: string;
  nome: string;
  itens: MasteryColumn[];
}

export const OutcomesOverview = ({ competencias }: { competencias: MasteryColumn[] }) => {
  const t = useT();

  const gruposMap = new Map<string, SubjectGroup>();
  for (const c of competencias) {
    const nomeGrupo = c.subject_nome?.trim() || t("Outras competências", "Other learning outcomes");
    const chave = c.subject_id != null ? `id-${c.subject_id}` : `nome-${nomeGrupo}`;
    const existente = gruposMap.get(chave);
    if (existente) {
      existente.itens.push(c);
    } else {
      gruposMap.set(chave, { key: chave, nome: nomeGrupo, itens: [c] });
    }
  }

  const grupos = Array.from(gruposMap.values()).map((g) => ({
    ...g,
    itens: [...g.itens].sort((a, b) => {
      const ma = a.n > 0 && a.media != null ? a.media : Number.POSITIVE_INFINITY;
      const mb = b.n > 0 && b.media != null ? b.media : Number.POSITIVE_INFINITY;
      if (ma !== mb) return ma - mb;
      return a.nome.localeCompare(b.nome);
    })
  }));

  return (
    <div className="card p-6">
      <h2 className="lab">{t("Competências da turma", "Class learning outcomes")}</h2>
      <p className="mt-1 text-sm text-muted">
        {t(
          "Cada barra mostra como os alunos se dividem por faixa de domínio estimado, das competências mais críticas primeiro.",
          "Each bar shows how students fall across estimated mastery bands, ordered most critical first."
        )}
      </p>

      {competencias.length === 0 ? (
        <p className="mt-4 rounded bg-bg p-4 text-sm text-muted">
          {t(
            "Ainda não há dados de competências para esta turma.",
            "No learning outcome data available for this class yet."
          )}
        </p>
      ) : (
        <>
          {/* Legenda única no topo */}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded border border-line bg-bg px-3.5 py-2.5 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-trail" aria-hidden="true" />
              {t("Frágil (< 40%)", "Fragile (< 40%)")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-ink/30" aria-hidden="true" />
              {t("Em desenvolvimento (40–79%)", "Developing (40–79%)")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-mata" aria-hidden="true" />
              {t("Na meta (≥ 80% · ✓)", "On target (≥ 80% · ✓)")}
            </span>
          </div>

          <div className="mt-5 space-y-6">
            {grupos.map((g) => (
              <div key={g.key}>
                <h3 className="k k-muted border-b border-line pb-2">{g.nome}</h3>
                <ul className="divide-y divide-line">
                  {g.itens.map((c) => {
                    const semDados = c.n === 0 || c.media == null;
                    const media = c.media;
                    const pct = !semDados && media != null ? Math.round(media * 100) : null;
                    const { fragil, em_desenvolvimento: emDev, desenvolvida: desenv } = c.distribuicao;
                    const totalDist = fragil + emDev + desenv;

                    return (
                      <li key={c.competency_id} className="py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-sm font-semibold text-ink break-words">{c.nome}</span>
                          {semDados || media == null || pct == null ? (
                            <span className="shrink-0 text-xs text-muted">
                              {t("sem dados ainda", "no data yet")}
                            </span>
                          ) : media >= 0.8 ? (
                            <span className="tag tag-ok num shrink-0 font-semibold">✓ {pct}%</span>
                          ) : media < 0.4 ? (
                            <span className="tag tag-low num shrink-0 font-semibold">▲ {pct}%</span>
                          ) : (
                            <span className="tag tag-mid num shrink-0 font-semibold">{pct}%</span>
                          )}
                        </div>

                        {!semDados && totalDist > 0 && (
                          <div className="mt-2">
                            <div
                              className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-2"
                              aria-hidden="true"
                            >
                              {fragil > 0 && (
                                <div
                                  className="h-full bg-trail"
                                  style={{ width: `${(fragil / totalDist) * 100}%` }}
                                />
                              )}
                              {emDev > 0 && (
                                <div
                                  className="h-full bg-ink/30"
                                  style={{ width: `${(emDev / totalDist) * 100}%` }}
                                />
                              )}
                              {desenv > 0 && (
                                <div
                                  className="h-full bg-mata"
                                  style={{ width: `${(desenv / totalDist) * 100}%` }}
                                />
                              )}
                            </div>
                            <p className="mt-1.5 text-xs text-muted num">
                              <span className={fragil > 0 ? "font-medium text-trail-text" : ""}>
                                {fragil} {fragil === 1 ? t("frágil", "fragile") : t("frágeis", "fragile")}
                              </span>
                              {" · "}
                              <span className={emDev > 0 ? "font-medium text-ink" : ""}>
                                {emDev} {t("em desenvolvimento", "developing")}
                              </span>
                              {" · "}
                              <span className={desenv > 0 ? "font-medium text-mata" : ""}>
                                {desenv} {t("na meta", "on target")}
                              </span>
                            </p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

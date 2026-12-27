/*
B.6 — as sugestões da Learnia funcionam? Uma frase com a eficácia geral e uma tabela por
tipo de sugestão e por formato (P.3), com as mesmas colunas para comparar.
"Aceitas" soma aceita + melhorou; "Não aceitas", dispensada + expirada.
*/
import { useEffect, useState } from "react";
import { AgentKpi as AgentKpiType, AgentKpiByFormat, getAgentKpi } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";
import { noticeTypeLabel, resourceTypeLabel } from "../services/labels";
import { ErroDeCarga } from "./professor/comum";
import { maiuscula } from "./professor/situacao";

type Linha = Omit<AgentKpiByFormat, "formato"> & { nome: string };

/** Tipos com o mesmo nome na tela ("reforco" e "personalized_ova") viram uma linha só, com a mesma conta do backend. */
const junta = (linhas: Linha[]): Linha[] => {
  const porNome = new Map<string, Linha>();
  for (const l of linhas) {
    const j = porNome.get(l.nome);
    if (!j) { porNome.set(l.nome, { ...l }); continue; }
    for (const c of ["total", "classificadas", "aceita", "melhorou", "dispensada", "expirada", "pendente"] as const) j[c] += l[c];
    j.taxa_aceitacao = j.classificadas ? (j.aceita + j.melhorou) / j.classificadas : null;
  }
  return [...porNome.values()].sort((a, b) => (b.taxa_aceitacao ?? -1) - (a.taxa_aceitacao ?? -1) || b.total - a.total);
};

const Tabela = ({ titulo, linhas }: { titulo: string; linhas: Linha[] }) => {
  const t = useT();
  const col = {
    enviadas: t("Enviadas", "Sent"),
    aceitas: t("Aceitas", "Accepted"),
    recusadas: t("Não aceitas", "Not accepted"),
    espera: t("Aguardando", "Waiting"),
    taxa: t("Aceitação", "Acceptance")
  };
  return (
    <table className="tab-lista prof-kpi">
      {/* No celular o cabeçalho some e a legenda diz o que a lista compara. */}
      <caption className="sm:sr-only">{titulo}</caption>
      <thead>
        <tr>
          <th scope="col">{titulo}</th>
          {Object.values(col).map((c) => <th key={c} scope="col" className="dir">{c}</th>)}
        </tr>
      </thead>
      <tbody>
        {linhas.map((k) => (
          <tr key={k.nome}>
            <th scope="row">{k.nome}</th>
            <td className="dir" data-col={col.enviadas}>{k.total}</td>
            <td className="dir" data-col={col.aceitas}>{k.aceita + k.melhorou}</td>
            <td className="dir" data-col={col.recusadas}>{k.dispensada + k.expirada}</td>
            <td className="dir" data-col={col.espera}>{k.pendente}</td>
            <td className="dir" data-col={col.taxa}>
              {k.taxa_aceitacao != null ? <b className="font-semibold">{Math.round(k.taxa_aceitacao * 100)}%</b> : <span className="text-muted">{t("sem dados", "no data")}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const AgentKpi = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [kpis, setKpis] = useState<AgentKpiType[] | null>(null);
  const [byFormat, setByFormat] = useState<AgentKpiByFormat[]>([]);
  const [error, setError] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    setError(false);
    getAgentKpi()
      .then((r) => {
        if (!ativo) return;
        setKpis(r.kpis ?? []);
        setByFormat(r.kpis_por_formato ?? []);
      })
      .catch(() => ativo && setError(true));
    return () => { ativo = false; };
  }, [tentativa]);

  // Dois rótulos do aviso falam com o aluno ("Sentimos sua falta"); aqui quem lê é a coordenação.
  const nomeDoTipo = (tipo: string) =>
    tipo === "inatividade" ? t("Ausência", "Time away")
      : tipo === "mensagem_tutor" || tipo === "mensagem_proposta" ? t("Recado do professor", "Message from the instructor")
        : noticeTypeLabel(tipo === "personalized_ova" ? "ova_personalizada" : tipo, lang);
  const soma = (f: (k: AgentKpiType) => number) => (kpis ?? []).reduce((s, k) => s + f(k), 0);
  const enviadas = soma((k) => k.total);
  const respondidas = soma((k) => k.classificadas);
  const taxa = respondidas > 0 ? Math.round((100 * soma((k) => k.aceita + k.melhorou)) / respondidas) : null;

  return (
    <section aria-labelledby="sugestoes">
      <h2 id="sugestoes" className="h-sec text-ink">{t("Sugestões da Learnia aos alunos", "Learnia's suggestions to students")}</h2>
      {error ? (
        <div className="mt-2"><ErroDeCarga tentar={() => setTentativa((n) => n + 1)}>{t("Não foi possível carregar as sugestões.", "Couldn't load the suggestions.")}</ErroDeCarga></div>
      ) : kpis === null ? (
        <div className="flex justify-center py-8"><RelevoLoader size={40} hint={t("Carregando", "Loading")} /></div>
      ) : kpis.length === 0 ? (
        <p className="mt-1 text-muted">{t("A Learnia ainda não enviou nenhuma sugestão.", "Learnia hasn't sent any suggestions yet.")}</p>
      ) : (
        <>
          <p className="mt-1 text-muted">
            {plural(enviadas, lang, ["sugestão enviada", "sugestões enviadas"], ["suggestion sent", "suggestions sent"])}
            {taxa !== null
              ? t(`. Das respondidas, ${taxa}% foram aceitas ou trouxeram melhora.`, `. Of those answered, ${taxa}% were accepted or led to improvement.`)
              : t(". Os alunos ainda não responderam.", ". Students haven't replied yet.")}
          </p>
          <div className="mt-5"><Tabela titulo={t("Por tipo de sugestão", "By suggestion type")} linhas={junta(kpis.map((k) => ({ ...k, nome: nomeDoTipo(k.tipo) })))} /></div>
          {byFormat.length > 0 && (
            <div className="mt-8"><Tabela titulo={t("Por formato sugerido", "By suggested format")} linhas={byFormat.map((k) => ({ ...k, nome: maiuscula(resourceTypeLabel(k.formato, lang)) }))} /></div>
          )}
        </>
      )}
    </section>
  );
};

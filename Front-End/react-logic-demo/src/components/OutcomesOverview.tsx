/*
Competências para a coordenação: primeiro as que estão abaixo da meta, da mais fraca para a
mais forte, com a divisão dos alunos por estado; as que já estão na meta ficam recolhidas.
Mesma lista e mesmos estados que o aluno vê (ui/Dominio).
*/
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { MasteryColumn } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { ListaDominio, META, estadoDoValor, type ItemDominio } from "./ui/Dominio";
import { StatusIcon } from "./ui/Relevo";
import { enumera, semQuebra } from "./professor/situacao";

export const OutcomesOverview = ({ competencias }: { competencias: MasteryColumn[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [verNaMeta, setVerNaMeta] = useState(false);

  const itens = competencias.map((c) => {
    const valor = c.n > 0 && c.media != null ? Math.round(c.media * 100) : null;
    const { fragil, em_desenvolvimento: andamento, desenvolvida } = c.distribuicao;
    // "1 aluno precisa praticar, 2 em andamento e 5 na meta": só o primeiro grupo diz "aluno".
    const grupos: [number, string][] = [
      [fragil, fragil === 1 ? t("precisa praticar", "needs practice") : t("precisam praticar", "need practice")],
      [andamento, t("em andamento", "in progress")],
      [desenvolvida, t("na meta", "at goal")]
    ];
    const alunos = grupos
      .filter(([n]) => n > 0)
      .map(([n, situacao], i) => `${i === 0 ? plural(n, lang, ["aluno", "alunos"], ["student", "students"]) : n} ${situacao}`);
    const item: ItemDominio = {
      id: c.competency_id,
      nome: c.nome,
      valor: valor ?? 0,
      estado: estadoDoValor(valor),
      apoio: [c.subject_nome?.trim(), valor == null ? t("Ninguém respondeu ainda", "No answers yet") : semQuebra(enumera(alunos, t))].filter(Boolean).join(". ")
    };
    return item;
  });
  const abaixo = itens.filter((i) => i.estado !== "meta").sort((a, b) => Number(a.estado === "nao") - Number(b.estado === "nao") || a.valor - b.valor);
  const naMeta = itens.filter((i) => i.estado === "meta").sort((a, b) => a.valor - b.valor);

  return (
    <section aria-labelledby="competencias">
      <h2 id="competencias" className="h-sec text-ink">{t("Competências abaixo da meta", "Learning outcomes below goal")}</h2>
      {itens.length === 0 ? (
        <p className="mt-1 text-muted">{t("Aparecem aqui quando os alunos responderem os primeiros quizzes.", "They show up here once students answer their first quizzes.")}</p>
      ) : (
        <>
          <p className="mt-1 text-muted">
            {abaixo.length === 0
              ? t(`Nenhuma: a média das turmas chegou a ${META} em todas.`, `None: the class average reached ${META} in all of them.`)
              : t(`Média das turmas, de 0 a 100. A meta é ${META}.`, `Class averages from 0 to 100. The goal is ${META}.`)}
          </p>
          {abaixo.length > 0 && <div className="mt-2"><ListaDominio itens={abaixo} rotulo={t("Competências abaixo da meta", "Learning outcomes below goal")} /></div>}
          {naMeta.length > 0 && (
            <div className="mt-2">
              <h3>
                <button type="button" className="prof-grupo border-y border-line hover:bg-surface-2" aria-expanded={verNaMeta} aria-controls="na-meta" onClick={() => setVerNaMeta((v) => !v)}>
                  <span className="icone text-mata"><StatusIcon kind="ok" /></span>
                  {t(`${naMeta.length} na meta`, `${naMeta.length} at goal`)}
                  <ChevronDown size={20} aria-hidden="true" className={`ml-auto shrink-0 transition-transform ${verNaMeta ? "rotate-180" : ""}`} />
                </button>
              </h3>
              <div id="na-meta" hidden={!verNaMeta}>{verNaMeta && <ListaDominio itens={naMeta} rotulo={t("Competências na meta", "Learning outcomes at goal")} />}</div>
            </div>
          )}
        </>
      )}
    </section>
  );
};

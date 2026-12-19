/*
Migration 029 — "Acessos": quem está usando a aplicação. Só aparece para os e-mails
de EDUBOT_OWNER_EMAILS; o backend valida de novo (GET /auth/accesses → 403).
*/
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { AccessPerson, getAccesses } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";

// Planilha: aspas dobradas e apóstrofo no que começaria uma fórmula (o nome vem de fora).
const csvCell = (value: string | number): string => {
  const text = String(value);
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

export const AccessLog = () => {
  const t = useT();
  const { lang } = useLanguage();
  const [people, setPeople] = useState<AccessPerson[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setError(false);
    getAccesses()
      .then((r) => active && setPeople(r.pessoas))
      .catch(() => active && setError(true));
    return () => {
      active = false;
    };
  }, [reload]);

  const when = (iso: string) =>
    new Date(iso).toLocaleString(lang === "en" ? "en-US" : "pt-BR", { dateStyle: "short", timeStyle: "short" });
  const account = (p: AccessPerson) =>
    p.conta === "google" ? "Google" : p.conta === "demo" ? t("Demo sem login", "Demo without sign-in") : t("RA e senha", "ID and password");
  const headers = [
    t("Nome", "Name"), t("E-mail", "Email"), t("Entrou com", "Signed in with"), t("Primeiro acesso", "First access"),
    t("Último acesso", "Last access"), t("Acessos", "Visits"), t("OVAs criados", "Modules created")
  ];
  const cells = (p: AccessPerson) =>
    [p.nome, p.email ?? "—", account(p), when(p.primeiro_acesso), when(p.ultimo_acesso), p.acessos, p.ovas_criados];

  const download = () => {
    if (!people) return;
    const csv = [headers, ...people.map(cells)].map((row) => row.map(csvCell).join(";")).join("\r\n");
    // BOM: o Excel abre o UTF-8 com os acentos certos.
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "acessos-learnia.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="k k-muted">{t("Só você vê esta tela", "Only you can see this page")}</p>
          <h1 className="h-display mt-2 text-ink">{t("Acessos", "Access log")}</h1>
          <p className="mt-2 text-muted">
            {t("Quem entrou na Learnia, com qual e-mail e quando. Conta no máximo um retorno por dia para quem já estava conectado.",
               "Who signed in to Learnia, with which email, and when. Returning while still signed in counts at most once a day.")}
          </p>
        </div>
        {people && people.length > 0 && (
          <button type="button" onClick={download} className="btn btn-gh">
            <Download size={17} aria-hidden="true" />
            {t("Baixar planilha", "Download spreadsheet")}
          </button>
        )}
      </div>

      {error ? (
        <div role="alert" className="card border-l-2 border-l-trail p-6">
          <p className="font-semibold text-trail-text">{t("Não foi possível carregar os acessos.", "Couldn't load the access log.")}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)} className="btn btn-pri mt-4">{t("Tentar novamente", "Try again")}</button>
        </div>
      ) : !people ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
        </div>
      ) : people.length === 0 ? (
        <div className="card p-6 text-muted">{t("Nenhum acesso registrado ainda.", "No visits recorded yet.")}</div>
      ) : (
        <div className="card overflow-x-auto" tabIndex={0} role="region" aria-label={t("Tabela de acessos", "Access table")}>
          <table className="w-full min-w-[820px] text-left text-sm">
            <caption className="k k-muted px-5 py-3 text-left">{plural(people.length, lang, ["pessoa", "pessoas"], ["person", "people"])}</caption>
            <thead className="border-y border-line text-muted">
              <tr>{headers.map((h) => <th key={h} scope="col" className="px-5 py-3 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line text-ink">
              {people.map((p, i) => (
                <tr key={i}>
                  {cells(p).map((c, j) => (
                    <td key={j} className={`px-5 py-3 ${j === 0 ? "font-semibold" : j > 2 ? "num" : ""}`}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

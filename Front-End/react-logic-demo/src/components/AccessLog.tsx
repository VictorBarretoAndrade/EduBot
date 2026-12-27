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
import { ErroDeCarga } from "./professor/comum";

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
    t("Nome", "Name"), t("E-mail", "Email"), t("Entrou com", "Signed in with"), t("Primeiro acesso", "First visit"),
    t("Último acesso", "Last visit"), t("Acessos", "Visits"), t("Módulos criados", "Modules created")
  ];
  const cells = (p: AccessPerson) =>
    [p.nome, p.email ?? "", account(p), when(p.primeiro_acesso), when(p.ultimo_acesso), p.acessos, p.ovas_criados];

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
    <section>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className="h-display text-ink">{t("Acessos", "Access log")}</h1>
          <p className="mt-2 max-w-[72ch] text-muted">
            {t("Quem entrou na Learnia, com qual e-mail e quando. Só você vê esta tela. Quem já estava conectado conta no máximo um acesso por dia.",
               "Who signed in to Learnia, with which email, and when. Only you can see this page. Someone already signed in counts at most once a day.")}
          </p>
        </div>
        {people && people.length > 0 && (
          <button type="button" onClick={download} className="btn btn-gh">
            <Download size={18} aria-hidden="true" />
            {t("Baixar planilha", "Download spreadsheet")}
          </button>
        )}
      </div>

      <div className="mt-8">
        {error ? (
          <ErroDeCarga tentar={() => setReload((n) => n + 1)}>{t("Não foi possível carregar os acessos.", "Couldn't load the access log.")}</ErroDeCarga>
        ) : !people ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
          </div>
        ) : people.length === 0 ? (
          <p className="text-muted">{t("Ninguém entrou ainda.", "No one has signed in yet.")}</p>
        ) : (
          <>
            <h2 className="mb-3 font-semibold text-ink">{plural(people.length, lang, ["pessoa", "pessoas"], ["person", "people"])}</h2>
            <table className="tab-lista prof-uma prof-acessos">
              <thead>
                <tr>
                  <th scope="col">{t("Pessoa", "Person")}</th>
                  {headers.slice(2).map((h, i) => <th key={h} scope="col" className={i >= 3 ? "dir" : undefined}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {people.map((p, i) => (
                  <tr key={i}>
                    <th scope="row">
                      {p.nome}
                      {p.email && <span className="block break-all text-sm font-normal text-muted">{p.email}</span>}
                    </th>
                    {cells(p).slice(2).map((c, j) => (
                      <td key={j} data-col={headers[j + 2]} className={j >= 3 ? "dir" : undefined}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  );
};

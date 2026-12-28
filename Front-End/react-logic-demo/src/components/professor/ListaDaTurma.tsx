/*
"Lista da turma": o relatório em planilha (para quem vê a turma) e, para a coordenação, a
entrada de alunos por planilha e as contas desativadas.

A importação tem três tempos: colar ou escolher o arquivo, conferir linha a linha o que vai
acontecer (nada é gravado) e cadastrar. As senhas temporárias dos novos aparecem uma vez.
*/
import { Download, FileUp, Undo2, UserPlus } from "lucide-react";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import {
  ApiError,
  Atividade,
  LinhaDaPlanilha,
  MasteryRow,
  RosterInfo,
  TurmaStudent,
  TutorScope,
  getAtividades,
  getRoster,
  importaAlunos,
  setAlunoAtivo
} from "../../services/api";
import { useLanguage } from "../../i18n";
import { formatDate, plural } from "../../services/format";
import { baixaPlanilha, nomeDeArquivo, textoDaPlanilha } from "../../services/planilha";
import { Aviso } from "../entrada/Aviso";
import { useToast } from "../ui/Toast";
import { StatusIcon } from "../ui/Relevo";
import { mensagemDoServidor, useCorte } from "./comum";
import { situacaoDe } from "./situacao";

type T = (pt: string, en: string) => string;

const ERROS: Record<string, [string, string]> = {
  sem_matricula: ["sem matrícula", "no student ID"],
  matricula_invalida: ["matrícula com espaço ou símbolo que não serve", "student ID has a space or symbol we can't use"],
  repetida: ["matrícula repetida na planilha", "student ID appears twice in the sheet"],
  sem_nome: ["sem nome", "no name"],
  nome_longo: ["nome com mais de 100 letras", "name longer than 100 characters"],
  matricula_em_uso: ["matrícula já usada por outra conta", "student ID already used by another account"]
};
const oQueAcontece = (l: LinhaDaPlanilha, t: T): string => {
  if (l.situacao === "novo") return t("conta nova", "new account");
  if (l.situacao === "ja_na_turma") return t("já está na turma", "already in this class");
  if (l.situacao === "muda_de_turma") return l.detalhe ? t(`vem da turma ${l.detalhe}`, `moves from ${l.detalhe}`) : t("já tem conta, entra nesta turma", "has an account, joins this class");
  if (l.situacao === "reativa") return t("conta desativada volta a valer", "deactivated account is restored");
  const e = ERROS[l.detalhe ?? ""];
  return t(`não entra: ${e?.[0] ?? "linha com erro"}`, `skipped: ${e?.[1] ?? "row has an error"}`);
};

const Importar = ({ classId, arquivo, mudou, fechar }: { classId: number; arquivo: string; mudou: () => void; fechar: () => void }) => {
  const { t, lang } = useLanguage();
  const [texto, setTexto] = useState("");
  const [linhas, setLinhas] = useState<LinhaDaPlanilha[] | null>(null);
  const [gravado, setGravado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const passo = async (gravar: boolean) => {
    if (ocupado) return;
    setErro(null);
    setOcupado(true);
    try {
      const r = await importaAlunos(classId, texto, !gravar);
      setLinhas(r.linhas);
      setGravado(r.gravado);
      if (r.gravado) mudou();
      window.setTimeout(() => titulo.current?.focus(), 0);
    } catch (err) {
      setErro(mensagemDoServidor(err, lang) ?? t("Não foi possível ler a planilha agora. Confira se ela tem nome e matrícula.", "Couldn't read the sheet right now. Check that it has name and student ID columns."));
    } finally {
      setOcupado(false);
    }
  };
  const escolhe = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (/\.(xlsx?|ods|numbers)$/i.test(f.name) || f.size > 400_000) {
      setErro(t("Salve a planilha como CSV e escolha de novo, ou copie as colunas e cole aqui.", "Save the sheet as CSV and choose it again, or copy the columns and paste them here."));
      return;
    }
    setErro(null);
    setTexto(textoDaPlanilha(await f.arrayBuffer()));
  };

  // Na conferência, o que ficou de fora vem primeiro.
  const ordem = gravado ? (linhas ?? []).filter((l) => l.senha) : [...(linhas ?? [])].sort((a, b) => Number(b.situacao === "erro") - Number(a.situacao === "erro"));
  const [visiveis, mais] = useCorte(ordem, gravado ? 200 : 12, (n) => t(`Mostrar as outras ${n}`, `Show the other ${n}`));
  const entram = (linhas ?? []).filter((l) => l.situacao !== "erro" && l.situacao !== "ja_na_turma").length;
  const fora = (linhas ?? []).filter((l) => l.situacao === "erro").length;
  const novos = (linhas ?? []).filter((l) => l.senha);

  if (!linhas) {
    const envia = (e: FormEvent) => {
      e.preventDefault();
      if (!texto.trim()) setErro(t("Cole a lista ou escolha um arquivo.", "Paste the list or choose a file."));
      else void passo(false);
    };
    return (
      <form onSubmit={envia} noValidate className="mt-3 border-y border-line py-4">
        <label htmlFor="planilha" className="mb-1.5 block text-sm font-medium text-ink">{t("Nome e matrícula, um aluno por linha", "Name and student ID, one student per line")}</label>
        <textarea id="planilha" rows={6} autoFocus value={texto} onChange={(e) => { setTexto(e.target.value); setErro(null); }} spellCheck={false}
          placeholder={t("Ana Souza;20261234", "Ana Souza;20261234")} aria-invalid={Boolean(erro)} aria-describedby={`planilha-ajuda${erro ? " planilha-erro" : ""}`} className="field max-w-[72ch] font-mono" />
        <p id="planilha-ajuda" className="mt-1 max-w-[65ch] text-sm text-muted">
          {t("Copie as duas colunas da planilha e cole aqui, ou escolha um arquivo CSV. Até 200 alunos por vez. Você confere tudo antes de gravar.", "Copy both columns from your sheet and paste them here, or choose a CSV file. Up to 200 students at a time. You'll review everything before saving.")}
        </p>
        {erro && <Aviso id="planilha-erro" className="mt-2">{erro}</Aviso>}
        <input ref={arquivoRef} type="file" accept=".csv,.txt,.tsv,text/csv" onChange={(e) => void escolhe(e)} className="sr-only" tabIndex={-1} aria-hidden="true" />
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="submit" disabled={ocupado} className="btn btn-pri">{t("Conferir", "Review")}</button>
          <button type="button" onClick={() => arquivoRef.current?.click()} className="btn btn-gh"><FileUp size={18} aria-hidden="true" /> {t("Escolher arquivo", "Choose file")}</button>
          <button type="button" onClick={fechar} className="btn btn-gh">{t("Cancelar", "Cancel")}</button>
        </div>
      </form>
    );
  }

  return (
    <div className="mt-3 border-y border-line py-4">
      <h3 ref={titulo} tabIndex={-1} className="text-lg font-semibold text-ink outline-none">
        {gravado
          ? t("Alunos cadastrados", "Students added")
          : entram > 0
            ? t(`${plural(entram, "pt", ["aluno entra", "alunos entram"], ["", ""])} na turma`, `${plural(entram, "en", ["", ""], ["student joins", "students join"])} the class`)
            : t("Nenhum aluno novo nesta lista", "No new students in this list")}
      </h3>
      {!gravado && fora > 0 && (
        <p className="mt-1 text-muted">{t(`${plural(fora, "pt", ["linha fica", "linhas ficam"], ["", ""])} de fora. Você pode corrigir e conferir de novo.`, `${plural(fora, "en", ["", ""], ["row is", "rows are"])} skipped. You can fix it and review again.`)}</p>
      )}
      {gravado && (
        <p className="mt-1 max-w-[65ch] text-ink">
          {novos.length > 0
            ? t("Baixe as senhas agora: elas só aparecem aqui. Cada aluno entra com a matrícula e troca a senha no primeiro acesso.", "Download the passwords now: they're only shown here. Each student signs in with their student ID and changes the password the first time.")
            : t("Ninguém precisou de senha nova: todos já tinham conta.", "No new passwords were needed: everyone already had an account.")}
        </p>
      )}
      {visiveis.length > 0 && (
        <table className="tab-lista mt-3">
          <thead><tr><th scope="col">{t("Nome", "Name")}</th><th scope="col">{t("Matrícula", "Student ID")}</th><th scope="col">{gravado ? t("Senha temporária", "Temporary password") : t("O que acontece", "What happens")}</th></tr></thead>
          <tbody>
            {visiveis.map((l) => (
              <tr key={l.linha}>
                <th scope="row">{l.nome || t("(sem nome)", "(no name)")}</th>
                <td>{l.ra || "—"}</td>
                <td>{gravado ? <code className="font-mono font-semibold">{l.senha}</code> : (
                  <span className={`inline-flex items-start gap-1.5 [&>svg]:mt-1 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 ${l.situacao === "erro" ? "text-ink" : "text-muted"}`}>
                    {l.situacao === "erro" && <StatusIcon kind="low" />}{oQueAcontece(l, t)}
                  </span>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {mais}
      {erro && <Aviso className="mt-3">{erro}</Aviso>}
      <div className="mt-4 flex flex-wrap gap-3">
        {gravado ? (
          <>
            {novos.length > 0 && (
              <button type="button" className="btn btn-pri" onClick={() => baixaPlanilha(`senhas-${arquivo}.csv`, [
                [t("Nome", "Name"), t("Matrícula", "Student ID"), t("Senha temporária", "Temporary password")],
                ...novos.map((l) => [l.nome, l.ra, l.senha ?? ""])
              ])}>
                <Download size={18} aria-hidden="true" /> {t("Baixar senhas", "Download passwords")}
              </button>
            )}
            <button type="button" onClick={fechar} className="btn btn-gh">{t("Fechar", "Close")}</button>
          </>
        ) : (
          <>
            {entram > 0 && <button type="button" onClick={() => void passo(true)} disabled={ocupado} className="btn btn-pri">{ocupado ? t("Cadastrando…", "Adding…") : t("Cadastrar na turma", "Add to class")}</button>}
            <button type="button" onClick={() => { setLinhas(null); setErro(null); }} disabled={ocupado} className="btn btn-gh">{t("Corrigir a lista", "Edit the list")}</button>
          </>
        )}
      </div>
    </div>
  );
};

export const ListaDaTurma = ({ scope, alunos, matriz, nome, mudou }: {
  scope: TutorScope;
  alunos: TurmaStudent[];
  matriz: MasteryRow[];
  /** "Matéria, turma", para o nome do arquivo. */
  nome: string;
  mudou: () => void;
}) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const [info, setInfo] = useState<RosterInfo | null>(null);
  const [importando, setImportando] = useState(false);
  const vivo = useRef(true);
  const arquivo = nomeDeArquivo(nome);

  const carrega = () => getRoster(scope.classId).then((r) => { if (vivo.current) setInfo(r); }).catch(() => undefined);
  // Trocar o idioma não fecha a importação: as senhas temporárias só aparecem uma vez.
  useEffect(() => setImportando(false), [scope.classId]);
  useEffect(() => {
    vivo.current = true;
    void carrega();
    return () => { vivo.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.classId, lang]);

  const relatorio = async () => {
    let atividades: Atividade[] = [];
    try {
      atividades = (await getAtividades(scope)).atividades;
    } catch (err) {
      // Servidor sem atividades (versão antiga): o relatório sai sem essas colunas.
      if (!(err instanceof ApiError && err.status === 404)) {
      toast.error(t("Não foi possível montar o relatório agora.", "Couldn't build the report right now."));
        return;
      }
    }
    const media = new Map(matriz.map((r) => {
      const v = r.celulas.flatMap((c) => (c.p_mastery != null ? [c.p_mastery] : []));
      return [r.student_id, v.length ? Math.round((100 * v.reduce((s, x) => s + x, 0)) / v.length) : ""];
    }));
    const situacao = { atencao: t("Precisa de atenção", "Needs attention"), acompanhar: t("Para acompanhar", "Keep an eye on"), em_dia: t("Em dia", "On track") };
    const feita = { feita: t("Feita", "Done"), feita_atrasada: t("Feita depois do prazo", "Done late"), atrasada: t("Atrasada", "Overdue"), fazendo: t("Fazendo", "In progress"), nao_comecou: t("Não começou", "Not started") };
    baixaPlanilha(`${t("relatorio", "report")}-${arquivo}.csv`, [
      [t("Aluno", "Student"), t("Matrícula", "Student ID"), t("Situação", "Status"), t("Dias sem entrar", "Days away"), t("Leitura (%)", "Reading (%)"),
        t("Acerto no quiz (%)", "Quiz accuracy (%)"), t("Domínio médio (0 a 100)", "Average mastery (0 to 100)"),
        ...atividades.map((a) => t(`${a.modulo} (até ${formatDate(a.prazo, lang)})`, `${a.modulo} (due ${formatDate(a.prazo, lang)})`))],
      ...[...alunos].sort((a, b) => a.nome.localeCompare(b.nome)).map((a) => [
        a.nome, a.ra, situacao[situacaoDe(a)], a.dias_sem_acesso ?? t("nunca entrou", "never signed in"), a.consumo_percentual,
        a.taxa_erro == null ? "" : Math.round((1 - a.taxa_erro) * 100), media.get(a.student_id) ?? "",
        ...atividades.map((x) => { const s = x.alunos.find((y) => y.student_id === a.student_id); return s ? feita[s.situacao] : ""; })
      ])
    ]);
  };
  const reativa = (id: number) =>
    setAlunoAtivo(id, true)
      .then(() => { toast.success(t("A conta voltou a valer.", "The account is active again.")); mudou(); return carrega(); })
      .catch(() => toast.error(t("Não foi possível reativar agora.", "Couldn't restore the account right now.")));

  const podeCadastrar = info?.pode_gerir === true && scope.classId > 0;
  if (!podeCadastrar && alunos.length === 0) return null;
  return (
    <section aria-labelledby="lista-turma">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 id="lista-turma" className="h-sec text-ink">{t("Lista da turma", "Class list")}</h2>
        <div className="flex flex-wrap gap-3">
          {podeCadastrar && !importando && (
            <button type="button" onClick={() => setImportando(true)} className="btn btn-gh"><UserPlus size={18} aria-hidden="true" /> {t("Cadastrar por planilha", "Add from a sheet")}</button>
          )}
          {alunos.length > 0 && (
            <button type="button" onClick={() => void relatorio()} className="btn btn-gh"><Download size={18} aria-hidden="true" /> {t("Baixar relatório", "Download report")}</button>
          )}
        </div>
      </div>
      {importando ? (
        <Importar classId={scope.classId} arquivo={arquivo} mudou={() => { mudou(); void carrega(); }} fechar={() => setImportando(false)} />
      ) : (
        <p className="mt-1 max-w-[65ch] text-muted">
          {alunos.length === 0
            ? t("Esta turma ainda não tem alunos. Cadastre por planilha, com nome e matrícula.", "This class has no students yet. Add them from a sheet with names and student IDs.")
            : t("O relatório traz situação, leitura, acerto, domínio e atividades de cada aluno, e abre no Excel.", "The report lists each student's status, reading, accuracy, mastery, and assignments, and opens in Excel.")}
        </p>
      )}
      {podeCadastrar && info.desativados.length > 0 && (
        <details className="mt-3">
          <summary className="min-h-[44px] cursor-pointer py-2 font-medium text-ink">{t(`Contas desativadas (${info.desativados.length})`, `Deactivated accounts (${info.desativados.length})`)}</summary>
          <ul className="divide-y divide-line border-y border-line">
            {info.desativados.map((d) => (
              <li key={d.student_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
                <span className="text-ink">{d.nome} <span className="text-sm text-muted">{d.ra}</span></span>
                <button type="button" onClick={() => void reativa(d.student_id)} className="btn btn-gh btn-sm"><Undo2 size={16} aria-hidden="true" /> {t("Reativar", "Restore")}<span className="sr-only">: {d.nome}</span></button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
};

/*
"Atividades com prazo" na página da turma: o professor passa um módulo à turma, com uma data
e um recado, e vê quem fez e quem ainda não. "Fez" é a mesma regra da bandeira que o aluno vê:
leitura concluída e, se há quiz, ao menos uma questão certa. O número de respondidas e de
certas vai na linha do aluno, para o professor julgar.
*/
import { CalendarPlus, Pencil, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import {
  ApiError,
  AlunoNaAtividade,
  Atividade,
  TutorScope,
  createAtividade,
  deleteAtividade,
  getAtividades,
  updateAtividade
} from "../../services/api";
import { useLanguage, useT } from "../../i18n";
import { formatDia, hojeLocal, plural } from "../../services/format";
import { Aviso } from "../entrada/Aviso";
import { useToast } from "../ui/Toast";
import { Marca } from "../ui/Relevo";
import { ErroDeCarga, mensagemDoServidor } from "./comum";

const rotulo = "mb-1.5 block text-sm font-medium text-ink";
const feita = (a: AlunoNaAtividade) => a.situacao === "feita" || a.situacao === "feita_atrasada";

/** O servidor explica em português; em inglês vale o texto geral da tela. */
const useErro = () => {
  const { t, lang } = useLanguage();
  return (err: unknown) =>
    mensagemDoServidor(err, lang) ??
      t("Não foi possível salvar agora. Confira o módulo e a data e tente de novo.", "Couldn't save right now. Check the module and the date, then try again.");
};

const Formulario = ({ modulos, atividade, salvar, fechar }: {
  modulos: { ova_id: number; nome: string }[];
  /** Presente = mudar o prazo e o recado; ausente = passar uma atividade nova. */
  atividade?: Atividade;
  salvar: (ovaId: number, prazo: string, recado: string) => Promise<void>;
  fechar: () => void;
}) => {
  const t = useT();
  const mensagem = useErro();
  const [ova, setOva] = useState(atividade?.ova_id ?? modulos[0]?.ova_id ?? 0);
  const [prazo, setPrazo] = useState(atividade?.prazo ?? "");
  const [recado, setRecado] = useState(atividade?.recado ?? "");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const dataRef = useRef<HTMLInputElement>(null);
  const id = atividade ? `ativ-${atividade.assignment_id}` : "ativ-nova";

  const envia = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    if (!prazo) {
      setErro(t("Escolha até quando a turma deve fazer.", "Choose when the class should finish it."));
      dataRef.current?.focus();
      return;
    }
    setErro(null);
    setOcupado(true);
    try {
      await salvar(ova, prazo, recado.trim());
    } catch (err) {
      setErro(mensagem(err));
      setOcupado(false);
    }
  };

  return (
    <form onSubmit={envia} noValidate className="grid gap-4 py-4 sm:grid-cols-2">
      {!atividade && (
        <div className="min-w-0">
          <label htmlFor={`${id}-modulo`} className={rotulo}>{t("Módulo", "Module")}</label>
          <select id={`${id}-modulo`} value={ova} onChange={(e) => setOva(Number(e.target.value))} autoFocus className="field">
            {modulos.map((m) => <option key={m.ova_id} value={m.ova_id}>{m.nome}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor={`${id}-prazo`} className={rotulo}>{t("Fazer até", "Due by")}</label>
        <input
          ref={dataRef}
          id={`${id}-prazo`}
          type="date"
          value={prazo}
          min={atividade && atividade.prazo < hojeLocal() ? atividade.prazo : hojeLocal()}
          onChange={(e) => { setPrazo(e.target.value); setErro(null); }}
          autoFocus={Boolean(atividade)}
          aria-invalid={Boolean(erro) && !prazo}
          aria-describedby={erro ? `${id}-erro` : undefined}
          className="field"
        />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-recado`} className={rotulo}>{t("Recado para a turma (opcional)", "Note to the class (optional)")}</label>
        <input id={`${id}-recado`} value={recado} maxLength={300} onChange={(e) => setRecado(e.target.value)} autoComplete="off" className="field" />
      </div>
      {erro && <Aviso id={`${id}-erro`} className="sm:col-span-2">{erro}</Aviso>}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button type="submit" disabled={ocupado} className="btn btn-pri">
          {atividade ? t("Salvar", "Save") : t("Passar para a turma", "Assign to class")}
        </button>
        <button type="button" onClick={fechar} disabled={ocupado} className="btn btn-gh">{t("Cancelar", "Cancel")}</button>
      </div>
    </form>
  );
};

const Linha = ({ atividade: a, mudou }: { atividade: Atividade; mudou: () => Promise<void> }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const mensagem = useErro();
  const [modo, setModo] = useState<"ver" | "mudar" | "tirar">("ver");
  const fizeram = a.alunos.filter(feita);
  const faltam = a.alunos.filter((x) => !feita(x));
  const depois = fizeram.filter((x) => x.situacao === "feita_atrasada").length;

  const detalhe = (x: AlunoNaAtividade) => [
    x.situacao === "feita_atrasada" && t("depois do prazo", "after the due date"),
    !feita(x) && (x.leitura > 0 ? t(`leu ${x.leitura}%`, `read ${x.leitura}%`) : t("não abriu a leitura", "hasn't opened the reading")),
    x.respondidas > 0 && t(`${x.acertos} de ${x.respondidas} certas`, `${x.acertos} of ${x.respondidas} correct`)
  ].filter(Boolean).join(", ");

  const lista = (alunos: AlunoNaAtividade[]) => (
    <ul className="mt-1 divide-y divide-line">
      {alunos.map((x) => (
        <li key={x.student_id}>
          <a href={`#/aluno/${x.student_id}`} className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-6 py-2 text-ink hover:underline">
            <span>{x.nome}</span>
            <span className="text-sm text-muted">{detalhe(x)}</span>
          </a>
        </li>
      ))}
    </ul>
  );

  const [tirando, setTirando] = useState(false);
  const tirar = async () => {
    if (tirando) return;
    setTirando(true);
    try {
      await deleteAtividade(a.assignment_id);
      toast.success(t("Atividade retirada. O que os alunos já fizeram continua guardado.", "Assignment removed. What students already did is kept."));
      await mudou();
    } catch {
      toast.error(t("Não foi possível tirar a atividade agora.", "Couldn't remove the assignment right now."));
      setModo("ver");
    } finally {
      setTirando(false);
    }
  };

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-start gap-3">
          <Marca estado={faltam.length === 0 && a.alunos.length > 0 ? "feita" : "falta"} className="mt-[3px] h-[18px] w-[18px]" />
          <div className="min-w-0">
            <h3 className="font-semibold text-ink">{a.modulo}</h3>
            <p className="text-sm text-muted">
              {a.vencida ? t(`Venceu ${formatDia(a.prazo, lang)}`, `Was due ${formatDia(a.prazo, lang)}`) : t(`Até ${formatDia(a.prazo, lang)}`, `Due ${formatDia(a.prazo, lang)}`)}
              {" · "}
              {t(`${fizeram.length} de ${plural(a.alunos.length, lang, ["aluno fez", "alunos fizeram"], ["", ""])}`, `${fizeram.length} of ${plural(a.alunos.length, lang, ["", ""], ["student", "students"])} done`)}
              {depois > 0 && t(` (${depois} depois do prazo)`, ` (${depois} late)`)}
            </p>
            {a.recado && <p className="mt-1 max-w-[65ch] text-ink">{a.recado}</p>}
          </div>
        </div>
        {modo === "ver" && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setModo("mudar")} className="btn btn-gh btn-sm">
              <Pencil size={16} aria-hidden="true" /> {t("Mudar", "Change")}<span className="sr-only">: {a.modulo}</span>
            </button>
            <button type="button" onClick={() => setModo("tirar")} className="btn btn-gh btn-sm">
              <Trash2 size={16} aria-hidden="true" /> {t("Tirar", "Remove")}<span className="sr-only">: {a.modulo}</span>
            </button>
          </div>
        )}
        {modo === "tirar" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-ink">{t("Tirar o prazo desta turma?", "Remove this assignment?")}</span>
            <button type="button" onClick={() => setModo("ver")} className="btn btn-gh btn-sm">{t("Cancelar", "Cancel")}</button>
            <button type="button" autoFocus onClick={() => void tirar()} disabled={tirando} className="btn btn-pri btn-sm">{t("Tirar", "Remove")}</button>
          </div>
        )}
      </div>
      {modo === "mudar" && (
        <Formulario
          modulos={[]}
          atividade={a}
          fechar={() => setModo("ver")}
          salvar={async (_, prazo, recado) => {
            await updateAtividade(a.assignment_id, prazo, recado);
            toast.success(t("Atividade atualizada.", "Assignment updated."));
            await mudou();
            setModo("ver");
          }}
        />
      )}
      {faltam.length > 0 && (
        <details className="mt-2 pl-[30px]">
          <summary className="min-h-[44px] cursor-pointer py-2 font-medium text-ink">
            {t(`Quem ainda não fez (${faltam.length})`, `Not done yet (${faltam.length})`)}
          </summary>
          {lista(faltam)}
        </details>
      )}
      {fizeram.length > 0 && (
        <details className="pl-[30px]">
          <summary className="min-h-[44px] cursor-pointer py-2 font-medium text-ink">{t(`Quem fez (${fizeram.length})`, `Done (${fizeram.length})`)}</summary>
          {lista(fizeram)}
        </details>
      )}
    </li>
  );
};

export const AtividadesDaTurma = ({ scope }: { scope: TutorScope }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const [dados, setDados] = useState<Awaited<ReturnType<typeof getAtividades>> | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [semRota, setSemRota] = useState(false);
  const [nova, setNova] = useState(false);
  const pedido = useRef(0);

  const carrega = () => {
    const meu = ++pedido.current;
    setFalhou(false);
    return getAtividades(scope)
      .then((d) => {
        if (meu === pedido.current) setDados(d);
      })
      .catch((err) => {
        if (meu !== pedido.current) return;
        // Servidor sem atividades (versão antiga): a seção não aparece.
        if (err instanceof ApiError && err.status === 404) setSemRota(true);
        else setFalhou(true);
      });
  };
  useEffect(() => {
    setDados(null);
    setNova(false);
    void carrega();
    return () => {
      pedido.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.classId, scope.subjectId, lang]);

  if (semRota) return null;

  const passadas = new Set(dados?.atividades.map((a) => a.ova_id));
  const livres = dados?.modulos.filter((m) => !passadas.has(m.ova_id)) ?? [];

  return (
    <section aria-labelledby="atividades-prazo">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 id="atividades-prazo" className="h-sec text-ink">{t("Atividades com prazo", "Assignments")}</h2>
        {livres.length > 0 && !nova && (
          <button type="button" onClick={() => setNova(true)} className="btn btn-gh">
            <CalendarPlus size={18} aria-hidden="true" /> {t("Passar atividade", "New assignment")}
          </button>
        )}
      </div>
      {falhou && <div className="mt-3"><ErroDeCarga tentar={() => void carrega()}>{t("Não foi possível carregar as atividades.", "Couldn't load the assignments.")}</ErroDeCarga></div>}
      {nova && (
        <div className="mt-3 border-y border-line">
          <Formulario
            modulos={livres}
            fechar={() => setNova(false)}
            salvar={async (ovaId, prazo, recado) => {
              await createAtividade(scope.classId, ovaId, prazo, recado);
              toast.success(t("A turma já vê a atividade.", "The class can see the assignment now."));
              await carrega();
              setNova(false);
            }}
          />
        </div>
      )}
      {!dados && !falhou && <div className="mt-3 h-[60px] border-y border-line" aria-hidden="true" />}
      {dados && dados.atividades.length === 0 && !nova && (
        <p className="mt-2 max-w-[65ch] text-muted">
          {livres.length > 0
            ? t("Nenhuma por enquanto. Passe um módulo com data, e aqui aparece quem fez e quem ainda não.", "None yet. Assign a module with a due date, and you'll see here who has done it.")
            : t("Esta matéria ainda não tem módulo para passar.", "This course has no module to assign yet.")}
        </p>
      )}
      {dados && dados.atividades.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {dados.atividades.map((a) => <Linha key={a.assignment_id} atividade={a} mudou={carrega} />)}
        </ul>
      )}
    </section>
  );
};

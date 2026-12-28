/* "Nova turma" em Minhas turmas, só para a coordenação: nome, período e as matérias. */
import { FormEvent, useRef, useState } from "react";
import { RosterInfo, createTurma } from "../../services/api";
import { useLanguage } from "../../i18n";
import { Aviso } from "../entrada/Aviso";
import { mensagemDoServidor } from "./comum";

export const NovaTurma = ({ materias, criada, fechar }: {
  materias: RosterInfo["materias"];
  criada: (classId: number, subjectId: number) => void;
  fechar: () => void;
}) => {
  const { t, lang } = useLanguage();
  const [nome, setNome] = useState("");
  const [periodo, setPeriodo] = useState("");
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<number>>(() => new Set(materias.length === 1 ? [materias[0].subject_id] : []));
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<{ campo: "nome" | "materias" | null; msg: string } | null>(null);
  const nomeRef = useRef<HTMLInputElement>(null);

  const envia = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    if (!nome.trim()) {
      setErro({ campo: "nome", msg: t("Dê um nome à turma.", "Name the class.") });
      nomeRef.current?.focus();
      return;
    }
    if (escolhidas.size === 0) {
      setErro({ campo: "materias", msg: t("Escolha pelo menos uma matéria.", "Choose at least one course.") });
      return;
    }
    setErro(null);
    setOcupado(true);
    try {
      const ids = [...escolhidas];
      const r = await createTurma(nome.trim(), periodo.trim(), ids);
      criada(r.class_id, ids[0]);
    } catch (err) {
      setErro({ campo: null, msg: mensagemDoServidor(err, lang) ?? t("Não foi possível criar a turma agora. Confira se já existe uma com este nome e período.", "Couldn't create the class right now. Check whether one with this name and term already exists.") });
      setOcupado(false);
    }
  };
  const troca = (id: number) => setEscolhidas((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  return (
    <form onSubmit={envia} noValidate aria-labelledby="nova-turma" className="card mb-8 grid gap-4 p-5 sm:grid-cols-[2fr_1fr]">
      <h2 id="nova-turma" className="text-lg font-semibold text-ink sm:col-span-2">{t("Nova turma", "New class")}</h2>
      <div>
        <label htmlFor="turma-nome" className="mb-1.5 block text-sm font-medium text-ink">{t("Nome", "Name")}</label>
        <input ref={nomeRef} id="turma-nome" value={nome} maxLength={100} autoFocus autoComplete="off" onChange={(e) => setNome(e.target.value)}
          aria-invalid={erro?.campo === "nome"} aria-describedby={erro ? "turma-erro" : undefined} className="field" />
      </div>
      <div>
        <label htmlFor="turma-periodo" className="mb-1.5 block text-sm font-medium text-ink">{t("Período (opcional)", "Term (optional)")}</label>
        <input id="turma-periodo" value={periodo} maxLength={20} placeholder="2027.1" autoComplete="off" onChange={(e) => setPeriodo(e.target.value)} className="field" />
      </div>
      <fieldset className="sm:col-span-2" aria-describedby={erro?.campo === "materias" ? "turma-erro" : undefined}>
        <legend className="text-sm font-medium text-ink">{t("Matérias que a turma cursa", "Courses this class takes")}</legend>
        <div className="mt-1 flex flex-wrap gap-x-8">
          {materias.map((m) => (
            <label key={m.subject_id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-ink">
              <input type="checkbox" checked={escolhidas.has(m.subject_id)} onChange={() => troca(m.subject_id)} className="h-5 w-5 shrink-0 accent-ink" /> {m.nome}
            </label>
          ))}
        </div>
      </fieldset>
      {erro && <Aviso id="turma-erro" className="sm:col-span-2">{erro.msg}</Aviso>}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button type="submit" disabled={ocupado} className="btn btn-pri">{t("Criar turma", "Create class")}</button>
        <button type="button" onClick={fechar} disabled={ocupado} className="btn btn-gh">{t("Cancelar", "Cancel")}</button>
      </div>
    </form>
  );
};

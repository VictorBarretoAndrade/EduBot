/*
Migration 026 — "Adicionar aluno" no painel do coordenador do modo DEMO.

Cria o aluno na turma de demonstração (POST /tutor/students). O perfil opcional
gera um histórico de exemplo pelos serviços reais (tentativas → BKT, regras da
proatividade → alerta), para o coordenador ver o aluno entrar no painel já com
risco e domínio calculados. RA e senha aparecem UMA vez: com eles dá para entrar
como esse aluno pela tela de login normal (some se a entrada por RA estiver desligada).
*/
import { Check, Copy, LoaderCircle, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, DemoProfile, createTutorStudent, getAuthConfig } from "../../services/api";
import { useT } from "../../i18n";
import { Aviso } from "../entrada/Aviso";
import { useToast } from "../ui/Toast";

interface AddStudentFormProps {
  onClose: () => void;
  onCreated: () => void;
  classId?: number;
}

export const AddStudentForm = ({ onClose, onCreated, classId }: AddStudentFormProps) => {
  const t = useT();
  const toast = useToast();
  const [nome, setNome] = useState("");
  const [perfil, setPerfil] = useState<DemoProfile | "">("em_risco");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; campo?: boolean } | null>(null);
  const nomeRef = useRef<HTMLInputElement>(null);
  const [created, setCreated] = useState<{ nome: string; ra: string; senha: string } | null>(null);

  const [raEnabled, setRaEnabled] = useState(true);
  useEffect(() => {
    getAuthConfig().then((c) => setRaEnabled(c.login_ra !== false)).catch(() => undefined);
  }, []);

  const profiles: { value: DemoProfile | ""; label: string }[] = [
    { value: "", label: t("Sem histórico (começa do zero)", "No history (starts from scratch)") },
    { value: "destaque", label: t("Destaque: acerta quase tudo", "Top performer: gets almost everything right") },
    { value: "mediano", label: t("Mediano: oscila entre acertos e erros", "Average: mixed results") },
    { value: "em_risco", label: t("Em risco: erra muito", "At risk: many wrong answers") },
    { value: "inativo", label: t("Inativo: não aparece há quase duas semanas", "Inactive: gone for almost two weeks") }
  ];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!nome.trim()) {
      setError({ campo: true, msg: t("Digite o nome do aluno.", "Enter the student's name.") });
      nomeRef.current?.focus();
      return;
    }
    setError(null);
    setBusy(true);
    createTutorStudent(nome.trim(), perfil || null, classId)
      .then((r) => {
        setCreated({ nome: r.aluno.nome, ra: r.ra, senha: r.senha });
        setNome("");
        onCreated();
      })
      .catch((err) => {
        let msg = t("Não foi possível criar o aluno agora.", "Couldn't create the student right now.");
        // O ApiError já traz o campo Error/error do backend em `message`.
        if (err instanceof ApiError && err.status === 400 && err.message) msg = err.message;
        setError({ msg });
      })
      .finally(() => setBusy(false));
  };

  const copy = (text: string) =>
    navigator.clipboard?.writeText(text).then(() => toast.success(t("Copiado.", "Copied.")));

  return (
    <section aria-labelledby="add-student-title" className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 id="add-student-title" className="text-lg font-semibold text-ink">{t("Adicionar aluno", "Add student")}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Fechar", "Close")}
          className="-m-2.5 grid h-11 w-11 shrink-0 place-items-center rounded text-muted transition-colors duration-rapido hover:bg-surface-2 hover:text-ink"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={submit} className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-start" noValidate>
        <div>
          <label htmlFor="new-student-name" className="mb-1.5 block text-sm font-medium text-ink">{t("Nome", "Name")}</label>
          <input
            ref={nomeRef}
            id="new-student-name"
            value={nome}
            onChange={(event) => setNome(event.target.value)}
            maxLength={100}
            autoFocus
            autoComplete="off"
            aria-invalid={Boolean(error?.campo)}
            aria-describedby={error?.campo ? "new-student-error" : undefined}
            className="field"
          />
          {error?.campo && <Aviso id="new-student-error" className="mt-2">{error.msg}</Aviso>}
        </div>
        <div>
          <label htmlFor="new-student-profile" className="mb-1.5 block text-sm font-medium text-ink">{t("Histórico de exemplo", "Sample history")}</label>
          <select
            id="new-student-profile"
            value={perfil}
            onChange={(event) => setPerfil(event.target.value as DemoProfile | "")}
            className="field"
          >
            {profiles.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </div>
        <button type="submit" aria-busy={busy} className="btn btn-pri min-h-[48px] md:mt-[26px]">
          {busy && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
          {t("Criar aluno", "Create student")}
        </button>
      </form>

      {error && !error.campo && <Aviso className="mt-3">{error.msg}</Aviso>}

      {created && (
        <div role="status" className="mt-5 border-t border-line pt-4 text-ink">
          <p className="flex items-center gap-2 font-semibold">
            <Check size={18} strokeWidth={2.4} className="shrink-0 text-mata" aria-hidden="true" />
            {t(`${created.nome} entrou na turma.`, `${created.nome} joined the class.`)}
          </p>
          {raEnabled && (
            <>
              <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-1">
                {[
                  { label: t("RA", "Student ID"), value: created.ra },
                  { label: t("Senha", "Password"), value: created.senha }
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-2">
                    <dt className="text-muted">{item.label}</dt>
                    {/* Fonte de código: aqui 0 e O, 1 e l precisam ser diferentes. */}
                    <dd className="flex items-center font-mono text-lg font-semibold">
                      {item.value}
                      <button
                        type="button"
                        onClick={() => copy(item.value)}
                        aria-label={t(`Copiar ${item.label}`, `Copy ${item.label}`)}
                        className="grid h-11 w-11 place-items-center rounded text-muted transition-colors duration-rapido hover:bg-surface-2 hover:text-ink"
                      >
                        <Copy size={18} aria-hidden="true" />
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-1 text-sm text-muted">
                {t("Anote agora: a senha só aparece aqui. Com ela você entra como esse aluno pela tela de login.",
                   "Write it down now: the password is only shown here. Use it on the sign-in screen to enter as this student.")}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
};

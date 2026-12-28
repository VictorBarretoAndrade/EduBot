/* Primeiro acesso com senha temporária: o aluno escolhe a dele antes de ver qualquer tela
   (o servidor também só responde depois da troca). */
import { FormEvent, useRef, useState } from "react";
import { changePassword } from "../services/api";
import { useT } from "../i18n";
import { LearniaLogo } from "./brand/LearniaLogo";
import { Aviso } from "./entrada/Aviso";

export const TrocarSenha = ({ pronto, sair }: { pronto: () => void; sair: () => void }) => {
  const t = useT();
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<{ campo: "atual" | "nova" | null; msg: string } | null>(null);
  const refAtual = useRef<HTMLInputElement>(null);
  const refNova = useRef<HTMLInputElement>(null);

  const falha = (campo: "atual" | "nova" | null, msg: string) => {
    setErro({ campo, msg });
    (campo === "atual" ? refAtual : refNova).current?.focus();
  };
  const envia = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    if (!atual) return falha("atual", t("Digite a senha que você recebeu.", "Enter the password you were given."));
    if (nova.length < 8) return falha("nova", t("A nova senha precisa ter 8 caracteres ou mais.", "The new password needs at least 8 characters."));
    setErro(null);
    setOcupado(true);
    try {
      await changePassword(atual, nova);
      pronto();
    } catch (err) {
      setOcupado(false);
      const codigo = (err as Error).message;
      if (codigo === "wrong_password") falha("atual", t("Esta não é a senha que você recebeu.", "That isn't the password you were given."));
      else if (codigo === "weak_password") falha("nova", t("Escolha uma senha diferente da atual e da sua matrícula.", "Choose a password that's different from the current one and your student ID."));
      else falha(null, t("Não foi possível trocar a senha agora. Tente de novo.", "Couldn't change the password right now. Try again."));
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-[440px] flex-col justify-center gap-8 px-5 py-10">
      <LearniaLogo height={30} />
      <div>
        <h1 className="h-display text-ink">{t("Crie a sua senha", "Create your password")}</h1>
        <p className="mt-2 text-muted">{t("A que você recebeu é temporária. Troque agora por uma que só você saiba.", "The one you were given is temporary. Replace it now with one only you know.")}</p>
      </div>
      <form onSubmit={envia} noValidate className="space-y-5">
        <div>
          <label htmlFor="senha-atual" className="mb-1.5 block text-sm font-medium text-ink">{t("Senha que você recebeu", "Password you were given")}</label>
          <input ref={refAtual} id="senha-atual" type="password" autoComplete="current-password" autoFocus value={atual} onChange={(e) => setAtual(e.target.value)}
            aria-invalid={erro?.campo === "atual"} aria-describedby={erro?.campo === "atual" ? "senha-erro" : undefined} className="field" />
        </div>
        <div>
          <label htmlFor="senha-nova" className="mb-1.5 block text-sm font-medium text-ink">{t("Nova senha", "New password")}</label>
          <input ref={refNova} id="senha-nova" type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)}
            aria-invalid={erro?.campo === "nova"} aria-describedby={`senha-ajuda${erro ? " senha-erro" : ""}`} className="field" />
          <p id="senha-ajuda" className="mt-1 text-sm text-muted">{t("8 caracteres ou mais.", "At least 8 characters.")}</p>
        </div>
        {erro && <Aviso id="senha-erro">{erro.msg}</Aviso>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={ocupado} className="btn btn-acc">{t("Salvar e entrar", "Save and continue")}</button>
          <button type="button" onClick={sair} disabled={ocupado} className="btn btn-gh">{t("Sair", "Sign out")}</button>
        </div>
      </form>
    </main>
  );
};

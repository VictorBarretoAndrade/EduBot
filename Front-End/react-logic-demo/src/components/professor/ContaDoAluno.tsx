/* Desativar ou reativar a conta, no fim da ficha. Só a coordenação vê. */
import { UserX } from "lucide-react";
import { useEffect, useState } from "react";
import { getRoster, setAlunoAtivo } from "../../services/api";
import { useLanguage } from "../../i18n";
import { useToast } from "../ui/Toast";
import { mensagemDoServidor } from "./comum";

export const ContaDoAluno = ({ alunoId, nome, desativado }: { alunoId: number; nome: string; desativado: () => void }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const [pode, setPode] = useState(false);
  const [confirma, setConfirma] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let vivo = true;
    getRoster().then((r) => { if (vivo) setPode(r.pode_gerir); }).catch(() => undefined);
    return () => { vivo = false; };
  }, []);
  if (!pode) return null;
  const desativa = () => {
    setOcupado(true);
    setAlunoAtivo(alunoId, false)
      .then(() => { toast.success(t(`A conta de ${nome} foi desativada.`, `${nome}'s account was deactivated.`)); desativado(); })
      .catch((err) => {
        toast.error(mensagemDoServidor(err, lang) ?? t("Não foi possível desativar agora.", "Couldn't deactivate the account right now."));
        setOcupado(false);
        setConfirma(false);
      });
  };
  return (
    <section aria-labelledby="conta" className="border-t border-line pt-8">
      <h2 id="conta" className="h-sec text-ink">{t("Conta", "Account")}</h2>
      <p className="mt-1 max-w-[65ch] text-muted">
        {t("Desativar tira o acesso e a presença nas listas. O histórico fica guardado, e a conta pode voltar pela lista da turma.", "Deactivating removes access and hides the student from lists. Their history is kept, and you can restore the account from the class list.")}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {confirma ? (
          <>
            <span className="text-ink">{t(`Desativar a conta de ${nome}?`, `Deactivate ${nome}'s account?`)}</span>
            <button type="button" onClick={() => setConfirma(false)} disabled={ocupado} className="btn btn-gh btn-sm">{t("Cancelar", "Cancel")}</button>
            <button type="button" autoFocus onClick={desativa} disabled={ocupado} className="btn btn-pri btn-sm">{t("Desativar", "Deactivate")}</button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirma(true)} className="btn btn-gh"><UserX size={18} aria-hidden="true" /> {t("Desativar conta", "Deactivate account")}</button>
        )}
      </div>
    </section>
  );
};

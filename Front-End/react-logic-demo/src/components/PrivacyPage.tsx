/*
Plano 6 (C3.7) — "Privacidade e dados", aberta pelo menu da conta. O painel
"Meus dados" (LGPD) morava dentro do antigo Professor Mediador, sem relação com
o resto daquela página.
*/
import { useRef, useState } from "react";
import { StudentProfile } from "../services/api";
import { useT } from "../i18n";
import { MyDataPanel } from "./MyDataPanel";
import { FormSenha } from "./TrocarSenha";
import { useToast } from "./ui/Toast";

const MinhaSenha = () => {
  const t = useT();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const fecha = () => {
    setAberto(false);
    window.setTimeout(() => botao.current?.focus(), 0);
  };
  return (
    <section aria-labelledby="minha-senha" className="mt-10 border-t border-line pt-8">
      <h2 id="minha-senha" className="h-sec text-ink">{t("Senha", "Password")}</h2>
      {aberto ? (
        <div className="mt-4 max-w-[440px]">
          <FormSenha pronto={() => { toast.success(t("Senha trocada.", "Password changed.")); fecha(); }} cancelar={fecha} />
        </div>
      ) : (
        <button ref={botao} type="button" onClick={() => setAberto(true)} className="btn btn-gh mt-3">{t("Trocar senha", "Change password")}</button>
      )}
    </section>
  );
};

export const PrivacyPage = ({ profile }: { profile: StudentProfile }) => {
  const t = useT();
  return (
    <div className="max-w-2xl">
      <h1 className="h-display text-ink">{t("Privacidade e dados", "Privacy & data")}</h1>
      <p className="mt-3 text-muted">
        {t("Escolha como seus dados de estudo são usados (LGPD). Você pode mudar isso quando quiser.",
           "Choose how your study data is used (GDPR/LGPD). You can change this at any time.")}
      </p>
      <MyDataPanel profile={profile} />
      {profile.estudante.tem_senha && <MinhaSenha />}
    </div>
  );
};

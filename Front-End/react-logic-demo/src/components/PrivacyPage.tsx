/*
Plano 6 (C3.7) — "Privacidade e dados", aberta pelo menu da conta. O painel
"Meus dados" (LGPD) morava dentro do antigo Professor Mediador, sem relação com
o resto daquela página.
*/
import { StudentProfile } from "../services/api";
import { useT } from "../i18n";
import { MyDataPanel } from "./MyDataPanel";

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
    </div>
  );
};

/* "Meu avatar", aberta pelo menu da conta. */
import { useT } from "../../i18n";
import type { Avatar } from "../../services/avatar";
import { EditorDeAvatar } from "./EditorDeAvatar";

export function PaginaDoAvatar({ atual, aoSalvar }: { atual?: unknown; aoSalvar: (avatar: Avatar) => void }) {
  const t = useT();
  return (
    <section>
      <h1 className="h-display text-ink">{t("Meu avatar", "My avatar")}</h1>
      <p className="mt-3 max-w-2xl text-muted">
        {t("Monte o personagem que faz as perguntas por você na sala do professor, dentro de cada módulo.",
           "Build the character that asks questions for you in office hours, inside each module.")}
      </p>
      <div className="mt-6 card overflow-clip"><EditorDeAvatar atual={atual} aoSalvar={aoSalvar} /></div>
    </section>
  );
}

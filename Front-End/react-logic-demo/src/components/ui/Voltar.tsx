/* Link de voltar, igual em toda a plataforma: seta e o nome da tela de cima, logo acima do título. */
import { ArrowLeft } from "lucide-react";
import { ReactNode } from "react";

export const Voltar = ({ href, onClick, children }: { href?: string; onClick?: () => void; children: ReactNode }) => {
  const classe = "-mt-2 mb-1 flex min-h-[44px] w-fit items-center gap-1.5 text-muted transition-colors duration-rapido hover:text-ink";
  const dentro = (
    <>
      <ArrowLeft size={18} className="shrink-0" aria-hidden="true" />
      {children}
    </>
  );
  return href ? <a href={href} className={classe}>{dentro}</a> : <button type="button" onClick={onClick} className={classe}>{dentro}</button>;
};

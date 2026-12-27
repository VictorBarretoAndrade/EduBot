/*
Carregamento: quatro passos da trilha pontilhada, subindo. Aparece depois de 300 ms
(espera curta não pisca nada na tela). Com "reduzir movimento" os pontos ficam parados.
*/
import { useT } from "../../i18n";
import "./relevoLoader.css";

interface RelevoLoaderProps {
  /** Largura do desenho, em px. */
  size?: number;
  /** O que está sendo feito, quando não é só carregar ("Preparando sua turma…"). */
  label?: string;
  /** Com `label`, linha de apoio; sozinho, troca o "Carregando…". */
  hint?: string;
  className?: string;
}

const comReticencias = (texto: string) => (/[….]$/.test(texto) ? texto : `${texto}…`);

export const RelevoLoader = ({ size = 40, label, hint, className = "" }: RelevoLoaderProps) => {
  const t = useT();
  return (
    <div className={`carregando flex items-center gap-3 ${className}`} role="status">
      <svg viewBox="0 0 48 28" width={size} height={(size * 28) / 48} className="shrink-0" aria-hidden="true">
        <circle cx="5" cy="23" r="3.6" />
        <circle cx="18" cy="19" r="3.6" />
        <circle cx="31" cy="12" r="3.6" />
        <circle cx="43" cy="5" r="3.6" />
      </svg>
      <span>
        <span className="block text-ink">{comReticencias(label ?? hint ?? t("Carregando", "Loading"))}</span>
        {label && hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </div>
  );
};

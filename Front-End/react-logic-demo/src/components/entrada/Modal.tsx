/*
Moldura dos modais de conta (privacidade e boas-vindas): o conteúdo rola por dentro, o
rodapé com os botões fica sempre à vista e o foco fica preso até fechar. Sem `onEscape`
o modal é bloqueante (Esc não fecha).
*/
import { ReactNode, useEffect, useRef } from "react";
import { useFocusTrap } from "../../hooks/useFocusTrap";

interface ModalProps {
  /** id do título, para aria-labelledby. */
  tituloId: string;
  onEscape?: () => void;
  rodape: ReactNode;
  children: ReactNode;
}

export const Modal = ({ tituloId, onEscape, rodape, children }: ModalProps) => {
  const ref = useRef<HTMLDivElement>(null);
  // Foco inicial no próprio diálogo: o leitor de tela lê do título em diante.
  useFocusTrap(ref, { active: true, onEscape, initialFocusRef: ref });

  // A página de trás não rola enquanto o modal está aberto (e não pula quando a barra some).
  useEffect(() => {
    const { body, documentElement: raiz } = document;
    const barra = window.innerWidth - raiz.clientWidth;
    const antes = [raiz.style.overflow, body.style.paddingRight];
    raiz.style.overflow = "hidden";
    if (barra > 0) body.style.paddingRight = `${barra}px`;
    return () => {
      [raiz.style.overflow, body.style.paddingRight] = antes;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className="flex max-h-full w-full max-w-[520px] flex-col rounded border border-line bg-surface shadow-soft outline-none"
      >
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-8 sm:pb-6">{children}</div>
        <div className="border-t border-line px-5 py-4 sm:px-8">{rodape}</div>
      </div>
    </div>
  );
};

/* Media query como estado: a tela acompanha quem gira o celular ou muda a janela. */
import { useCallback, useSyncExternalStore } from "react";

export const useMedia = (consulta: string): boolean =>
  useSyncExternalStore(
    useCallback(
      (avisa: () => void) => {
        const mq = window.matchMedia(consulta);
        mq.addEventListener("change", avisa);
        return () => mq.removeEventListener("change", avisa);
      },
      [consulta]
    ),
    () => window.matchMedia(consulta).matches,
    () => false
  );

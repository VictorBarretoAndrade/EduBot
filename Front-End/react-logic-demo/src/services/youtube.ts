/* YouTube: achar o id do vídeo numa URL e carregar a IFrame API. */

/** Id do vídeo em qualquer formato de link do YouTube, ou null. */
export function idDoYoutube(url: string | null): string | null {
  let u: URL;
  try {
    u = new URL((url ?? "").trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const partes = u.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (host === "youtu.be") id = partes[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.searchParams.get("v") ?? (["embed", "shorts", "live", "v"].includes(partes[0]) ? partes[1] : null);
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Legenda ligada por padrão, quando o professor pôs isso no link (vídeo em outra língua). */
export const legendaLigada = (url: string | null) => /[?&]cc_load_policy=1/.test(url ?? "");

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<any> | null = null;

/** Rejeita se o script não carregar (bloqueador, rede): antes ficava um retângulo preto. */
export const carregaYoutube = (): Promise<any> => {
  api ??= new Promise((ok, falha) => {
    if (window.YT?.Player) return ok(window.YT);
    const desiste = window.setTimeout(() => falha(new Error("tempo")), 15_000);
    const anterior = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      anterior?.();
      window.clearTimeout(desiste);
      ok(window.YT);
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.onerror = () => {
      window.clearTimeout(desiste);
      tag.remove();
      falha(new Error("script"));
    };
    document.head.appendChild(tag);
  }).catch((erro) => {
    api = null; // a próxima tentativa carrega de novo
    throw erro;
  });
  return api;
};

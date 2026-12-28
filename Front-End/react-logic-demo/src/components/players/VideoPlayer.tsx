/*
Player de vídeo: YouTube (IFrame API) ou arquivo direto (<video>). Aqui só se monta o player
e se diz onde ele está; o que conta como assistido está em services/acompanhaMidia.ts e
services/medidorMidia.ts.
*/
import { useRef } from "react";
import { useLanguage } from "../../i18n";
import { carregaYoutube, idDoYoutube, legendaLigada } from "../../services/youtube";
import { MidiaIndisponivel, PlayerProps, Progresso, chaveDaMidia, retomaEm, useAoMontar, useMidia } from "./comum";

const Video = (props: PlayerProps) => {
  const { recurso, titulo } = props;
  const { lang } = useLanguage();
  const lugarRef = useRef<HTMLDivElement>(null);
  const { salvo, estado, falhou, falha, acompanha } = useMidia(props, "video");
  const url = recurso.resource_url;

  useAoMontar(() => {
    const lugar = lugarRef.current;
    if (!lugar) return;
    let vivo = true;
    let medicao: ReturnType<typeof acompanha> | undefined;
    const quebrou = (motivo: string) => {
      if (!vivo) return;
      vivo = false;
      medicao?.para(); // o player sai da tela: envia o que já foi visto e para de medir
      falha(motivo);
    };
    const inicio = retomaEm(salvo.posicao, salvo.duracao);
    const yt = idDoYoutube(url);

    if (yt) {
      let player: any;
      const alvo = document.createElement("div");
      lugar.appendChild(alvo);
      carregaYoutube().then(
        (YT) => {
          if (!vivo) return;
          let tocando = false;
          player = new YT.Player(alvo, {
            videoId: yt,
            width: "100%",
            playerVars: {
              rel: 0,
              playsinline: 1,
              hl: lang,
              cc_lang_pref: lang,
              ...(legendaLigada(url) ? { cc_load_policy: 1 } : {}),
              ...(inicio ? { start: inicio } : {})
            },
            events: {
              onReady: () => {
                if (!vivo) return;
                player.getIframe?.()?.setAttribute("title", titulo);
                medicao = acompanha({
                  posicao: () => player.getCurrentTime?.() ?? 0,
                  duracao: () => player.getDuration?.() ?? 0,
                  velocidade: () => player.getPlaybackRate?.() ?? 1,
                  tocando: () => tocando
                });
              },
              onStateChange: ({ data }: { data: number }) => {
                const { PLAYING, BUFFERING } = YT.PlayerState;
                // Carregando no meio do vídeo não é pausa: a posição para, e o medidor vê.
                tocando = data === PLAYING || (data === BUFFERING && tocando);
                if (data !== BUFFERING) medicao?.agora();
              },
              onError: ({ data }: { data: number }) => quebrou(`youtube_${data}`)
            }
          });
        },
        (erro: Error) => quebrou(`youtube_${erro.message}`)
      );
      return () => {
        vivo = false;
        medicao?.para();
        player?.destroy?.();
        lugar.innerHTML = "";
      };
    }

    const video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.src = url ?? "";
    video.className = "h-full w-full rounded";
    video.setAttribute("aria-label", titulo);
    video.addEventListener("loadedmetadata", () => {
      const de = retomaEm(salvo.posicao, video.duration);
      if (de) video.currentTime = de;
    });
    video.addEventListener("error", () => quebrou(`arquivo_${video.error?.code ?? 0}`));
    medicao = acompanha({
      posicao: () => video.currentTime,
      duracao: () => (Number.isFinite(video.duration) ? video.duration : 0),
      velocidade: () => video.playbackRate,
      tocando: () => !video.paused && !video.ended,
      flutuando: () => document.pictureInPictureElement === video
    });
    const { agora } = medicao;
    ["play", "pause", "ended", "seeked", "ratechange"].forEach((e) => video.addEventListener(e, agora));
    lugar.appendChild(video);
    return () => {
      vivo = false;
      medicao?.para();
      video.removeAttribute("src");
      video.load(); // solta a conexão do arquivo
      lugar.innerHTML = "";
    };
  });

  return (
    <div>
      <h3 className="mb-3 font-semibold text-ink">{titulo}</h3>
      {falhou ? (
        <MidiaIndisponivel url={url} tipo="video" />
      ) : (
        <>
          <div ref={lugarRef} className="aspect-video overflow-hidden rounded bg-ink [&>iframe]:h-full [&>iframe]:w-full" />
          <Progresso estado={estado} concluido={recurso.completed} tipo="video" />
        </>
      )}
    </div>
  );
};

/** O idioma entra na chave: o mesmo vídeo nas duas línguas troca a legenda e o título lido em voz alta. */
export const VideoPlayer = (props: PlayerProps) => {
  const { lang } = useLanguage();
  return <Video key={`${chaveDaMidia(props.recurso)}|${lang}`} {...props} />;
};

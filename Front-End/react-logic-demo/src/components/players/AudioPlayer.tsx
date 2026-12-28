/*
Player de áudio (podcast). Mede como o vídeo, com uma diferença: ouvir com a aba escondida
é escuta legítima e conta.
*/
import { useRef } from "react";
import { MidiaIndisponivel, PlayerProps, Progresso, chaveDaMidia, retomaEm, useAoMontar, useMidia } from "./comum";

const Audio = (props: PlayerProps) => {
  const { recurso, titulo } = props;
  const audioRef = useRef<HTMLAudioElement>(null);
  const { salvo, estado, falhou, falha, acompanha } = useMidia(props, "audio");

  useAoMontar(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const aoCarregar = () => {
      const de = retomaEm(salvo.posicao, audio.duration);
      if (de) audio.currentTime = de;
    };
    if (!recurso.resource_url) return falha("sem_url"); // sem endereço o navegador nem avisa erro
    const medicao = acompanha({
      posicao: () => audio.currentTime,
      duracao: () => (Number.isFinite(audio.duration) ? audio.duration : recurso.duration_seconds ?? 0),
      velocidade: () => audio.playbackRate,
      tocando: () => !audio.paused && !audio.ended
    });
    const aoFalhar = () => {
      medicao.para();
      falha(`arquivo_${audio.error?.code ?? 0}`);
    };
    const eventos = ["play", "pause", "ended", "seeked", "ratechange"];
    audio.addEventListener("loadedmetadata", aoCarregar);
    audio.addEventListener("error", aoFalhar);
    eventos.forEach((e) => audio.addEventListener(e, medicao.agora));
    // Carregou ou falhou antes de o efeito rodar: o aviso não vem de novo.
    if (audio.error) aoFalhar();
    else if (audio.readyState >= 1) aoCarregar();
    return () => {
      medicao.para();
      audio.removeEventListener("loadedmetadata", aoCarregar);
      audio.removeEventListener("error", aoFalhar);
      eventos.forEach((e) => audio.removeEventListener(e, medicao.agora));
    };
  });

  return (
    <div>
      <h3 className="mb-3 font-semibold text-ink">{titulo}</h3>
      {falhou ? (
        <MidiaIndisponivel url={recurso.resource_url} tipo="audio" />
      ) : (
        <>
          <audio ref={audioRef} controls preload="metadata" src={recurso.resource_url ?? undefined} aria-label={titulo} className="w-full" />
          <Progresso estado={estado} concluido={recurso.completed} tipo="audio" />
        </>
      )}
    </div>
  );
};

export const AudioPlayer = (props: PlayerProps) => <Audio key={chaveDaMidia(props.recurso)} {...props} />;

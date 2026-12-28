/* O que vídeo e áudio têm em comum: identidade da mídia, retomada, progresso e falha. */
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { OvaResource } from "../../services/api";
import { EstadoMidia, Fonte, acompanhaMidia, vistoNestaPagina } from "../../services/acompanhaMidia";
import { track } from "../../services/events";
import { juntaTrechos } from "../../services/medidorMidia";
import { idDoYoutube } from "../../services/youtube";

export interface PlayerProps {
  recurso: OvaResource;
  titulo: string;
  /** O que mudou no recurso depois de salvo: quem guarda a lista atualiza, para o player
      recomeçar do ponto certo ao voltar à tela. */
  aoSalvar: (novo: Partial<OvaResource>, concluiu: boolean) => void;
}

/** Os trechos medidos num vídeo não valem para outro (versão em inglês, vídeo trocado). */
export function refDaMidia(url: string | null): string {
  const yt = idDoYoutube(url);
  if (yt) return `yt:${yt}`;
  let h = 5381;
  for (const c of url ?? "") h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `url:${h.toString(36)}`;
}

/** Situação salva que vale para a mídia deste recurso. */
export function salvoDe(r: OvaResource) {
  const midia = refDaMidia(r.resource_url);
  const doServidor = situacaoNoServidor(r, midia);
  const daqui = vistoNestaPagina(r.resource_id, midia);
  if (!daqui) return doServidor;
  // Sem rede, o servidor ainda não sabe do que foi visto agora há pouco nesta página.
  const baldes = daqui.baldes.replace(/0/g, (z, i: number) => (doServidor.baldes?.[i] === "1" ? "1" : z));
  return {
    ...doServidor,
    trechos: juntaTrechos([...(doServidor.trechos ?? []), ...daqui.trechos]),
    baldes,
    perc: baldes.split("1").length - 1,
    posicao: Math.floor(daqui.posicao),
    duracao: daqui.duracao || doServidor.duracao
  };
}

function situacaoNoServidor(r: OvaResource, midia: string) {
  if (!r.media_ref || r.media_ref === midia) {
    return {
      midia, trechos: r.segments, baldes: r.coverage_bitmap, perc: r.coverage_perc ?? 0,
      posicao: r.last_position_seconds ?? 0, duracao: r.duration_seconds
    };
  }
  const outra = r.other_media?.[midia];
  return { midia, trechos: outra?.segments, baldes: outra?.bitmap, perc: outra?.perc ?? 0, posicao: outra?.position ?? 0, duracao: outra?.duration };
}

/** De onde retomar: ignora o começo e os últimos segundos (terminou; dar play encerraria). */
export const retomaEm = (posicao: number, duracao?: number | null) =>
  posicao < 5 || (duracao && posicao > duracao - 10) ? 0 : Math.floor(posicao);

export function useMidia({ recurso, aoSalvar }: PlayerProps, tipo: "video" | "audio") {
  const [salvo] = useState(() => salvoDe(recurso));
  const [estado, setEstado] = useState<EstadoMidia>({ perc: salvo.perc, fundo: 0, comecou: !!salvo.trechos?.length });
  const [falhou, setFalhou] = useState(false);
  const aoSalvarRef = useRef(aoSalvar);
  aoSalvarRef.current = aoSalvar;

  const falha = (motivo: string) => {
    track("failed", "resource", recurso.resource_id, { motivo, midia: salvo.midia });
    setFalhou(true);
  };
  const acompanha = (fonte: Fonte) =>
    acompanhaMidia(fonte, {
      recursoId: recurso.resource_id,
      tipo,
      midia: salvo.midia,
      trechosSalvos: salvo.trechos,
      baldesSalvos: salvo.baldes,
      aoMudar: (novo) =>
        setEstado((e) => (e.perc === novo.perc && e.comecou === novo.comecou && Math.floor(e.fundo) === Math.floor(novo.fundo) ? e : novo)),
      aoSalvar: (novo, concluiu) => aoSalvarRef.current(novo, concluiu)
    });
  return { salvo, estado, falhou, falha, acompanha };
}

/** A mídia não abre aqui dentro. O aluno ainda chega a ela, e o professor fica sabendo. */
export const MidiaIndisponivel = ({ url, tipo }: { url: string | null; tipo: "video" | "audio" }) => {
  const t = useT();
  const abre = /^https?:\/\//i.test(url ?? "");
  return (
    <div role="status" className="rounded border border-line bg-surface-2 px-5 py-4 text-ink">
      <p>{tipo === "video" ? t("Este vídeo não abriu aqui.", "This video didn't open here.") : t("Este áudio não abriu aqui.", "This audio didn't open here.")}</p>
      {abre && (
        <>
          <a href={url as string} target="_blank" rel="noopener noreferrer" className="btn btn-gh btn-sm mt-3">
            {t("Abrir no site de origem", "Open on the original site")}
            <ExternalLink size={16} aria-hidden="true" />
            <span className="sr-only">{t("(abre em outra aba)", "(opens in a new tab)")}</span>
          </a>
          <p className="mt-2 text-sm text-muted">{t("Lá, o tempo não entra no seu progresso.", "Time spent there doesn't count toward your progress.")}</p>
        </>
      )}
    </div>
  );
};

export const Progresso = ({ estado, concluido, tipo }: { estado: EstadoMidia; concluido: boolean; tipo: "video" | "audio" }) => {
  const t = useT();
  const { perc } = estado;
  const fundo = Math.floor(estado.fundo);
  const video = tipo === "video";
  const quanto = fundo < 60 ? `${fundo} s` : `${Math.floor(fundo / 60)} min`;
  return (
    <>
      {/* A barra mede o trecho percorrido, não a posição alcançada. */}
      <div className="mt-3 h-1.5 overflow-hidden rounded-sm bg-surface-2" aria-hidden="true">
        <div className="h-full origin-left bg-ink transition-transform duration-medio" style={{ transform: `scaleX(${perc / 100})` }} />
      </div>
      <p className="mt-1.5 text-sm text-muted">
        {perc === 0 && estado.comecou
          ? video ? t("Menos de 1% do vídeo assistido", "Less than 1% of the video watched") : t("Menos de 1% ouvido", "Less than 1% listened")
          : perc === 0 && concluido
          ? video ? t("Já assistido", "Already watched") : t("Já ouvido", "Already listened to")
          : perc === 0
            ? video ? t("Você ainda não assistiu", "You haven't watched it yet") : t("Você ainda não ouviu", "You haven't listened yet")
            : video ? t(`${perc}% do vídeo assistido`, `${perc}% of the video watched`) : t(`${perc}% ouvido`, `${perc}% listened`)}
      </p>
      {video && fundo >= 5 && (
        <p className="mt-1 text-sm text-ink">
          {t(`${quanto} tocaram com a aba escondida e não contam como assistidos. Volte a esse trecho para contar.`,
             `${quanto} played while this tab was hidden and don't count as watched. Go back to that part to count it.`)}
        </p>
      )}
    </>
  );
};

/** Recurso trocado ou outro idioma: player novo, com o estado da mídia nova. */
export const chaveDaMidia = (r: OvaResource) => `${r.resource_id}|${r.resource_url ?? ""}`;

export const useAoMontar = (faz: () => void | (() => void)) => {
  // A chave do componente já muda com a mídia: montar uma vez é o ciclo de vida do player.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(faz, []);
};

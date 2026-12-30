/*
Pergunta falada: o reconhecimento de fala do próprio navegador transforma a voz em texto.
O Learnia não recebe nem guarda o áudio. No Chrome e no Edge quem transcreve é o serviço do
navegador, fora do computador do aluno; a sala avisa isso antes do primeiro uso.
*/
import { useCallback, useEffect, useRef, useState } from "react";

interface Resultado { isFinal: boolean; 0: { transcript: string } }
interface Reconhecedor {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<Resultado> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Construtor = new () => Reconhecedor;

const pegarConstrutor = (): Construtor | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: Construtor; webkitSpeechRecognition?: Construtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export type ErroDoMicrofone = "negado" | "sem-fala" | "sem-rede" | "falhou";

export function useMicrofone(lang: "pt" | "en", aoTerminar: (texto: string) => void) {
  const disponivel = !!pegarConstrutor();
  const [ouvindo, setOuvindo] = useState(false);
  const [parcial, setParcial] = useState("");
  const [erro, setErro] = useState<ErroDoMicrofone | null>(null);
  const atual = useRef<Reconhecedor | null>(null);
  const terminar = useRef(aoTerminar);
  terminar.current = aoTerminar;

  const cancelar = useCallback(() => {
    const r = atual.current;
    atual.current = null;
    if (r) { r.onresult = r.onerror = r.onend = null; r.abort(); }
    setOuvindo(false);
    setParcial("");
    setErro(null);
  }, []);

  const comecar = useCallback(() => {
    const C = pegarConstrutor();
    if (!C || atual.current) return;
    const r = new C();
    let texto = "";
    let falha: ErroDoMicrofone | null = null;
    r.lang = lang === "en" ? "en-US" : "pt-BR";
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      texto = Array.from(e.results).map((x) => x[0].transcript).join(" ").replace(/\s+/g, " ").trim();
      setParcial(texto);
    };
    r.onerror = (e) => {
      falha = e.error === "not-allowed" || e.error === "service-not-allowed" ? "negado"
        : e.error === "no-speech" ? "sem-fala" : e.error === "network" ? "sem-rede" : "falhou";
    };
    r.onend = () => {
      if (atual.current !== r) return;
      atual.current = null;
      setOuvindo(false);
      setParcial("");
      if (texto) terminar.current(texto);
      else setErro(falha ?? "sem-fala");
    };
    setErro(null);
    setParcial("");
    atual.current = r;
    try {
      r.start();
      setOuvindo(true);
    } catch {
      atual.current = null;
      setErro("falhou");
    }
  }, [lang]);

  /** Fecha o microfone e usa o que foi dito até aqui. */
  const enviar = useCallback(() => atual.current?.stop(), []);

  useEffect(() => cancelar, [cancelar, lang]);

  return { disponivel, ouvindo, parcial, erro, comecar, enviar, cancelar };
}

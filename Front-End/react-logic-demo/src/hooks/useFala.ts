/*
A fala do professor na sala: fila de frases, com a boca e a legenda acompanhando.

As frases entram conforme a resposta chega do servidor, então a voz começa na primeira, sem
esperar o texto todo. As que já chegaram enquanto uma é dita vão juntas no bloco seguinte: cada
fala nova custa quase um segundo de silêncio nas vozes do Windows. Para cada bloco, nesta ordem:
  1. voz do servidor (Amazon Polly), que já manda o tempo de cada visema;
  2. voz do navegador, com a boca estimada pelo texto e acertada a cada palavra;
  3. sem som: a legenda passa no ritmo da fala e a boca se move igual.
O caso 3 vale para "sem som", para navegador sem voz e para voz que não começa.
*/
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiUrl, synthesizeSpeech } from "../services/api";
import { safeGet, safeSet } from "../services/storage";
import { estimarFala, instanteDaLetra, letraEm, limparParaVoz, separarFrases, visemaEm, type MomentoDaBoca } from "../services/visemas";
import { escolherVoz } from "../services/voz";

const CHAVE_SOM = "edubot.sala.som";
/** Voz que não começa neste tempo não vai começar. */
const ESPERA_DA_VOZ = 2500;
/** Bloco maior que isto é cortado por algumas vozes de rede do Chrome (param perto de 15 s). */
const BLOCO_MAXIMO = 200;

interface Frase {
  /** Posição na resposta: é por ela que o quadro sabe qual destacar. */
  n: number;
  texto: string;
}

interface Relogio {
  boca: MomentoDaBoca[];
  /** Letras do bloco no tempo estimado; `escala` converte o tempo da voz para ele. */
  letras: MomentoDaBoca[];
  escala: number;
  /** Ponto do bloco (ms) no último acerto, e quando ele foi feito. */
  ponto: number;
  em: number;
  ritmo: number;
  /** Até onde andar sem novo acerto. */
  teto: number;
}

export function useFala(lang: "pt" | "en", personagem: string) {
  const [falando, setFalando] = useState(false);
  const [atual, setAtual] = useState<Frase | null>(null);
  const [somLigado, setSomLigado] = useState(() => safeGet("local", CHAVE_SOM) !== "0");

  const fila = useRef<Frase[]>([]);
  /** O bloco que está sendo dito, da frase atual em diante. */
  const emVoz = useRef<Frase[]>([]);
  const contadas = useRef(0);
  const resto = useRef("");
  const recebendo = useRef(false);
  const ocupado = useRef(false);
  // Cada parada muda o turno: o que ficou de um turno antigo não pode mexer na tela.
  const turno = useRef(0);
  const relogio = useRef<Relogio | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const semPolly = useRef(false);
  const semNavegador = useRef(typeof window === "undefined" || !("speechSynthesis" in window));
  // Quanto a voz real demora em relação à estimada; aprende a cada bloco.
  const ritmoDaVoz = useRef(1);
  const som = useRef(somLigado);
  const cancelarBloco = useRef<(() => void) | null>(null);

  const pontoAgora = (r: Relogio) =>
    Math.min(audio.current ? audio.current.currentTime * 1000 : r.ponto + (performance.now() - r.em) * r.ritmo, r.teto);

  /** Boca neste quadro: a cena 3D chama direto, sem passar pelo React. */
  const bocaAgora = useCallback(() => (relogio.current ? visemaEm(relogio.current.boca, pontoAgora(relogio.current)) : "sil"), []);

  const mostra = useCallback((f: Frase | null) => setAtual((a) => (a?.n === f?.n && a?.texto === f?.texto ? a : f)), []);

  const dizerSemSom = useCallback((texto: string) => new Promise<void>((pronto) => {
    const { boca, duracao } = estimarFala(texto, lang);
    relogio.current = { boca, letras: boca, escala: 1, ponto: 0, em: performance.now(), ritmo: 1, teto: Infinity };
    const id = window.setTimeout(pronto, duracao);
    cancelarBloco.current = () => { window.clearTimeout(id); pronto(); };
  }), [lang]);

  const dizerNoNavegador = useCallback((texto: string) => new Promise<boolean>((pronto) => {
    const synth = window.speechSynthesis;
    const { boca, duracao } = estimarFala(texto, lang);
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = lang === "en" ? "en-US" : "pt-BR";
    const voz = escolherVoz(synth.getVoices(), lang, "masculina");
    if (voz) u.voice = voz;
    let comecou = 0;
    let acabou = false;
    const fim = (falou: boolean) => {
      if (acabou) return;
      acabou = true;
      window.clearTimeout(vigia);
      window.clearTimeout(limite);
      pronto(falou);
    };
    const comeca = () => {
      if (comecou || acabou) return;
      comecou = performance.now();
      window.clearTimeout(vigia);
      relogio.current = { boca, letras: boca, escala: 1, ponto: 0, em: comecou, ritmo: 1 / ritmoDaVoz.current, teto: Infinity };
    };
    const vigia = window.setTimeout(() => { fim(false); synth.cancel(); }, ESPERA_DA_VOZ);
    // Há vozes que nunca avisam o fim: sem isto a conversa ficaria presa em "falando".
    const limite = window.setTimeout(() => { fim(true); synth.cancel(); }, ESPERA_DA_VOZ + duracao * 3 + 4000);
    u.onstart = comeca;
    u.onboundary = (e) => {
      if (acabou || (e.name && e.name !== "word")) return;
      comeca();
      const r = relogio.current;
      if (!r) return;
      r.ponto = instanteDaLetra(boca, e.charIndex);
      r.em = performance.now();
      // Espera a voz no fim da palavra seguinte, em vez de correr na frente dela.
      const espaco = texto.indexOf(" ", e.charIndex);
      const proxima = espaco < 0 ? -1 : texto.indexOf(" ", espaco + 1);
      r.teto = proxima > 0 ? instanteDaLetra(boca, proxima) : Infinity;
    };
    u.onend = () => {
      if (comecou && duracao > 600) {
        const medido = (performance.now() - comecou) / duracao;
        if (medido > 0.4 && medido < 2.5) ritmoDaVoz.current = ritmoDaVoz.current * 0.5 + medido * 0.5;
      }
      fim(comecou > 0);
    };
    u.onerror = () => fim(comecou > 0);
    cancelarBloco.current = () => { fim(true); synth.cancel(); };
    synth.speak(u);
  }), [lang]);

  const dizerComPolly = useCallback((texto: string, meu: number) => new Promise<boolean>((pronto) => {
    let encerrado = false;
    let tocando: HTMLAudioElement | null = null;
    const fim = (falou: boolean) => {
      if (encerrado) return;
      encerrado = true;
      if (audio.current === tocando) audio.current = null;
      pronto(falou);
    };
    cancelarBloco.current = () => { tocando?.pause(); fim(true); };
    synthesizeSpeech(texto, lang, personagem).then((r) => {
      if (encerrado || turno.current !== meu) return fim(true);
      if (!r.available || !r.audio_url) {
        semPolly.current = true; // desligada ou sem consentimento: não muda até sair da sala
        return fim(false);
      }
      const a = new Audio(apiUrl(r.audio_url));
      tocando = a;
      const boca = (r.visemes ?? []).map((v) => ({ t: v.time_ms, visema: v.viseme, i: 0 }));
      const estimada = estimarFala(texto, lang);
      a.onplaying = () => {
        audio.current = a;
        const escala = a.duration > 0 && Number.isFinite(a.duration) ? estimada.duracao / (a.duration * 1000) : 1;
        relogio.current = { boca, letras: estimada.boca, escala, ponto: 0, em: performance.now(), ritmo: 1, teto: Infinity };
      };
      a.onended = () => fim(true);
      a.onerror = () => fim(false);
      a.play().catch(() => fim(false));
    }).catch(() => fim(false)); // rede ou limite por minuto: só este bloco troca de voz
  }), [lang, personagem]);

  const andar = useCallback(async () => {
    if (ocupado.current) return;
    ocupado.current = true;
    const meu = turno.current;
    while (turno.current === meu && fila.current.length) {
      const comVoz = som.current && !(semPolly.current && semNavegador.current);
      const bloco = [fila.current.shift() as Frase];
      let tamanho = bloco[0].texto.length;
      while (comVoz && fila.current.length && tamanho + fila.current[0].texto.length < BLOCO_MAXIMO) {
        tamanho += fila.current[0].texto.length + 1;
        bloco.push(fila.current.shift() as Frase);
      }
      emVoz.current = bloco;
      mostra(bloco[0]);
      setFalando(true);

      // A legenda anda pela letra que está sendo dita.
      const comecos = bloco.reduce<number[]>((c, _f, i) => [...c, i ? c[i - 1] + bloco[i - 1].texto.length + 1 : 0], []);
      const legenda = window.setInterval(() => {
        const r = relogio.current;
        if (!r || turno.current !== meu) return;
        const letra = letraEm(r.letras, pontoAgora(r) * r.escala);
        let i = comecos.length - 1;
        while (i > 0 && comecos[i] > letra) i--;
        emVoz.current = bloco.slice(i);
        mostra(bloco[i]);
      }, 80);

      const texto = bloco.map((f) => f.texto).join(" ");
      let dita = false;
      if (som.current && !semPolly.current) dita = await dizerComPolly(texto, meu);
      if (!dita && turno.current === meu && som.current && !semNavegador.current) {
        dita = await dizerNoNavegador(texto);
        if (!dita) semNavegador.current = true;
      }
      if (!dita && turno.current === meu) await dizerSemSom(texto);
      window.clearInterval(legenda);
      // Parada no meio: a fila já pode ser de outro turno, e o relógio é dele.
      if (turno.current !== meu) return;
      relogio.current = null;
      cancelarBloco.current = null;
      emVoz.current = [];
    }
    ocupado.current = false;
    setFalando(false);
    if (!recebendo.current) mostra(null);
  }, [dizerComPolly, dizerNoNavegador, dizerSemSom, mostra]);

  const enfileira = useCallback((frases: string[]) => {
    for (const f of frases) {
      const n = contadas.current++;
      const texto = limparParaVoz(f);
      if (texto) fila.current.push({ n, texto });
    }
    if (fila.current.length) void andar();
  }, [andar]);

  /** Texto que acabou de chegar. */
  const receber = useCallback((pedaco: string) => {
    recebendo.current = true;
    const { frases, resto: sobra } = separarFrases(resto.current + pedaco);
    resto.current = sobra;
    enfileira(frases);
  }, [enfileira]);

  /** Acabou de chegar: a última frase não tem outra depois dela para fechá-la. */
  const concluir = useCallback(() => {
    recebendo.current = false;
    const { frases } = separarFrases(resto.current, true);
    resto.current = "";
    enfileira(frases);
    if (!ocupado.current) mostra(null);
  }, [enfileira, mostra]);

  /** Interrompe o bloco sem esquecer a posição na resposta. */
  const cortar = useCallback(() => {
    turno.current += 1;
    fila.current = [];
    emVoz.current = [];
    relogio.current = null;
    cancelarBloco.current?.();
    cancelarBloco.current = null;
    ocupado.current = false;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const parar = useCallback(() => {
    cortar();
    resto.current = "";
    recebendo.current = false;
    contadas.current = 0;
    setFalando(false);
    mostra(null);
  }, [cortar, mostra]);

  /** Repete um texto inteiro. */
  const dizer = useCallback((texto: string) => {
    parar();
    receber(texto);
    concluir();
  }, [parar, receber, concluir]);

  /** Liga ou desliga o som no meio da fala: a frase atual recomeça no novo modo. */
  const alternarSom = useCallback(() => {
    const novo = !som.current;
    som.current = novo;
    setSomLigado(novo);
    safeSet("local", CHAVE_SOM, novo ? "1" : "0");
    if (novo) semNavegador.current = !("speechSynthesis" in window);
    if (!ocupado.current) return;
    const seguintes = [...emVoz.current, ...fila.current];
    cortar();
    fila.current = seguintes;
    void andar();
  }, [andar, cortar]);

  // Chrome só carrega a lista de vozes depois do primeiro pedido.
  useEffect(() => {
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
    return parar;
  }, [parar]);

  return useMemo(
    () => ({ falando, naVez: atual?.n ?? -1, legenda: atual?.texto ?? "", somLigado, bocaAgora, receber, concluir, parar, dizer, alternarSom }),
    [falando, atual, somLigado, bocaAgora, receber, concluir, parar, dizer, alternarSom]
  );
}

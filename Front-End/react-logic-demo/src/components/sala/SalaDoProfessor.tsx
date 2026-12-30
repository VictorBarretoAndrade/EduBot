/*
Sala do professor: a conversa livre do aluno com o avatar do Sanval.

O aluno escreve ou fala; o avatar dele pergunta, o do professor responde em voz alta. O quadro
entre os dois mostra a pergunta, a resposta (a frase que está sendo dita fica em destaque: é a
legenda) e o trecho do módulo que embasou. Sem WebGL, a sala funciona igual, só sem os avatares.
*/
import { ArrowUp, Mic, RotateCcw, Square, UserRound, Volume2, VolumeX, X } from "lucide-react";
import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useMicrofone } from "../../hooks/useMicrofone";
import { useSala } from "../../hooks/useSala";
import type { useTutorChat } from "../../hooks/useTutorChat";
import { useLanguage, useT } from "../../i18n";
import { safeGet, safeSet } from "../../services/storage";
import { sanear, visualDe, type Avatar } from "../../services/avatar";
import { separarFrases } from "../../services/visemas";
import type { Pose } from "./Pessoa";

const Cena = lazy(() => import("./Cena"));
const EditorDeAvatar = lazy(() => import("../avatar/EditorDeAvatar").then((m) => ({ default: m.EditorDeAvatar })));
const CHAVE_AVISO_MIC = "edubot.sala.microfone";

interface SalaProps {
  modulo: string;
  chat: ReturnType<typeof useTutorChat>;
  /** O avatar que o aluno montou; ausente = o padrão. */
  avatar?: unknown;
  aoSalvarAvatar?: (avatar: Avatar) => void;
  aoFechar: () => void;
}

export function SalaDoProfessor({ modulo, chat, avatar, aoSalvarAvatar, aoFechar }: SalaProps) {
  const t = useT();
  const { lang } = useLanguage();
  const sala = useSala(chat, lang);
  const { fase, aviso, fala } = sala;
  const [texto, setTexto] = useState("");
  const [sem3d, setSem3d] = useState(false);
  const [montando, setMontando] = useState(false);
  const visual = useMemo(() => visualDe(sanear(avatar)), [avatar]);
  const [avisoMic, setAvisoMic] = useState(false);
  // Só o que for perguntado aqui entra no quadro: quem chega do chat encontra o convite.
  const [comecou, setComecou] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const botaoAvatar = useRef<HTMLButtonElement>(null);

  const mic = useMicrofone(lang, (dito) => void perguntar(dito));
  const perguntar = async (pergunta: string) => {
    if (!pergunta.trim()) return;
    // Microfone aberto ouviria o próprio professor e mandaria a fala dele como pergunta.
    mic.cancelar();
    setAvisoMic(false);
    setTexto("");
    setComecou(true);
    if (!(await sala.perguntar(pergunta))) setTexto((atual) => atual || pergunta);
  };
  const repetir = () => { mic.cancelar(); sala.repetir(resposta); };

  const fechar = useCallback(() => { sala.parar(); mic.cancelar(); aoFechar(); }, [sala, mic, aoFechar]);
  // No toque, começar no campo abriria o teclado por cima da sala.
  const [toque] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  useFocusTrap(caixa, { active: true, initialFocusRef: toque ? caixa : campo });
  // Botão que some ou desliga ao ser usado leva o foco junto; sem foco na sala, Tab e leitor de
  // tela voltariam para a página de trás. O Esc fica no documento pelo mesmo motivo.
  useEffect(() => {
    const foco = document.activeElement;
    if (!foco || foco === document.body || (foco as HTMLButtonElement).disabled) (quadro.current ?? caixa.current)?.focus({ preventScroll: true });
  });
  // Montando o avatar, o Esc volta para a sala em vez de sair dela.
  const escAgora = useRef(fechar);
  escAgora.current = montando ? () => voltar() : fechar;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); escAgora.current(); } };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = antes; };
  }, []);

  const ultima = chat.messages[chat.messages.length - 1];
  const respondida = ultima?.role === "assistant";
  // A resposta pode chegar antes de o aluno terminar a pergunta: ela espera a vez.
  const naVezDoProfessor = fase === "falando" || fase === "livre";
  const resposta = comecou && respondida && naVezDoProfessor && chat.messages.length > 1 ? ultima.content : "";
  const pergunta = comecou ? [...chat.messages].reverse().find((m) => m.role === "user")?.content ?? "" : "";
  const fonte = resposta && !chat.loading ? ultima.sources?.[0] : undefined;
  const frases = useMemo(() => separarFrases(resposta, true).frases, [resposta]);
  const naVez = fala.naVez;

  // O quadro acompanha a frase que está sendo dita.
  useEffect(() => {
    quadro.current?.querySelector(".agora")?.scrollIntoView({ block: "nearest" });
  }, [naVez]);

  const ligarMic = () => {
    if (mic.ouvindo) return mic.enviar();
    if (!safeGet("local", CHAVE_AVISO_MIC)) return setAvisoMic(true);
    sala.parar();
    mic.comecar();
  };
  const aceitarMic = () => {
    safeSet("local", CHAVE_AVISO_MIC, "1");
    setAvisoMic(false);
    sala.parar();
    mic.comecar();
  };

  const montar = () => { sala.parar(); mic.cancelar(); setAvisoMic(false); setMontando(true); };
  const voltar = () => { setMontando(false); requestAnimationFrame(() => botaoAvatar.current?.focus()); };

  const professor: Pose = fase === "falando" ? "falando" : fase === "pensando" ? "pensando" : fase === "perguntando" || mic.ouvindo ? "ouvindo" : "parado";
  const aluno: Pose = fase === "perguntando" || mic.ouvindo ? "falando" : fase === "falando" || fase === "pensando" ? "ouvindo" : "parado";
  const situacao = mic.ouvindo ? t("Ouvindo você", "Listening to you")
    : fase === "perguntando" ? t("Ouvindo a pergunta", "Listening to your question")
    : fase === "pensando" ? t("Pensando", "Thinking")
    : fase === "falando" ? t("Respondendo", "Answering") : "";

  const recado = aviso === "limite" ? t("Você chegou ao limite de perguntas por agora. Tente de novo mais tarde.", "You've reached the question limit for now. Try again later.")
    : aviso === "falhou" ? t("A pergunta não chegou ao professor. Ela voltou para o campo: tente de novo.", "Your question didn't reach the professor. It's back in the box, so try again.")
    : aviso === "incompleta" ? t("A resposta foi cortada no meio. Pergunte de novo para ouvir o resto.", "The answer was cut off. Ask again to hear the rest.")
    : mic.erro === "negado" ? t("O navegador não liberou o microfone. Libere nas permissões do site ou escreva a pergunta.", "The browser blocked the microphone. Allow it in the site permissions or type your question.")
    : mic.erro === "sem-fala" ? t("Não ouvi nada. Toque no microfone e fale de novo.", "I didn't hear anything. Tap the microphone and try again.")
    : mic.erro ? t("O microfone não funcionou agora. Escreva a pergunta.", "The microphone isn't working right now. Type your question.") : "";

  const sugestoes = [
    t("Explique a ideia principal deste módulo", "Explain the main idea of this module"),
    t("Me dê um exemplo do dia a dia", "Give me an everyday example"),
    t("O que mais confunde quem está começando?", "What confuses beginners the most?")
  ];
  const emCurso = fase !== "livre";

  return createPortal(
    <div className="sala-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget && !montando) fechar(); }}>
      <div ref={caixa} role="dialog" aria-modal="true" aria-labelledby="sala-titulo" tabIndex={-1} className="sala">
        <header className="sala-topo">
          <div className="min-w-0 flex-1">
            <h2 id="sala-titulo" className="truncate text-lg font-semibold leading-6">{montando ? t("Meu avatar", "My avatar") : t("Sala do professor", "Office hours")}</h2>
            <p className="truncate text-sm text-muted">{modulo}</p>
          </div>
          {!montando && aoSalvarAvatar && (
            <button ref={botaoAvatar} type="button" className="btn-quieto" onClick={montar}>
              <UserRound size={18} aria-hidden="true" /><span className="max-md:sr-only">{avatar ? t("Mudar avatar", "Change avatar") : t("Criar avatar", "Create avatar")}</span>
            </button>
          )}
          {!montando && <button type="button" className="btn-quieto" aria-pressed={fala.somLigado} onClick={fala.alternarSom}>
            {fala.somLigado ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
            <span className="max-[480px]:sr-only">{fala.somLigado ? t("Som ligado", "Sound on") : t("Som desligado", "Sound off")}</span>
          </button>}
          <button type="button" className="btn-icone" onClick={fechar} aria-label={t("Sair da sala", "Leave the room")}><X size={20} aria-hidden="true" /></button>
        </header>

        {montando && <Suspense fallback={null}><EditorDeAvatar atual={avatar} aoSalvar={(novo) => aoSalvarAvatar?.(novo)} aoVoltar={voltar} /></Suspense>}
        {!montando && <><div className={`sala-palco${sem3d ? " sem-3d" : ""}`}>
          <section className="sala-quadro" aria-label={t("Quadro", "Board")}>
            <div ref={quadro} className="sala-quadro-texto" tabIndex={0}>
              {mic.ouvindo ? (
                <>
                  <p className="sala-rotulo">{t("Ouvindo você", "Listening to you")}</p>
                  <p className="sala-pergunta text-xl leading-8">{mic.parcial || t("Pode falar.", "Go ahead.")}</p>
                </>
              ) : !comecou ? (
                <>
                  <p className="text-xl font-semibold leading-7">{t("O que você quer entender?", "What do you want to understand?")}</p>
                  <div className="mt-4 grid justify-items-start gap-2">
                    {sugestoes.map((s) => (
                      <button key={s} type="button" className="chip min-h-[44px] text-left" onClick={() => void perguntar(s)}>{s}</button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="sala-rotulo">{t("Você perguntou", "You asked")}</p>
                  <p className="sala-pergunta">{pergunta}</p>
                  <p className="sala-resposta">
                    {frases.map((f, i) => (
                      <Fragment key={i}><span className={i === naVez ? "agora" : fase === "falando" && naVez >= 0 && i > naVez ? "depois" : undefined}>{f.trim()}</span>{" "}</Fragment>
                    ))}
                  </p>
                  {fonte && (
                    <div className="sala-fonte">
                      <p className="sala-rotulo">{t("Do material do módulo", "From the module")}{fonte.secao && `: ${fonte.secao}`}</p>
                      <p>{fonte.trecho}</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          <div className="sala-cena" role="img" aria-label={t("Avatar do aluno e avatar do professor Sanval conversando", "The student's avatar and Professor Sanval's avatar talking")}>
            {!sem3d && (
              <Suspense fallback={null}>
                <Cena visual={visual} aluno={aluno} professor={professor} bocaDoAluno={sala.bocaDoAluno} bocaDoProfessor={fala.bocaAgora} batida={fala.legenda} aoFalhar={() => setSem3d(true)} />
              </Suspense>
            )}
          </div>
          <div className="sala-mesa">
            <div className="sala-placa">{t("Você", "You")}</div>
            <div className="sala-placa professor">Sanval <small>{situacao || t("avatar com IA", "AI avatar")}</small></div>
          </div>
        </div>

        <div className="sala-pe">
          <p role="status" className={recado ? "mb-2 text-sm text-ink" : "sr-only"}>{recado || situacao || (resposta && !chat.loading ? resposta : "")}</p>
          {avisoMic && (
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <p className="min-w-0 flex-1 basis-[320px]">
                {t("Quem transforma a sua voz em texto é o navegador, e ele pode enviar o áudio para a empresa que o faz. O Learnia recebe só o texto.",
                  "Your browser turns your voice into text and may send the audio to the company that makes it. Learnia only gets the text.")}
              </p>
              <button type="button" className="btn btn-pri btn-sm" onClick={aceitarMic}>{t("Usar o microfone", "Use the microphone")}</button>
              <button type="button" className="btn-quieto" onClick={() => { setAvisoMic(false); campo.current?.focus(); }}>{t("Prefiro escrever", "I'd rather type")}</button>
            </div>
          )}
          <form className="flex items-center gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); void perguntar(texto); }}>
            <input
              ref={campo} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000}
              placeholder={t("Pergunte ao professor…", "Ask the professor…")} aria-label={t("Sua pergunta", "Your question")}
              className={mic.ouvindo ? "hidden" : "field h-12 min-w-0 flex-1 py-0"}
            />
            {mic.ouvindo && <button type="button" onClick={mic.cancelar} className="btn btn-gh sala-acao md:ml-auto">{t("Cancelar", "Cancel")}</button>}
            {mic.disponivel && (
              <button key="falar" type="button" onClick={ligarMic} aria-pressed={mic.ouvindo} className={`btn sala-acao ${mic.ouvindo ? "btn-acc max-md:flex-1" : texto.trim() || emCurso ? "btn-gh" : "btn-pri"}`}>
                <Mic size={20} aria-hidden="true" /><span className={mic.ouvindo ? undefined : "max-md:sr-only"}>{mic.ouvindo ? t("Enviar fala", "Send") : t("Falar", "Speak")}</span>
              </button>
            )}
            {mic.ouvindo ? null : emCurso && !texto.trim() ? (
              <button key="parar" type="button" onClick={sala.parar} className="btn btn-pri sala-acao"><Square size={14} fill="currentColor" aria-hidden="true" /><span>{t("Parar", "Stop")}</span></button>
            ) : (
              <button key="enviar" type="submit" disabled={!texto.trim()} className="btn btn-pri h-12 w-12 shrink-0 p-0" aria-label={t("Enviar", "Send")}><ArrowUp size={20} aria-hidden="true" /></button>
            )}
          </form>
          <div className="mt-1 flex min-h-[40px] flex-wrap items-center justify-between gap-x-4">
            <p className="text-sm text-muted">{t("É uma IA, não o professor. Ela responde pelo material deste módulo e pode errar.", "This is an AI, not the professor. It answers from this module's material and can be wrong.")}</p>
            {resposta && !emCurso && !mic.ouvindo && (
              <button type="button" className="btn-quieto -mr-2.5" onClick={repetir}><RotateCcw size={16} aria-hidden="true" />{t("Ouvir de novo", "Hear it again")}</button>
            )}
          </div>
        </div></>}
      </div>
    </div>,
    document.body
  );
}

/*
MELHORIA (OVA nativo) — Quiz embutido na própria página do OVA (espelha o que o
make.js fazia no leitor legado, dentro da seção "Conclusão").

As questões vêm de POST /question/ova (SEM gabarito) e a correção é server-side
em POST /question/answer — o gabarito nunca chega ao navegador.

Plano 6 (B.2): a aba Quiz global foi aposentada; o modo desafio (R.3) e o
resultado com o próximo passo vieram para cá — o quiz vive só dentro do módulo.

Forma: parede de escalada, uma questão por vez (trilha/ParedeQuiz desenha; as
regras ficam aqui). Errou na 1ª vez, a questão volta uma vez no fim da fila.
*/
import { ArrowRight, Lock, Trophy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GamificationAward, OvaQuestion, QuizLock, answerQuestion, getChallengeQuestions, getOVAQuestions, isChallengeLockedError, quizLockFromError, registerInteraction } from "../../services/api";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n";
import { Explorador } from "../brand/Explorador";
import { RelevoLoader } from "../brand/RelevoLoader";
import { StatusIcon } from "../ui/Relevo";
import { ParedeQuiz } from "../trilha/ParedeQuiz";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

interface OvaQuizProps {
  ovaId: number;
  studentId: number;
  onTracked: () => void;
  // Depois de um erro: abre o tutor com o pedido de explicação.
  onAskTutor?: () => void;
  // No resultado: volta à página da matéria, onde o boneco anda até o ponto novo.
  onSeeMountain?: () => void;
  // Plano 6: atalhos do resultado (voltar ao conteúdo / praticar o que errou).
  onGoToContent?: () => void;
  onOpenPractice?: () => void;
  // Paleta da parede (padrão: ovaId).
  materiaId?: number;
}

interface Jogo {
  /** Índices em `questions`; as erradas na 1ª vez entram de novo no fim. */
  fila: number[];
  pos: number;
  /** Última correção de cada questão respondida. */
  certas: Record<number, boolean>;
  /** Alternativa errada na 1ª tentativa. */
  erradas: Record<number, number>;
  /** Correção da questão na tela; null = ainda não respondida. */
  resposta: boolean | null;
  fim: null | "fim" | "parou";
  escorregoes: number;
}

const jogoNovo = (total: number): Jogo => ({
  fila: Array.from({ length: total }, (_, i) => i),
  pos: 0,
  certas: {},
  erradas: {},
  resposta: null,
  fim: null,
  escorregoes: 0
});

// Uma tentativa do quiz (uma carga de questões): o que já foi enviado e avisado.
interface Sessao {
  ovaId: number;
  total: number;
  respondidas: Set<number>;
  enviando: boolean;
  pendente: boolean;
  registrada: boolean;
  fechada: boolean;
}

const sessaoNova = (ovaId: number): Sessao => ({
  ovaId,
  total: 0,
  respondidas: new Set(),
  enviando: false,
  pendente: false,
  registrada: false,
  fechada: false
});

export const OvaQuiz = ({ ovaId, studentId, onTracked, onAskTutor, onSeeMountain, onGoToContent, onOpenPractice, materiaId }: OvaQuizProps) => {
  const t = useT();
  const [questions, setQuestions] = useState<OvaQuestion[]>([]);
  const [choice, setChoice] = useState<number>();
  const [game, setGame] = useState<Jogo>(() => jogoNovo(0));
  const [submitting, setSubmitting] = useState(false);
  // QF.1 (Plano 4): resumo da correção anunciado por leitor de tela.
  const [summary, setSummary] = useState("");
  // XP e conquistas da última correção, ditos junto do certo/errado.
  const [ganho, setGanho] = useState<GamificationAward | null>(null);
  // U.1: quiz do módulo bloqueado até ler o conteúdo (gate do backend).
  const [lock, setLock] = useState<QuizLock | null>(null);
  // R.3: modo desafio (só questões difíceis de competência dominada).
  const [challenge, setChallenge] = useState(false);
  const [challengeLocked, setChallengeLocked] = useState(false);
  // Carregando / falha de rede ao buscar as questões: sem isso, a tela dizia
  // "Este módulo ainda não tem questões" enquanto carregava ou quando a API caía.
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const sessionRef = useRef<Sessao>(sessaoNova(ovaId));
  // D.1: instante em que a questão apareceu — base do response_ms (esforço).
  const shownAtRef = useRef<number>(Date.now());
  const onTrackedRef = useRef(onTracked);
  onTrackedRef.current = onTracked;
  const statementRef = useRef<HTMLHeadingElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const focusStatementRef = useRef(false);
  const retakeRef = useRef(false);
  const toast = useToast();

  // Avisa o resto do app UMA vez: no fim, ao parar ou ao sair com respostas já
  // enviadas. "quiz_submitted" só quando todas as questões foram respondidas.
  const settle = (session: Sessao) => {
    if (!session.pendente) return;
    session.pendente = false;
    if (!session.registrada && session.respondidas.size === session.total) {
      session.registrada = true;
      registerInteraction(session.ovaId, "quiz_submitted").catch(() => undefined);
    }
    onTrackedRef.current();
  };

  useEffect(() => {
    let active = true;
    const session = sessaoNova(ovaId);
    sessionRef.current = session;
    // "Escalar de novo" leva o foco ao enunciado; a 1ª carga não rouba o foco.
    focusStatementRef.current = retakeRef.current;
    retakeRef.current = false;
    setChoice(undefined);
    setGame(jogoNovo(0));
    setSubmitting(false);
    setChallengeLocked(false);
    setQuestions([]);
    setLock(null);
    setSummary("");
    setLoadingQuestions(true);
    setLoadFailed(false);
    (challenge ? getChallengeQuestions(ovaId) : getOVAQuestions(ovaId))
      .then((data) => {
        if (!active) return;
        session.total = data.length;
        setQuestions(data);
        setGame(jogoNovo(data.length));
        setLock(null);
        setLoadingQuestions(false);
        shownAtRef.current = Date.now();
      })
      .catch((err) => {
        if (!active) return;
        setQuestions([]);
        setLoadingQuestions(false);
        // AUDITORIA P2 (R.3): o gate de leitura também devolve 403 — o corpo
        // distingue: quiz_locked traz {gate, perc}; challenge_locked não.
        const gateLock = quizLockFromError(err);
        if (gateLock) setLock(gateLock);
        else if (isChallengeLockedError(err) || (challenge && (err as { status?: number }).status === 403)) setChallengeLocked(true);
        else setLoadFailed(true);
      });
    return () => {
      active = false;
      session.fechada = true;
      settle(session);
    };
  }, [ovaId, challenge, reloadKey]);

  const current: OvaQuestion | undefined = questions[game.fila[game.pos]];

  // Foco: enunciado a cada nova questão, "Próxima" após a correção, resultado no
  // fim — sempre sem pular a rolagem da página.
  useEffect(() => {
    if (!focusStatementRef.current || !statementRef.current) return;
    focusStatementRef.current = false;
    statementRef.current.focus({ preventScroll: true });
  }, [game.pos, loadingQuestions]);
  useEffect(() => {
    if (game.resposta !== null) nextRef.current?.focus({ preventScroll: true });
  }, [game.resposta]);
  useEffect(() => {
    if (game.fim) resultRef.current?.focus({ preventScroll: true });
  }, [game.fim]);

  const submit = async () => {
    const session = sessionRef.current;
    if (!current || choice === undefined || game.resposta !== null || game.fim || session.enviando) return;
    session.enviando = true;
    setSubmitting(true);
    const id = current.question_id;
    let graded: { is_correct: boolean; gamification: GamificationAward | null };
    try {
      graded = await answerQuestion(id, LETTERS[choice], Date.now() - shownAtRef.current);
    } catch {
      session.enviando = false;
      if (session.fechada) return;
      setSubmitting(false);
      // Falha de rede: a seleção fica e o aluno tenta de novo; nada conta como erro.
      toast.error(t("Algumas respostas não puderam ser corrigidas. Verifique a conexão e tente de novo.", "Some answers couldn't be graded. Check your connection and try again."));
      return;
    }
    session.enviando = false;
    session.respondidas.add(id);
    session.pendente = true;
    const ok = graded.is_correct;
    setGanho(graded.gamification);
    // Saiu do quiz com a resposta em voo: o servidor gravou, o perfil precisa saber.
    if (session.fechada) {
      settle(session);
      return;
    }
    setSubmitting(false);
    const firstMiss = !ok && game.erradas[id] === undefined;
    setGame({
      ...game,
      fila: firstMiss ? [...game.fila, game.fila[game.pos]] : game.fila,
      certas: { ...game.certas, [id]: ok },
      erradas: firstMiss ? { ...game.erradas, [id]: choice } : game.erradas,
      resposta: ok,
      escorregoes: game.escorregoes + (ok ? 0 : 1)
    });
    // Era a última da fila: o quiz acabou, mesmo que o aluno não clique em "Ver resultado".
    if (!firstMiss && game.pos + 1 >= game.fila.length) settle(session);
  };

  const finish = (fim: "fim" | "parou") => {
    const values = Object.values(game.certas);
    const acertos = values.filter(Boolean).length;
    setSummary(t(`Correção concluída: ${acertos} de ${values.length} corretas.`, `Grading complete: ${acertos} of ${values.length} correct.`));
    setGame({ ...game, fim });
    settle(sessionRef.current);
  };

  const advance = () => {
    if (game.pos + 1 >= game.fila.length) {
      finish("fim");
      return;
    }
    focusStatementRef.current = true;
    shownAtRef.current = Date.now();
    setChoice(undefined);
    setGame({ ...game, pos: game.pos + 1, resposta: null });
  };

  if (lock) {
    return (
      <div role="status" className="flex items-start gap-4 rounded border border-dashed border-line-strong bg-bg p-5 text-ink">
        <Lock size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
        <div>
          <p className="k k-muted">{t("Quiz bloqueado", "Quiz locked")}</p>
          <p className="mt-1.5 text-sm">
            {t(
              `Leia pelo menos ${lock.gate}% do conteúdo para liberar o quiz — você está em ${lock.perc}%.`,
              `Read at least ${lock.gate}% of the content to unlock the quiz — you're at ${lock.perc}%.`
            )}
          </p>
          {onGoToContent && (
            <button onClick={onGoToContent} className="btn btn-pri btn-sm mt-3">
              {t("Continuar a leitura", "Keep reading")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const challengeToggle = (
    <button
      onClick={() => setChallenge((c) => !c)}
      aria-pressed={challenge}
      className={`btn btn-sm ${challenge ? "btn-pri" : "btn-gh"}`}
    >
      <Trophy size={16} aria-hidden="true" /> {challenge ? t("Modo desafio ativado", "Challenge mode on") : t("Modo desafio", "Challenge mode")}
    </button>
  );

  if (challengeLocked) {
    return (
      <div className="space-y-4">
        {challengeToggle}
        <div role="status" className="rounded border border-dashed border-line-strong bg-bg p-5 text-ink">
          <p className="k k-muted flex items-center gap-2"><Lock size={14} aria-hidden="true" /> {t("Desafio bloqueado", "Challenge locked")}</p>
          <p className="mt-1 text-sm">
            {t("Domine um resultado de aprendizagem deste módulo (chegue a 80%) para liberar as questões-desafio.",
               "Master a learning outcome in this module (reach 80%) to unlock the challenge questions.")}
          </p>
          <p className="mt-1 text-sm text-muted">
            {t("Enquanto isso, desative o modo desafio e responda o quiz normal do módulo.",
               "Meanwhile, turn off challenge mode and take the module's regular quiz.")}
          </p>
        </div>
      </div>
    );
  }

  if (loadingQuestions) {
    return (
      // O toggle continua no mesmo lugar: trocar o "Modo desafio" não joga o foco no <body>.
      <div className="space-y-5">
        {challengeToggle}
        <div className="flex min-h-[20vh] items-center justify-center">
          <RelevoLoader size={36} hint={t("Carregando questões", "Loading questions")} />
        </div>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="space-y-5">
        {challengeToggle}
        <div role="alert" className="space-y-3 border-l-2 border-trail py-2 pl-4 text-trail-text">
          <p>{t("Não foi possível carregar as questões. Verifique a conexão.", "Couldn't load the questions. Check your connection.")}</p>
          <button onClick={() => setReloadKey((k) => k + 1)} className="btn btn-gh btn-sm">
            {t("Tentar de novo", "Try again")}
          </button>
        </div>
      </div>
    );
  }

  if (questions.length === 0 || (!current && !game.fim)) {
    return <p className="text-muted">{t("Este módulo ainda não tem questões.", "This module doesn't have questions yet.")}</p>;
  }

  const total = questions.length;
  const answered = Object.keys(game.certas).length;
  const correct = Object.values(game.certas).filter(Boolean).length;
  const reachedTop = correct === total;
  const deSegunda = Object.keys(game.erradas).filter((id) => game.certas[Number(id)]).length;
  // Errou duas vezes a mesma questão: o topo já não dá mais nesta subida.
  const remaining = game.fila.slice(game.resposta === null ? game.pos : game.pos + 1);
  const lost = questions.some((q, i) => game.certas[q.question_id] === false && !remaining.includes(i));
  const index = game.fila[game.pos];
  const retrying = game.fila.indexOf(index) < game.pos;
  const missedBefore = current && retrying ? game.erradas[current.question_id] : undefined;
  const willReturn = game.resposta === false && !retrying;
  const last = game.pos + 1 >= game.fila.length;
  const labelId = `quiz-q-${ovaId}`;
  const hintId = `quiz-hint-${ovaId}`;

  return (
    <div className="space-y-4">
      {challengeToggle}
      <div className="parede-caixa">
        <div className="parede-grade">
          <div className="parede-painel">
            {!game.fim && current && (
              <>
                <p className="text-[15px] text-muted">
                  {retrying
                    ? t(`Questão ${index + 1} de ${total}, de novo`, `Question ${index + 1} of ${total}, again`)
                    : t(`Questão ${index + 1} de ${total}`, `Question ${index + 1} of ${total}`)}
                  {". "}
                  {lost
                    ? t(`${correct} de ${total} acertos.`, `${correct} of ${total} correct.`)
                    : reachedTop
                      ? t("Você chegou ao topo!", "You reached the top!")
                      : total - correct === 1
                        ? t("Falta 1 acerto para o topo.", "1 more correct answer to the top.")
                        : t(`Faltam ${total - correct} acertos para o topo.`, `${total - correct} more correct answers to the top.`)}
                </p>
                <form
                  key={game.pos}
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                  }}
                >
                  <h3 ref={statementRef} id={labelId} tabIndex={-1} className="text-[18px] font-semibold leading-snug text-ink">
                    {current.statement}
                  </h3>
                  <div role="radiogroup" aria-labelledby={labelId} className="grid gap-2">
                    {current.alternatives.map((option, optionIndex) => {
                      const tried = missedBefore === optionIndex;
                      const chosen = choice === optionIndex;
                      const disabled = tried || submitting || game.resposta !== null;
                      const state = chosen && game.resposta !== null
                        ? game.resposta ? "parede-certa" : "parede-errada"
                        : tried ? "parede-errada" : chosen ? "parede-marcada" : "";
                      return (
                        <label key={optionIndex} className={`parede-alternativa ${state} ${disabled ? "parede-parada" : ""}`}>
                          <input type="radio" name={labelId} checked={chosen} disabled={disabled} onChange={() => setChoice(optionIndex)} />
                          <span className="num text-[12px] font-semibold text-muted">{LETTERS[optionIndex]}</span>
                          <span className="min-w-0 break-words">
                            {option}
                            {tried && <span className="parede-nota">{t("Já tentada. Não era essa.", "Already tried. Not this one.")}</span>}
                            {chosen && game.resposta !== null && (
                              <span className="parede-nota">
                                {game.resposta ? t("Sua resposta: certa", "Your answer: correct") : t("Sua resposta: errada", "Your answer: incorrect")}
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {game.resposta === null && (
                    <>
                      <button
                        type="submit"
                        disabled={submitting || choice === undefined}
                        aria-describedby={choice === undefined ? hintId : undefined}
                        className="btn btn-pri parede-acao"
                      >
                        {submitting ? t("Corrigindo…", "Checking your answer…") : t("Responder", "Answer")}
                      </button>
                      {choice === undefined && (
                        <p id={hintId} className="text-[13px] text-muted">{t("Escolha uma alternativa.", "Pick an option.")}</p>
                      )}
                    </>
                  )}
                </form>
              </>
            )}

            {/* Fica montado entre as questões para o leitor de tela anunciar a correção. */}
            <div role="status">
              {!game.fim && game.resposta !== null && (
                <p className="flex items-start gap-2 text-ink">
                  <span className={`mt-1 h-4 w-4 shrink-0 [&>svg]:h-4 [&>svg]:w-4 ${game.resposta ? "text-mata" : "text-trail-text"}`}>
                    <StatusIcon kind={game.resposta ? "ok" : "low"} />
                  </span>
                  <span>
                    {game.resposta
                      ? t("Certo. Você subiu uma agarra.", "Correct. You climbed one hold.")
                      : t("Ainda não. A corda segurou: você continua na mesma altura.", "Not yet. The rope held: you stay at the same height.")}
                    {willReturn && ` ${t("Essa questão volta no fim.", "This question comes back at the end.")}`}
                    {game.resposta && (ganho?.xp_awarded ?? 0) > 0 && ` +${ganho?.xp_awarded} XP.`}
                    {(ganho?.achievements ?? []).length > 0 && ` ${t("Você desbloqueou uma conquista!", "You unlocked an achievement!")}`}
                  </span>
                </p>
              )}
            </div>

            {!game.fim && game.resposta !== null && (
              <button ref={nextRef} type="button" onClick={advance} className="btn btn-acc parede-acao">
                {last ? t("Ver resultado", "See result") : t("Próxima", "Next")}
                <ArrowRight size={16} className="arw" aria-hidden="true" />
              </button>
            )}
            {!game.fim && game.resposta === false && onAskTutor && (
              <button type="button" onClick={onAskTutor} className="parede-discreto">
                {t("Pedir uma explicação ao tutor", "Ask the tutor to explain")}
              </button>
            )}
            {!game.fim && !(last && game.resposta !== null) && (
              <button type="button" onClick={() => finish("parou")} disabled={submitting} className="parede-discreto">
                {t("Parar por aqui", "Stop here")}
              </button>
            )}

            {/* Plano 6 (C3.6): o resultado traz o próximo passo ali mesmo. */}
            {game.fim && (
              <div ref={resultRef} tabIndex={-1} className="card flex flex-wrap items-start gap-4 p-5">
                <Explorador estado={reachedTop ? "meta" : "encorajando"} size={72} />
                <div className="min-w-0 flex-1 basis-[180px]">
                  <p className="h-sec text-ink">
                    {reachedTop ? t("Você chegou ao topo!", "You reached the top!") : t("Resultado", "Result")}
                  </p>
                  <p className="mt-1 text-ink">
                    {answered === 0
                      ? t("Você parou antes de responder.", "You stopped before answering.")
                      : deSegunda > 0
                        ? t(`Você acertou ${correct} de ${answered}, ${deSegunda} na segunda tentativa.`, `You got ${correct} out of ${answered} right, ${deSegunda} on the second try.`)
                        : t(`Você acertou ${correct} de ${answered}.`, `You got ${correct} out of ${answered} right.`)}
                  </p>
                  {answered < total && (
                    <p className="mt-1 text-sm text-muted">
                      {t("O que ficou sem resposta não conta como erro.", "Unanswered questions don't count as mistakes.")}
                    </p>
                  )}
                  {correct < answered ? (
                    <>
                      <p className="mt-1 text-sm text-ink">
                        {t("A Learnia pode montar uma prática curta com o que você errou.",
                           "Learnia can build a short practice set around what you missed.")}
                      </p>
                      {onOpenPractice && (
                        <button onClick={onOpenPractice} className="btn btn-acc btn-sm mt-3">
                          {t("Ver trilha de reforço", "See practice path")}
                          <ArrowRight size={16} className="arw" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  ) : (
                    reachedTop && <p className="mt-1 text-sm text-ink">{t("Excelente! Você dominou este módulo.", "Excellent! You've nailed this module.")}</p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {onSeeMountain && answered > 0 && (
                      <button onClick={onSeeMountain} className="btn btn-pri btn-sm">
                        {t("Ver na montanha", "See it on the mountain")}
                      </button>
                    )}
                    {onGoToContent && (
                      <button onClick={onGoToContent} className="btn btn-gh btn-sm">
                        {t("Voltar ao conteúdo", "Back to the content")}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        retakeRef.current = true;
                        setReloadKey((k) => k + 1);
                      }}
                      className="btn btn-gh btn-sm"
                    >
                      {t("Escalar de novo", "Climb again")}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <ParedeQuiz total={total} altura={correct} escorregoes={game.escorregoes} materiaId={materiaId ?? ovaId} />
        </div>
      </div>

      {/* QF.1: resumo da correção só para leitor de tela. */}
      <p role="status" className="sr-only">{summary}</p>
    </div>
  );
};

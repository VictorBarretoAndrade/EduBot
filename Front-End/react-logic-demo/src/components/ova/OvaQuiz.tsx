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
import { useEffect, useMemo, useRef, useState } from "react";
import { CompetencyState, GamificationAward, OvaQuestion, QuizLock, answerQuestion, getChallengeQuestions, getOVAQuestions, isChallengeLockedError, quizLockFromError, registerInteraction } from "../../services/api";
import { juntaConta } from "../../services/format";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n";
import { RelevoLoader } from "../brand/RelevoLoader";
import { StatusIcon } from "../ui/Relevo";
import { Estado, estadoDe, kindOf, masteryOf } from "../ui/Dominio";
import { PalcoMaquete, agrupaCamadas, descreveMaquete } from "../trilha/Maquete";
import { ParedeQuiz } from "../trilha/ParedeQuiz";
import { corDoModulo } from "../trilha/modelo";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

interface OvaQuizProps {
  ovaId: number;
  /** Questões já escolhidas (prática personalizada): sem desafio, sem trava de leitura. */
  questoes?: OvaQuestion[];
  studentId: number;
  onTracked: () => void;
  // Depois de um erro: abre o tutor com o pedido de explicação.
  onAskTutor?: () => void;
  // No resultado: volta à página da matéria, onde o boneco anda até o ponto novo.
  onSeeMountain?: () => void;
  // Plano 6: atalhos do resultado (voltar ao conteúdo / praticar o que errou).
  onGoToContent?: () => void;
  onOpenPractice?: () => void;
  /** Revisão: só as questões destas competências (ids separados por vírgula). */
  revisao?: string;
  /** Recorte da parede (padrão: ovaId) e cor dela, a do módulo na montanha. */
  materiaId?: number;
  cor?: string;
  /** Domínio da matéria: no fim, mostra qual camada engrossou. */
  competencias?: CompetencyState[];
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

export const OvaQuiz = ({ ovaId, questoes, studentId, onTracked, onAskTutor, onSeeMountain, onGoToContent, onOpenPractice, materiaId, cor, competencias = [], revisao }: OvaQuizProps) => {
  const t = useT();
  const [questions, setQuestions] = useState<OvaQuestion[]>([]);
  const [choice, setChoice] = useState<number>();
  // Clicou em "Responder" sem escolher: só aí a tela pede a escolha.
  const [semEscolha, setSemEscolha] = useState(false);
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

  // Domínio no começo desta tentativa: o perfil é relido no fim e a diferença é o que mudou.
  const competenciasRef = useRef(competencias);
  competenciasRef.current = competencias;
  const antesRef = useRef(new Map<number, number>());
  const mudou = useMemo(() => {
    if (!game.fim) return [];
    return competencias
      .map((c) => ({ c, de: antesRef.current.get(c.competency_id) ?? 0, para: kindOf(c) ? masteryOf(c) : 0 }))
      .filter((x) => x.de !== x.para);
  }, [competencias, game.fim]);
  const montanha = useMemo(() => agrupaCamadas(competencias, [], "")[0], [competencias]);

  // Avisa o resto do app UMA vez: no fim, ao parar ou ao sair com respostas já
  // enviadas. "quiz_submitted" só quando todas as questões foram respondidas.
  const settle = (session: Sessao) => {
    if (!session.pendente) return;
    session.pendente = false;
    if (!questoes && !revisao && !session.registrada && session.respondidas.size === session.total) {
      session.registrada = true;
      registerInteraction(session.ovaId, "quiz_submitted").catch(() => undefined);
    }
    onTrackedRef.current();
  };

  useEffect(() => {
    let active = true;
    const session = sessaoNova(ovaId);
    sessionRef.current = session;
    // "Refazer o quiz" leva o foco ao enunciado; a 1ª carga não rouba o foco.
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
    (questoes ? Promise.resolve(questoes) : challenge ? getChallengeQuestions(ovaId) : getOVAQuestions(ovaId))
      .then((todas) => {
        if (!active) return;
        const ids = revisao?.split(",").map(Number);
        const daRevisao = ids && !challenge ? todas.filter((q) => ids.includes(q.competency_id)) : [];
        const data = daRevisao.length ? daRevisao : todas;
        session.total = data.length;
        setQuestions(data);
        setGame(jogoNovo(data.length));
        setLock(null);
        setLoadingQuestions(false);
        shownAtRef.current = Date.now();
        antesRef.current = new Map(competenciasRef.current.map((c) => [c.competency_id, kindOf(c) ? masteryOf(c) : 0]));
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
  }, [ovaId, questoes, challenge, reloadKey, revisao]);

  const current: OvaQuestion | undefined = questions[game.fila[game.pos]];

  // Foco: enunciado a cada nova questão, "Próxima" após a correção, resultado no
  // fim — sempre sem pular a rolagem da página.
  useEffect(() => {
    if (!focusStatementRef.current || !statementRef.current) return;
    focusStatementRef.current = false;
    statementRef.current.focus({ preventScroll: true });
  }, [game.pos, game.fim, loadingQuestions]);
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
      toast.error(t("Não deu para corrigir agora. Sua escolha continua marcada: tente de novo.", "Couldn't check your answer. Your choice is still selected: try again."));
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

  /** Volta de "Parar por aqui" para onde estava. */
  const continua = () => {
    focusStatementRef.current = true;
    shownAtRef.current = Date.now();
    if (game.resposta === null) {
      setGame({ ...game, fim: null });
      return;
    }
    setChoice(undefined);
    setGame({ ...game, pos: game.pos + 1, resposta: null, fim: null });
  };

  if (lock) {
    return (
      <div role="status" className="flex items-start gap-4 rounded border border-line bg-surface p-6 text-ink">
        <Lock size={22} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
        <div>
          <p className="text-lg font-semibold">{t(`O quiz abre com ${lock.gate}% da leitura`, `The quiz opens at ${lock.gate}% of the reading`)}</p>
          <p className="mt-1">{lock.perc > 0 ? t(`Você já leu ${lock.perc}%.`, `You've read ${lock.perc}% so far.`) : t("Você ainda não começou a ler este módulo.", "You haven't started reading this module yet.")}</p>
          {onGoToContent && (
            <button type="button" onClick={onGoToContent} className="btn btn-acc mt-4">
              {lock.perc > 0 ? t("Continuar a leitura", "Keep reading") : t("Começar a leitura", "Start reading")}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Fica no fim da página e no mesmo lugar em todos os estados: trocar não joga o foco no <body>.
  const desafio = questoes || revisao ? null : (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button type="button" onClick={() => setChallenge((c) => !c)} className="btn btn-gh btn-sm">
        <Trophy size={16} aria-hidden="true" />
        {challenge ? t("Voltar ao quiz normal", "Back to the regular quiz") : t("Modo desafio", "Challenge mode")}
      </button>
      <span className="text-sm text-muted">
        {challenge ? t("Você está no modo desafio.", "You're in challenge mode.") : t("Só as questões difíceis do que você já domina.", "Only the hard questions on what you've already mastered.")}
      </span>
    </div>
  );

  if (challengeLocked) {
    return (
      <div className="space-y-4">
        <div role="status" className="flex items-start gap-4 rounded border border-line bg-surface p-6 text-ink">
          <Lock size={22} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <div>
            <p className="text-lg font-semibold">{t("O desafio ainda não abriu", "The challenge isn't open yet")}</p>
            <p className="mt-1 max-w-[60ch]">
              {t("Ele abre quando você chega a 80 em uma competência deste módulo.", "It opens when you reach 80 in one of this module's learning outcomes.")}
            </p>
          </div>
        </div>
        {desafio}
      </div>
    );
  }

  if (loadingQuestions) {
    return (
      <div className="space-y-4">
        <div className="flex min-h-[620px] items-center justify-center rounded border border-line bg-surface">
          <RelevoLoader size={36} hint={t("Carregando questões", "Loading questions")} />
        </div>
        {desafio}
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="space-y-4">
        <div role="alert" className="flex flex-wrap items-center gap-4 rounded border border-line bg-surface p-6 text-ink">
          <p>{t("Não deu para carregar as questões. Verifique a conexão.", "Couldn't load the questions. Check your connection.")}</p>
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="btn btn-gh btn-sm">
            {t("Tentar de novo", "Try again")}
          </button>
        </div>
        {desafio}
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
  const parou = game.fim === "parou";
  const emRevisao = revisao ? competencias.filter((c) => revisao.split(",").includes(String(c.competency_id))).map((c) => c.nome).join(", ") : "";

  return (
    <div className="space-y-4">
      <div className="parede-caixa">
        <div className="parede-grade">
          <div className="parede-painel">
            {!game.fim && current && (
              <>
                <div>
                  {emRevisao && <h2 className="mb-1 text-lg font-semibold text-ink">{t(`Revisão: ${emRevisao}`, `Review: ${emRevisao}`)}</h2>}
                  <p className="text-base text-muted">
                    {retrying
                      ? t(`Questão ${index + 1} de ${total}, de novo`, `Question ${index + 1} of ${total}, again`)
                      : t(`Questão ${index + 1} de ${total}`, `Question ${index + 1} of ${total}`)}
                    {". "}
                    {lost
                      ? t(`${correct} de ${total} acertos.`, `${correct} of ${total} correct.`)
                      : reachedTop
                        ? t("Você chegou ao topo.", "You reached the top.")
                        : total - correct === 1
                          ? t("Falta 1 acerto para o topo.", "1 more correct answer to the top.")
                          : t(`Faltam ${total - correct} acertos para o topo.`, `${total - correct} more correct answers to the top.`)}
                  </p>
                </div>
                <form
                  key={game.pos}
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (choice === undefined) {
                      setSemEscolha(true);
                      e.currentTarget.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
                      return;
                    }
                    void submit();
                  }}
                >
                  <h3 ref={statementRef} id={labelId} tabIndex={-1} className="text-lg font-semibold text-ink outline-none">
                    {juntaConta(current.statement)}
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
                          <input type="radio" name={labelId} checked={chosen} disabled={disabled} onChange={() => { setChoice(optionIndex); setSemEscolha(false); }} />
                          <span className="text-muted">{LETTERS[optionIndex]})</span>
                          <span className="min-w-0 flex-1 break-words">{juntaConta(option)}</span>
                          {tried && <span className="parede-nota">{t("Já tentada", "Already tried")}</span>}
                          {chosen && game.resposta !== null && (
                            <span className="parede-nota">
                              <StatusIcon kind={game.resposta ? "ok" : "low"} />
                              {game.resposta ? t("Certa", "Correct") : t("Errada", "Incorrect")}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                  {/* O botão principal fica sempre no mesmo lugar: o que a correção diz vem embaixo. */}
                  <div className="parede-botoes">
                    {game.resposta === null ? (
                      <button type="submit" disabled={submitting} className="btn btn-pri">
                        {submitting ? t("Corrigindo…", "Checking your answer…") : t("Responder", "Answer")}
                      </button>
                    ) : (
                      <button key="proxima" ref={nextRef} type="button" onClick={advance} className="btn btn-acc">
                        {last ? t("Ver resultado", "See result") : t("Próxima", "Next")}
                        <ArrowRight size={16} className="arw" aria-hidden="true" />
                      </button>
                    )}
                    {answered > 0 && !(last && game.resposta !== null) && (
                      <button type="button" onClick={() => finish("parou")} disabled={submitting} className="parede-discreto">
                        {t("Parar por aqui", "Stop here")}
                      </button>
                    )}
                  </div>
                  {semEscolha && <p role="alert" className="text-ink">{t("Escolha uma alternativa.", "Pick an option.")}</p>}
                </form>
              </>
            )}

            {/* Fica montado entre as questões para o leitor de tela anunciar a correção. */}
            <div role="status">
              {!game.fim && game.resposta !== null && (
                <p className="flex items-start gap-2 text-ink">
                  <span>
                    {game.resposta
                      ? t("Certo. Você subiu.", "Correct. You moved up.")
                      : willReturn
                        ? t("Ainda não. Esta questão volta no fim.", "Not yet. This question comes back at the end.")
                        : t("Ainda não. Esta fica para praticar depois.", "Not yet. Save this one for practice later.")}
                    {game.resposta && (ganho?.xp_awarded ?? 0) > 0 && ` +${ganho?.xp_awarded} XP.`}
                    {(ganho?.achievements ?? []).length > 0 && ` ${t("Você ganhou uma conquista.", "You earned an achievement.")}`}
                  </span>
                </p>
              )}
            </div>

            {!game.fim && game.resposta === false && onAskTutor && (
              <button type="button" onClick={onAskTutor} className="parede-discreto">
                {t("Pedir uma explicação ao tutor", "Ask the tutor to explain")}
              </button>
            )}
            {/* Plano 6 (C3.6): o resultado traz o próximo passo ali mesmo. */}
            {game.fim && (
              <div ref={resultRef} tabIndex={-1} className="grid gap-4 outline-none">
                <div>
                  <h3 className="h-sec text-ink">
                    {parou
                      ? t(`Você respondeu ${answered} de ${total}`, `You answered ${answered} of ${total}`)
                      : reachedTop
                        ? emRevisao ? t("Revisão feita", "Review done") : t("Você chegou ao topo", "You reached the top")
                        : t(`Você acertou ${correct} de ${answered}`, `You got ${correct} out of ${answered} right`)}
                  </h3>
                  <p className="mt-1 text-ink">
                    {[
                      (reachedTop || parou) && (correct === 0 ? t("Nenhuma certa ainda.", "None correct yet.") : correct === 1 ? t("1 certa.", "1 correct.") : t(`${correct} certas.`, `${correct} correct.`)),
                      deSegunda > 0 && (deSegunda === 1 ? t("Uma na segunda tentativa.", "One on the second try.") : t(`${deSegunda} na segunda tentativa.`, `${deSegunda} on the second try.`)),
                      answered < total && t("O que ficou sem resposta não conta como erro.", "Unanswered questions don't count as mistakes.")
                    ].filter(Boolean).join(" ")}
                  </p>
                </div>

                {mudou.length > 0 && (
                  <div>
                    <h4 className="mb-2 text-sm text-muted">{t("O que mudou na sua montanha", "What changed on your mountain")}</h4>
                    <ul className="parede-mudou">
                      {mudou.map(({ c, de, para }) => (
                        <li key={c.competency_id}>
                          <span className="font-medium text-ink">{c.nome}</span>
                          <Estado estado={estadoDe(kindOf(c))} />
                          <span className="col-span-2 text-sm text-muted">
                            {de === 0 ? t(`Primeira medida: ${para} de 100`, `First measurement: ${para} out of 100`) : t(`De ${de} para ${para}`, `From ${de} to ${para}`)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {mudou.some(({ de, para }) => para < de) && (
                      <p className="mt-2 text-sm text-muted">{t("Errar também conta na nota. Uma prática curta recupera.", "Misses count toward your score too. A short practice brings it back.")}</p>
                    )}
                  </div>
                )}

                {!parou && correct < answered && !mudou.some(({ de, para }) => para < de) && (
                  <p className="text-ink">{t("O tutor pode montar uma prática curta com o que você errou.", "Your tutor can build a short practice around what you missed.")}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {parou && (
                    <button type="button" onClick={continua} className="btn btn-acc">
                      {t("Continuar o quiz", "Keep going")}
                    </button>
                  )}
                  {!parou && correct < answered && onOpenPractice && (
                    <button type="button" onClick={onOpenPractice} className="btn btn-acc">
                      {t("Praticar o que errei", "Practice what I missed")}
                    </button>
                  )}
                  {onSeeMountain && (
                    <button type="button" onClick={onSeeMountain} className={`btn ${parou || (correct < answered && onOpenPractice) ? "btn-gh" : "btn-acc"}`}>
                      {t("Voltar para a matéria", "Back to the course")}
                    </button>
                  )}
                  {!parou && !emRevisao && (
                    <button
                      type="button"
                      onClick={() => {
                        retakeRef.current = true;
                        setReloadKey((k) => k + 1);
                      }}
                      className="btn btn-gh"
                    >
                      {questoes ? t("Responder de novo", "Try again") : t("Refazer o quiz", "Retake the quiz")}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          {/* No fim, se o domínio mudou, a parede dá lugar à montanha inteira: a camada
              treinada cresce do valor antigo ao novo. */}
          {game.fim && mudou.length > 0 && montanha ? (
            <div className="parede-cena">
              <PalcoMaquete
                gira={false}
                descricao={descreveMaquete(montanha, t)}
                cena={{ camadas: montanha.camadas, semente: montanha.id, marca: montanha.camadas.findIndex((c) => c.id === mudou[0].c.competency_id), antes: antesRef.current }}
              />
            </div>
          ) : (
            <ParedeQuiz total={total} altura={correct} escorregoes={game.escorregoes} materiaId={materiaId ?? ovaId} cor={cor ?? corDoModulo(materiaId ?? ovaId, 0, 1)} />
          )}
        </div>
      </div>
      {/* No meio de uma tentativa ele sairia do quiz sem avisar: só aparece antes, depois ou dentro do desafio. */}
      {(challenge || answered === 0 || game.fim) && desafio}

      {/* QF.1: resumo da correção só para leitor de tela. */}
      <p role="status" className="sr-only">{summary}</p>
    </div>
  );
};

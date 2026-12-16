/*
MELHORIA (Migração do OVA para o front novo) — Leitor de OVA NATIVO.

Substitui o leitor legado (iframe + Bootstrap/jQuery, aberto em outra aba) por
uma view React dentro do dashboard, com o design system do app. O conteúdo é
carregado do HTML do OVA ou da API (services/ovaContent.ts) e renderizado com
componentes nativos (OvaBlockView), além de:

  - rastreio de leitura (tempo + scroll) -> POST /progress/ova (espelha ova.js);
  - mídias do banco (vídeo/podcast/atividade) -> VideoPlayer/AudioPlayer;
  - quiz embutido corrigido no servidor (OvaQuiz);
  - painel lateral retrátil do Tutor IA (TutorChat), com o material do OVA como
    contexto.

Plano 6 (B.1): a página do módulo vira um stepper Conteúdo → Atividades → Quiz
(#/modulo/:id/:passo). Cada passo é um painel; o progresso de LEITURA só é medido
no passo Conteúdo — pular direto para o quiz não pode contar como leitura (é a
leitura que libera o quiz no backend).
*/
import { ArrowLeft, ArrowRight, BookOpenText, ClipboardList, ListChecks, Pause, Sparkles, Trophy, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  GamificationAward,
  OvaResource,
  ExternalCourse,
  getExternalCourses,
  getOVAResources,
  registerInteraction,
  saveOVAProgress,
  saveResourceProgress
} from "../../services/api";
import { OvaContent, OvaSection, loadOvaContent, ovaContextText } from "../../services/ovaContent";
import { track } from "../../services/events";
import { saveMediaProgress } from "../../services/mediaProgress";
import { AudioPlayer } from "../players/AudioPlayer";
import { MediaProgress, VideoPlayer } from "../players/VideoPlayer";
import { useToast } from "../ui/Toast";
import { useLanguage, useT } from "../../i18n";
import { useSpeech } from "../../hooks/useSpeech";
import { useCompanionScript } from "../../hooks/useCompanionScript";
import { useTutorChat } from "../../hooks/useTutorChat";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useSectionTracking } from "../../hooks/useSectionTracking";
import { OvaBlockView } from "./OvaBlocks";
import { OvaQuiz } from "./OvaQuiz";
import { TutorChat } from "./TutorChat";
import { StudyCompanion } from "./StudyCompanion";
import { ExternalCourseCard } from "../ExternalCourseCard";
import { ExploradorAvatar } from "../brand/Explorador";
import { RelevoLoader } from "../brand/RelevoLoader";
import { TopoMap } from "../brand/TopoMap";
import { Elev, StatusTag } from "../ui/Relevo";
import { safeGet, safeSet, safeRemove } from "../../services/storage";

const COMPLETED_PERC = 90;
const SYNC_INTERVAL_MS = 15000;
// Página que cabe na viewport (não rola) conta como lida após um tempo mínimo
// de permanência (A6) — sem isso, um OVA curto nunca completava (scroll ficava 0).
const SHORT_PAGE_MIN_SECONDS = 20;
// A.5: tempo de leitura HONESTO. O ticker antes somava 1s/segundo enquanto o
// componente estivesse montado — aba em segundo plano ou aluno ausente contavam
// como leitura (a métrica central superavaliava). Agora um segundo só conta se a
// aba está visível E houve atividade (scroll/mouse/teclado) nos últimos N seg.
const IDLE_LIMIT_SECONDS = 180;

type ModuleStep = "conteudo" | "atividades" | "quiz";

export interface OvaInfo {
  ova_id: number;
  ova_name: string;
  link: string;
  content_source?: string | null;
  subject_nome?: string;
  perc_scrolled?: number;
  completed?: boolean;
}

interface OvaReaderProps {
  ova: OvaInfo;
  studentId?: number;
  // CP.1 (Plano 3): persona do companheiro (vem do perfil) e flag da feature.
  persona?: string;
  companionEnabled?: boolean;
  // Plano 6: passo atual do stepper (vem da URL) e navegação entre passos.
  step?: ModuleStep;
  onStepChange?: (step: ModuleStep) => void;
  onBack?: () => void;
  onOpenPractice?: () => void;
  onTracked?: () => void;
  // Modo pré-visualização (autoria de OVA): usa o conteúdo recebido sem fetch e
  // desliga rastreio, interações, eventos, recursos do banco, quiz, tutor e gamificação.
  preview?: OvaContent;
}

const COMPANION_HIDDEN_KEY = "edubot.companion.hidden";
// EX.3 (Plano 3): rótulo de interação NEUTRO (independente de idioma) para não
// misturar PT/EN na telemetria. O rótulo PT antigo segue reconhecido nos relatórios.
const OVA_ASSISTANT_OPENED = "ova_assistant_opened";

export const OvaReader = ({
  ova,
  studentId = 0,
  persona = "tutor",
  companionEnabled = false,
  step = "conteudo",
  onStepChange = () => undefined,
  onBack,
  onOpenPractice = () => undefined,
  onTracked = () => undefined,
  preview
}: OvaReaderProps) => {
  const isPreview = preview !== undefined;
  const activeCompanion = companionEnabled && !isPreview;
  const activeStep: ModuleStep = isPreview ? "conteudo" : step;
  const trackedOvaId = isPreview ? 0 : ova.ova_id;

  // O efeito de rastreio lê o passo por ref (não reinicia o cronômetro a cada troca).
  const stepRef = useRef<ModuleStep>(activeStep);
  stepRef.current = activeStep;
  // Se o CONTEÚDO rola ou não — medido só no passo Conteúdo, para o painel curto
  // do quiz não ser confundido com "página curta" (que completa por tempo).
  const contentScrollableRef = useRef<boolean | null>(null);
  const [content, setContent] = useState<OvaContent | null>(() => preview ?? null);
  const [error, setError] = useState(false);
  const [resources, setResources] = useState<OvaResource[]>([]);
  const [savingActivities, setSavingActivities] = useState<Set<number>>(() => new Set());
  const [externalCourses, setExternalCourses] = useState<ExternalCourse[]>([]);
  // O assistente já aparece aberto na lateral em telas largas (o aluno conversa
  // sobre o que está lendo sem sair do OVA); em telas pequenas começa recolhido.
  const [showTutor, setShowTutor] = useState(
    () => !isPreview && typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches
  );
  // AC.3 (Plano 4): em telas < lg o painel do tutor é um OVERLAY — vira diálogo
  // modal (foco preso + Esc). Em desktop é um painel lado a lado (sem trap).
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches
  );
  const asideRef = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0);
  // Elemento do artigo — o scroll de leitura é medido POR CONTEÚDO, não pela
  // janela (A6), para não confundir altura de tela com consumo do texto.
  const contentRef = useRef<HTMLDivElement>(null);
  // Fase 2 — leitura por seção. O hook não tem cronômetro próprio: o ticker
  // abaixo (que já filtra aba oculta/ociosidade) é quem credita os segundos.
  const { observeSection, creditSecond, flushSections } = useSectionTracking(trackedOvaId);
  const toast = useToast();
  const t = useT();
  const { lang } = useLanguage();

  // --- Companheiro de estudo (CP.1/CP.2), voz (CP.5) e chat do tutor (CP.4) ---
  // O contexto do tutor (material do OVA) é derivado do conteúdo carregado.
  const tutorContext = useMemo(() => (!isPreview && content ? ovaContextText(content) : ""), [isPreview, content]);
  const { speak, stop, speaking, visemeRef } = useSpeech();
  const [speakingSectionId, setSpeakingSectionId] = useState<string | null>(null);
  const prevSpeakingRef = useRef(false);
  useEffect(() => {
    // Limpa a seção ativa quando a síntese de voz termina naturalmente.
    if (prevSpeakingRef.current && !speaking) {
      setSpeakingSectionId(null);
    }
    prevSpeakingRef.current = speaking;
  }, [speaking]);

  const stopReading = () => {
    stop();
    setSpeakingSectionId(null);
  };
  const companion = useCompanionScript(trackedOvaId);
  // Histórico do chat ELEVADO para cá: fechar/reabrir o painel não perde a conversa.
  const chat = useTutorChat(trackedOvaId, ova.ova_name, tutorContext, persona);
  const [muted, setMuted] = useState(false);
  const [hidden, setHidden] = useState<boolean>(
    () => typeof window !== "undefined" && safeGet("local", COMPANION_HIDDEN_KEY) === "1"
  );
  const hideCompanion = () => { setHidden(true); safeSet("local", COMPANION_HIDDEN_KEY, "1"); };
  const showCompanion = () => { setHidden(false); safeRemove("local", COMPANION_HIDDEN_KEY); };

  // AC.3: acompanha a quebra lg (overlay ↔ painel lado a lado).
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // AC.3: no mobile (overlay) o painel do tutor é modal — foco preso + Esc fecha
  // e devolve o foco ao botão que o abriu.
  useFocusTrap(asideRef, { active: !isPreview && showTutor && !isDesktop, onEscape: () => setShowTutor(false) });

  // Abre o tutor com uma pergunta pré-preenchida (Explique esta seção / ajuda no
  // quiz). Reaproveita o MESMO chat — nenhum endpoint novo.
  const askTutor = (question: string) => {
    if (isPreview) return;
    setShowTutor(true);
    void chat.ask(question);
  };

  // CP.5 — lê uma seção em voz alta, na voz da persona (a boca do avatar anima).
  const readSection = (section: OvaSection) => {
    const blockTexts = section.blocks.flatMap((b): string[] => {
      if (b.kind === "paragraph" || b.kind === "callout") return [b.text];
      if (b.kind === "list") return b.items;
      return [];
    });
    const parts = [section.heading || "", ...blockTexts].filter(Boolean);
    const texto = parts.join(". ").slice(0, 2500);
    if (!texto) return;
    if (!isPreview) {
      track("played", "ova_section", ova.ova_id, { kind: "tts", secao: section.heading });
    }
    stop();
    prevSpeakingRef.current = false;
    setSpeakingSectionId(section.id);
    void speak(texto, lang, persona);
  };

  const listenCompanion = () => {
    if (isPreview || !companion.line) return;
    setSpeakingSectionId(null);
    companion.listened();
    void speak(companion.line.text, lang, persona);
  };

  // CP.3 — o companheiro reage à correção do quiz (comemora / oferece ajuda).
  const onQuizGraded = ({ correct, gamification }: { correct: boolean; gamification: GamificationAward | null }) => {
    if (!activeCompanion) return;
    if (correct) {
      const novas = gamification?.achievements ?? [];
      if (novas.length > 0) {
        companion.say({
          trigger: "achievement", kind: "celebrating",
          text: t("🏆 Você desbloqueou uma conquista!", "🏆 You unlocked an achievement!"),
        });
      } else {
        const xp = gamification?.xp_awarded ?? 0;
        companion.say({
          trigger: "quiz_ok", kind: "celebrating",
          text: xp > 0
            ? t(`Boa! +${xp} XP 🎉`, `Nice! +${xp} XP 🎉`)
            : t("Boa, resposta certa! 🎉", "Nice, correct answer! 🎉"),
        });
      }
    } else {
      companion.say({
        trigger: "quiz_wrong",
        text: t("Quase! Quer que eu te explique essa parte?", "Almost! Want me to explain this part?"),
        action: {
          label: t("Explicar", "Explain"),
          run: () => askTutor(t(
            "Errei uma questão do quiz. Pode explicar de novo os pontos principais deste conteúdo?",
            "I got a quiz question wrong. Can you re-explain the main points of this content?"
          )),
        },
      });
    }
  };

  // Carrega o conteúdo do OVA (API ou HTML -> modelo estruturado) e os recursos de mídia
  useEffect(() => {
    if (preview !== undefined) {
      setContent(preview);
      setError(false);
      setResources([]);
      setExternalCourses([]);
      return;
    }
    let active = true;
    stop();
    setSpeakingSectionId(null);
    setSavingActivities(new Set());
    setContent(null);
    setError(false);
    loadOvaContent(ova, lang)
      .then((data) => active && setContent(data))
      .catch(() => active && setError(true));
    getOVAResources(ova.ova_id)
      .then((data) => active && setResources(data))
      .catch(() => active && setResources([]));
    getExternalCourses()
      .then((data) => active && setExternalCourses(data))
      .catch(() => active && setExternalCourses([]));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, ova.ova_id, ova.link, ova.ova_name, ova.content_source, lang]);

  // Registra a abertura do OVA como interação (A2). O cálculo de dias_sem_acesso
  // deriva do MAX(interaction_date), mas antes só era alimentado ao abrir o
  // assistente / clicar em carrossel/acordeão — abrir o OVA (ação central do
  // estudo) não gerava sinal. Agora toda sessão de leitura marca presença.
  useEffect(() => {
    if (isPreview) return;
    registerInteraction(ova.ova_id, "ova_opened").catch(() => undefined);
    // D.1: mesmo sinal no schema unificado de eventos (verbo `opened`). Convive
    // com `interactions` até a aposentadoria (migration futura).
    track("opened", "ova", ova.ova_id);
  }, [isPreview, ova.ova_id]);

  // Rastreio de leitura (A1/A6/B3).
  //   - Tempo por DELTA: acumula os segundos não sincronizados e os envia como
  //     `seconds_delta`; o servidor SOMA (antes mandava o absoluto e o backend
  //     fazia max(), então dias distintos não somavam).
  //   - Scroll POR CONTEÚDO: mede o avanço dentro do artigo, não da janela.
  //   - Página curta (não rola): completa por tempo mínimo de permanência.
  //   - Flush final com keepalive no unload para não perder os últimos segundos.
  useEffect(() => {
    if (isPreview) return;
    const unsyncedRef = { current: 0 };   // segundos ainda não enviados (delta)
    const sessionSecondsRef = { current: 0 }; // segundos desta sessão (p/ página curta)
    const maxScrollRef = { current: 0 };
    // A.5: marca a última atividade do aluno (agora); o ticker só conta se a
    // permanência foi recente e a aba está visível.
    const lastActivityRef = { current: Date.now() };
    // Fase 2 (§2.3): janelas de ociosidade viram eventos, para o professor
    // distinguir "ficou 40 min na página" de "leu 40 min".
    const idleRef = { current: false };
    const markActivity = () => {
      // Voltou a interagir depois de um período ocioso: fecha a janela de idle.
      if (idleRef.current) {
        idleRef.current = false;
        track("idle_end", "session", null, {
          ova_id: ova.ova_id,
          idle_seconds: Math.round((Date.now() - lastActivityRef.current) / 1000)
        });
      }
      lastActivityRef.current = Date.now();
    };

    const contentScrollable = () => {
      const el = contentRef.current;
      const h = el ? el.scrollHeight : document.documentElement.scrollHeight;
      return h > window.innerHeight + 8;
    };

    const readingPerc = () => {
      const el = contentRef.current;
      if (!el) return 0;
      const total = el.scrollHeight;
      if (total <= 0) return 0;
      const seen = window.scrollY + window.innerHeight - el.offsetTop;
      return Math.max(0, Math.min(100, Math.round((seen / total) * 100)));
    };

    const bumpProgress = (perc: number) => {
      if (perc > maxScrollRef.current) {
        maxScrollRef.current = perc;
        setProgress(perc);
      }
    };

    const isCompleted = () =>
      contentScrollableRef.current !== false
        ? maxScrollRef.current >= COMPLETED_PERC
        : sessionSecondsRef.current >= SHORT_PAGE_MIN_SECONDS;

    const persist = (refreshProfile: boolean, keepalive = false) => {
      // Fase 2: as seções viajam no MESMO momento de sync do OVA (mesma janela
      // de 15 s / pagehide) — nenhum canal ou cadência nova.
      flushSections(keepalive);
      const delta = unsyncedRef.current;
      unsyncedRef.current = 0;
      saveOVAProgress(
        {
          ova_id: ova.ova_id,
          seconds_delta: delta,
          perc_scrolled: maxScrollRef.current,
          completed: isCompleted()
        },
        { keepalive }
      )
        .then(() => refreshProfile && onTracked())
        // Se falhar (e não for o flush final), devolve o delta para reenviar depois
        .catch(() => {
          if (!keepalive) unsyncedRef.current += delta;
        });
    };

    const onScroll = () => {
      markActivity();
      // Plano 6: só o passo Conteúdo mede leitura.
      if (stepRef.current !== "conteudo") return;
      contentScrollableRef.current = contentScrollable();
      if (contentScrollableRef.current) bumpProgress(readingPerc());
    };

    const ticker = window.setInterval(() => {
      // A.5: só conta o segundo se a aba está visível E o aluno esteve ativo
      // recentemente (não conta aba em background nem ausência prolongada).
      const hiddenTab = document.visibilityState === "hidden";
      const idle = (Date.now() - lastActivityRef.current) / 1000 > IDLE_LIMIT_SECONDS;
      if (idle && !idleRef.current) {
        idleRef.current = true;
        track("idle_start", "session", null, { ova_id: ova.ova_id });
      }
      if (hiddenTab || idle) return;
      sessionSecondsRef.current += 1;
      unsyncedRef.current += 1;
      // Fase 2: o MESMO segundo (já filtrado) é creditado à seção visível.
      creditSecond();
      // Em página curta o progresso é por tempo (não há scroll a medir)
      if (stepRef.current === "conteudo" && !contentScrollable()) {
        contentScrollableRef.current = false;
        bumpProgress(Math.min(100, Math.round((sessionSecondsRef.current / SHORT_PAGE_MIN_SECONDS) * 100)));
      }
    }, 1000);
    const syncer = window.setInterval(() => persist(false), SYNC_INTERVAL_MS);
    const onPageHide = () => persist(false, true);
    // A.5: ao voltar a ficar visível, considera atividade e faz flush; ao ocultar,
    // sincroniza o que já foi lido (não perde delta ao trocar de aba).
    const onVisibility = () => {
      if (document.visibilityState === "visible") markActivity();
      else persist(false);
    };
    const activityEvents = ["mousemove", "keydown", "pointerdown"];
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    activityEvents.forEach((ev) => window.addEventListener(ev, markActivity, { passive: true }));
    onScroll();

    return () => {
      window.clearInterval(ticker);
      window.clearInterval(syncer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      activityEvents.forEach((ev) => window.removeEventListener(ev, markActivity));
      persist(true, true);
    };
  }, [isPreview, ova.ova_id, onTracked, creditSecond, flushSections]);

  // CP.2 — saudação ao abrir o módulo (retomada se já havia progresso salvo).
  useEffect(() => {
    if (!activeCompanion) return;
    const perc = ova.perc_scrolled ?? 0;
    const text = perc > 5 && !ova.completed
      ? t(`Bem-vindo de volta! Você parou em ${perc}% — vamos continuar? 😊`,
          `Welcome back! You left off at ${perc}% — shall we continue? 😊`)
      : t(`Vamos estudar "${ova.ova_name}" juntos! Eu fico por aqui se precisar. 😊`,
          `Let's study "${ova.ova_name}" together! I'm right here if you need me. 😊`);
    companion.say({ trigger: "open", text, spontaneous: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanion, ova.ova_id]);

  // CP.2 — marcos de leitura (50% e conclusão), derivados do progresso já medido.
  useEffect(() => {
    if (!activeCompanion) return;
    if (progress >= COMPLETED_PERC) {
      companion.say({
        trigger: "done", spontaneous: true,
        text: t("Leitura concluída! Que tal testar no quiz? 💪",
                "Reading complete! Ready to try the quiz? 💪"),
        action: { label: t("Ir para o quiz", "Go to the quiz"), run: () => onStepChange("quiz") },
      });
    } else if (progress >= 50) {
      companion.say({
        trigger: "half", spontaneous: true,
        text: t("Metade do caminho! O que vem agora costuma cair no quiz… 👀",
                "Halfway there! What comes next often shows up in the quiz… 👀"),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanion, progress]);

  const logInteraction = (label: string) => {
    if (isPreview) return;
    registerInteraction(ova.ova_id, label).catch(() => undefined);
  };

  const trackMedia = (resource: OvaResource) => (state: MediaProgress) => {
    if (isPreview) return;
    saveMediaProgress(resource.resource_id, state)
      .then(onTracked)
      .catch(() => toast.error(t("Não foi possível salvar seu progresso na mídia.", "Couldn't save your media progress.")));
  };

  const completeActivity = (resource: OvaResource) => {
    if (isPreview || savingActivities.has(resource.resource_id)) return;
    setSavingActivities((prev) => new Set(prev).add(resource.resource_id));
    saveResourceProgress({ resource_id: resource.resource_id, perc_consumed: 100, completed: true })
      .then(() => {
        setResources((current) =>
          current.map((item) =>
            item.resource_id === resource.resource_id ? { ...item, completed: true } : item
          )
        );
        onTracked();
        toast.success(t("Atividade marcada como concluída!", "Activity marked as completed!"));
      })
      .catch(() => toast.error(t("Não foi possível concluir a atividade.", "Couldn't complete the activity.")))
      .finally(() => {
        setSavingActivities((prev) => {
          const next = new Set(prev);
          next.delete(resource.resource_id);
          return next;
        });
      });
  };

  const videoResources = isPreview ? [] : resources.filter((r) => r.resource_type === "video");
  const podcastResources = isPreview ? [] : resources.filter((r) => r.resource_type === "podcast");
  const activityResources = isPreview ? [] : resources.filter((r) => r.resource_type === "atividade");
  // Plano 6: curso externo com certificado (Cisco) entra no passo Atividades.
  const moduleCourses = isPreview ? [] : externalCourses.filter((c) => c.ova_id === ova.ova_id);
  const hasMedia = videoResources.length + podcastResources.length > 0;
  const activitiesDone = activityResources.filter((r) => r.completed).length;
  // O progresso da sessão começa em 0; para o aluno, vale o maior entre o já salvo e o desta sessão.
  const shownProgress = Math.max(progress, ova.completed ? 100 : ova.perc_scrolled ?? 0);

  // Plano 6: os 3 passos do módulo. "Atividades" some quando o módulo não tem.
  const steps: { id: ModuleStep; label: string; detail: string; icon: typeof BookOpenText }[] = [
    { id: "conteudo", label: t("Conteúdo", "Content"), detail: t(`${shownProgress}% lido`, `${shownProgress}% read`), icon: BookOpenText },
    ...(activityResources.length + moduleCourses.length > 0
      ? [{
          id: "atividades" as ModuleStep,
          label: t("Atividades", "Activities"),
          detail: `${activitiesDone + moduleCourses.filter((c) => c.certificado.status === "aprovado").length}/${activityResources.length + moduleCourses.length}`,
          icon: ClipboardList
        }]
      : []),
    { id: "quiz", label: t("Quiz", "Quiz"), detail: t("teste o que aprendeu", "check what you learned"), icon: Trophy }
  ];
  // Passo pedido que não existe neste módulo (ex.: #/modulo/7/atividades sem atividades):
  // findIndex dava -1 e o "Próximo" voltava para Conteúdo.
  const stepIndex = steps.findIndex((s) => s.id === activeStep);
  // Em "atividades" sem atividades, o caminho natural é seguir para o Quiz.
  // Na pré-visualização do professor não há passos.
  const nextStep = isPreview
    ? undefined
    : stepIndex >= 0 ? steps[stepIndex + 1] : steps.find((s) => s.id === "quiz");

  return (
    <div className="flex gap-6">
      {/* Folga no fim: o companheiro flutua no canto inferior e cobria o "Verificar
          respostas" e o "Próximo" no fim da página. */}
      <div ref={contentRef} className={`min-w-0 flex-1 ${activeCompanion && !hidden ? "pb-44" : ""}`}>
        {isPreview && (
          <div role="status" className="mb-6 flex flex-wrap items-center gap-2 border-l-2 border-trail py-2 pl-4 text-[14px] text-ink">
            <BookOpenText size={16} aria-hidden="true" className="shrink-0 text-trail-text" />
            <span className="font-semibold">{t("Pré-visualização", "Preview")}</span>
            <span className="text-muted">
              {t(
                "— rastreio de leitura, quiz e tutor estão desativados neste modo.",
                "— reading tracking, quiz, and tutor are disabled in this mode."
              )}
            </span>
          </div>
        )}

        {/* Cabeçalho da página do OVA: voltar, título, progresso e Tutor IA */}
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            {onBack && (
              <button
                onClick={onBack}
                className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded border border-line-strong text-ink transition-colors duration-rapido hover:bg-surface-2"
                aria-label={t("Voltar para a matéria", "Back to the course")}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <p className="k">{ova.subject_nome ?? t("Módulo", "Module")}</p>
              <h1 className="mt-1.5 text-[32px] font-bold leading-[1.05] tracking-[-0.04em] text-ink">{ova.ova_name || content?.title}</h1>
            </div>
          </div>
          {!isPreview && (
            <button
              onClick={() => {
                setShowTutor((value) => !value);
                if (!showTutor) logInteraction(OVA_ASSISTANT_OPENED);
              }}
              className={`btn ${showTutor ? "btn-gh" : "btn-pri"}`}
            >
              <ExploradorAvatar size={24} estado={showTutor ? "ouvindo" : "explicando"} />
              {showTutor ? t("Fechar o chat", "Close chat") : t("Perguntar ao tutor", "Ask the tutor")}
            </button>
          )}
        </div>

        {!isPreview && (
          <>
            {/* Régua de leitura (QF.2: perceptível por leitor de tela — é ela que
                destrava o quiz). Relevo: o avanço sobe em Trilha. */}
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={shownProgress}
              aria-label={t("Progresso de leitura", "Reading progress")}
              className="mb-6"
            >
              <div className="mb-1.5 flex justify-between">
                <span className="k k-muted">{t("Leitura", "Reading")}</span>
                <span className="num text-[12px] text-ink">{shownProgress}%</span>
              </div>
              <Elev value={shownProgress} small meta={shownProgress >= 100} />
            </div>

            {/* Plano 6 (B.1): stepper do módulo — cada passo tem URL própria. Relevo:
                abas em linha com o passo ativo marcado pela base em Trilha. */}
            <nav aria-label={t("Passos do módulo", "Module steps")} className="mb-8 border-b border-line">
              <ol className="grid gap-0 sm:grid-flow-col sm:auto-cols-fr">
                {steps.map((item, index) => {
                  const Icon = item.icon;
                  const active = item.id === activeStep;
                  return (
                    <li key={item.id}>
                      <button
                        onClick={() => onStepChange(item.id)}
                        aria-current={active ? "step" : undefined}
                        className={`relative flex w-full items-center gap-3 px-1 py-3 text-left transition-colors duration-rapido sm:px-3 ${
                          active ? "text-ink" : "text-muted hover:text-ink"
                        }`}
                      >
                        <span className={`num flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold ${
                          active ? "border-ink bg-ink text-on-ink" : "border-line-strong text-muted"
                        }`}>
                          {index + 1}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 font-semibold">
                            <Icon size={15} aria-hidden="true" /> {item.label}
                          </span>
                          <span className="num block text-[11.5px] text-muted">{item.detail}</span>
                        </span>
                        {active && <span className="absolute inset-x-0 -bottom-px h-[2px] bg-trail" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
          </>
        )}

        {error && activeStep === "conteudo" && (
          <div className="border-l-2 border-trail py-2 pl-4 text-trail-text">
            {t("Não foi possível carregar o conteúdo deste módulo.", "Couldn't load this module's content.")}
          </div>
        )}

        {!content && !error && activeStep === "conteudo" && (
          <div className="flex min-h-[40vh] items-center justify-center">
            <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
          </div>
        )}

        {content && activeStep === "conteudo" && (
          <div className="space-y-6">
            {content.generated_with_ai && (
              <p className="flex items-center gap-1.5 text-sm text-muted">
                <Sparkles size={14} aria-hidden="true" />
                {content.reviewed_by
                  ? t(`Conteúdo gerado com IA e revisado por ${content.reviewed_by}.`,
                      `AI-generated content, reviewed by ${content.reviewed_by}.`)
                  : t("Conteúdo gerado com IA e revisado pelo professor.",
                      "AI-generated content, reviewed by the instructor.")}
              </p>
            )}
            {/* Hero / introdução — Relevo: Folha com curvas de nível, sem gradiente. */}
            {content.intro && (
              <section className="card relative overflow-hidden p-8">
                <TopoMap variant="faixa" className="opacity-60" />
                <div className="relative max-w-[720px]">
                  {content.heroLabel && <span className="k">{content.heroLabel}</span>}
                  <p className="mt-3 text-[19px] leading-[1.55] tracking-[-0.01em] text-ink">{content.intro}</p>
                </div>
              </section>
            )}

            {/* Seções do conteúdo */}
            {content.sections.map((section, sectionIndex) => (
              <section
                key={section.id}
                // Fase 2: o observer usa este nó para saber quando a seção está
                // sendo lida de fato (metade visível por pelo menos 1 s).
                ref={isPreview ? undefined : observeSection(section.id, sectionIndex)}
                className="card p-7 md:p-9"
              >
                {(section.heading || activeCompanion) && (
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                    {section.heading
                      ? <h2 className="h-sec text-ink">{section.heading}</h2>
                      : <span />}
                    {activeCompanion && (() => {
                      const isReadingSection = speakingSectionId === section.id;
                      const listenAria = section.heading
                        ? isReadingSection
                          ? t(`Parar leitura de ${section.heading}`, `Stop reading ${section.heading}`)
                          : t(`Ouvir ${section.heading}`, `Listen to ${section.heading}`)
                        : isReadingSection
                          ? t("Parar leitura desta seção", "Stop reading this section")
                          : t("Ouvir esta seção", "Listen to this section");
                      const explainAria = section.heading
                        ? t(`Explicar ${section.heading}`, `Explain ${section.heading}`)
                        : t("Explicar esta seção", "Explain this section");
                      return (
                        <div className="flex shrink-0 gap-2">
                          <button
                            onClick={() => (isReadingSection ? stopReading() : readSection(section))}
                            className="chip"
                            aria-label={listenAria}
                            title={listenAria}
                          >
                            {isReadingSection ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                            {isReadingSection ? t("Parar", "Stop") : t("Ouvir", "Listen")}
                          </button>
                          <button
                            onClick={() => {
                              track("companion_explain", "ova", ova.ova_id, { secao: section.heading });
                              askTutor(t(
                                `Explique a seção "${section.heading ?? "atual"}" com outras palavras.`,
                                `Explain the "${section.heading ?? "current"}" section in other words.`
                              ));
                            }}
                            className="chip"
                            aria-label={explainAria}
                            title={explainAria}
                          >
                            <Sparkles size={14} aria-hidden="true" /> {t("Explicar", "Explain")}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}
                <div className="space-y-5">
                  {section.blocks.map((block, index) => (
                    <OvaBlockView
                      key={index}
                      block={block}
                      onInteract={isPreview ? undefined : logInteraction}
                    />
                  ))}
                </div>
              </section>
            ))}

            {/* Vídeos e áudios (mídias do banco) — fazem parte do conteúdo */}
            {hasMedia && (
              <section className="card p-7 md:p-9">
                <h2 className="h-sec mb-5 border-b border-line pb-3 text-ink">
                  {t("Vídeos e áudios", "Videos & audio")}
                </h2>
                <div className="space-y-5">
                  {videoResources.map((resource) => (
                    <VideoPlayer
                      key={resource.resource_id}
                      url={resource.resource_url}
                      mediaType={resource.media_type}
                      title={resource.resource_title}
                      resourceId={resource.resource_id}
                      initialCoverageBitmap={resource.coverage_bitmap}
                      initialCoveragePerc={resource.coverage_perc}
                      initialPositionSeconds={resource.last_position_seconds}
                      onProgress={trackMedia(resource)}
                    />
                  ))}
                  {podcastResources.map((resource) => (
                    <AudioPlayer
                      key={resource.resource_id}
                      url={resource.resource_url}
                      title={resource.resource_title}
                      durationSeconds={resource.duration_seconds}
                      initialSeconds={resource.seconds_consumed}
                      resourceId={resource.resource_id}
                      onProgress={trackMedia(resource)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Passo 2 — atividades do módulo */}
        {!isPreview && activeStep === "atividades" && (
          <section className="card space-y-4 p-7 md:p-9">
            <h2 className="h-sec border-b border-line pb-3 text-ink">{t("Atividades", "Activities")}</h2>
            <p className="text-muted">
              {t("Coloque em prática o que você leu. Marque cada atividade quando terminar.",
                 "Put what you read into practice. Mark each activity when you're done.")}
            </p>
            {activityResources.map((resource) => (
              <div
                key={resource.resource_id}
                className="flex flex-wrap items-center justify-between gap-4 rounded border border-line bg-bg p-4"
              >
                <div className="flex items-center gap-3">
                  <ListChecks className="text-muted" size={20} aria-hidden="true" />
                  <div className="font-semibold text-ink">{resource.resource_title}</div>
                </div>
                {resource.completed ? (
                  <StatusTag kind="ok">{t("Concluída", "Done")}</StatusTag>
                ) : (
                  <button
                    onClick={() => completeActivity(resource)}
                    disabled={savingActivities.has(resource.resource_id)}
                    className="btn btn-gh btn-sm"
                  >
                    {t("Marcar como concluída", "Mark as done")}
                  </button>
                )}
              </div>
            ))}
            {moduleCourses.map((course) => (
              <ExternalCourseCard key={course.resource_id} course={course} onApproved={onTracked} />
            ))}
          </section>
        )}

        {/* Passo 3 — quiz do módulo (com o modo desafio que morava na aba Quiz) */}
        {!isPreview && activeStep === "quiz" && (
          <section className="card p-7 md:p-9">
            <h2 className="h-sec mb-5 border-b border-line pb-3 text-ink">{t("Teste seus conhecimentos", "Test your knowledge")}</h2>
            <OvaQuiz
              ovaId={ova.ova_id}
              studentId={studentId}
              onTracked={onTracked}
              onGraded={onQuizGraded}
              onGoToContent={() => onStepChange("conteudo")}
              onOpenPractice={onOpenPractice}
            />
          </section>
        )}

        {/* Próximo passo — o aluno não precisa voltar ao topo para avançar */}
        {/* Fora do Conteúdo, o "Próximo" não depende do HTML do OVA ter carregado. */}
        {nextStep && (content || activeStep !== "conteudo") && (
          <div className="mt-6 flex justify-end">
            <button
              onClick={() => onStepChange(nextStep.id)}
              className="btn btn-pri"
            >
              {t(`Próximo: ${nextStep.label}`, `Next: ${nextStep.label}`)}
              <ArrowRight size={18} className="arw" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Aba lateral fixa: quando o assistente está recolhido, fica sempre
          visível na lateral para o aluno reabrir e conversar sobre a leitura */}
      {!isPreview && !showTutor && (
        <button
          onClick={() => {
            setShowTutor(true);
            logInteraction(OVA_ASSISTANT_OPENED);
          }}
          className="fixed right-0 top-1/2 z-30 flex -translate-y-1/2 items-center gap-2 rounded-l border border-r-0 border-ink bg-ink py-4 pl-2.5 pr-2 text-sm font-semibold text-on-ink shadow-soft transition-colors duration-rapido hover:bg-ink/85 [writing-mode:vertical-rl]"
          aria-label={t("Perguntar ao tutor", "Ask the tutor")}
        >
          <Sparkles size={18} className="rotate-90" aria-hidden="true" />
          {t("Perguntar", "Ask")}
        </button>
      )}

      {/* Painel lateral retrátil do assistente do conteúdo */}
      {!isPreview && showTutor && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/40 lg:hidden"
            onClick={() => setShowTutor(false)}
            aria-hidden
          />
          <aside
            ref={asideRef}
            role={isDesktop ? undefined : "dialog"}
            aria-modal={isDesktop ? undefined : true}
            aria-label={isDesktop ? undefined : t("Chat do tutor", "Tutor chat")}
            className="fixed inset-y-0 right-0 z-40 w-full max-w-[420px] p-4 lg:static lg:z-auto lg:w-[380px] lg:shrink-0 lg:p-0"
          >
            <div className="h-full lg:sticky lg:top-24 lg:h-[calc(100vh-7rem)]">
              <TutorChat
                ovaName={ova.ova_name}
                personaId={persona}
                messages={chat.messages}
                loading={chat.loading}
                onAsk={chat.ask}
                onClose={() => setShowTutor(false)}
              />
            </div>
          </aside>
        </>
      )}

      {/* CP.1 — companheiro de estudo flutuante (canto inferior-esquerdo). */}
      {activeCompanion && (
        <StudyCompanion
          personaId={persona}
          line={companion.line}
          speaking={speaking}
          visemeRef={visemeRef}
          muted={muted}
          hidden={hidden}
          onListen={listenCompanion}
          onStop={stopReading}
          onToggleMute={() => {
            // Silenciar também corta a fala que já está tocando.
            if (!muted) stopReading();
            setMuted((m) => !m);
          }}
          onDismiss={companion.dismiss}
          onExpire={companion.expire}
          onHide={hideCompanion}
          onShow={showCompanion}
          onOpenTutor={() => setShowTutor(true)}
        />
      )}
    </div>
  );
};

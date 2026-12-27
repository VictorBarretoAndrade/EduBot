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
import { ArrowRight, MessageCircleQuestion, Pause, Volume2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CompetencyState,
  OvaResource,
  OvaState,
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
import { useMedia } from "../../hooks/useMedia";
import { useSectionTracking } from "../../hooks/useSectionTracking";
import { OvaBlockView } from "./OvaBlocks";
import { OvaQuiz } from "./OvaQuiz";
import { TutorChat } from "./TutorChat";
import { ExploradorAvatar } from "../brand/Explorador";
import { StudyCompanion } from "./StudyCompanion";
import { ExternalCourseCard } from "../ExternalCourseCard";
import { RelevoLoader } from "../brand/RelevoLoader";
import { Marca } from "../ui/Relevo";
import { TrechoModulo, type PassoDoModulo } from "../trilha/TrechoModulo";
import { corDoModulo, type Etapa } from "../trilha/modelo";
import { nomeDaEtapa, situacaoDaEtapa } from "../trilha/textos";
import { Voltar } from "../ui/Voltar";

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
  subject_id?: number;
  subject_nome?: string;
  perc_scrolled?: number;
  completed?: boolean;
  quiz?: OvaState["quiz"];
}

interface OvaReaderProps {
  ova: OvaInfo;
  studentId?: number;
  /** Domínio nas competências desta matéria (o fim do quiz mostra o que mudou). */
  competencias?: CompetencyState[];
  // CP.1 (Plano 3): persona do companheiro (vem do perfil) e flag da feature.
  persona?: string;
  companionEnabled?: boolean;
  // Plano 6: passo atual do stepper (vem da URL) e navegação entre passos.
  step?: ModuleStep;
  /** Qual módulo da matéria é este: a cor da trilha é a mesma da montanha. */
  lugar?: { k: number; total: number };
  /** Competências a revisar no quiz (vem da URL). */
  revisao?: string;
  onStepChange?: (step: ModuleStep) => void;
  onBack?: () => void;
  onOpenPractice?: () => void;
  onTracked?: () => void;
  // Modo pré-visualização (autoria de OVA): usa o conteúdo recebido sem fetch e
  // desliga rastreio, interações, eventos, recursos do banco, quiz, tutor e gamificação.
  preview?: OvaContent;
}

// EX.3 (Plano 3): rótulo de interação NEUTRO (independente de idioma) para não
// misturar PT/EN na telemetria. O rótulo PT antigo segue reconhecido nos relatórios.
const OVA_ASSISTANT_OPENED = "ova_assistant_opened";

export const OvaReader = ({
  ova,
  studentId = 0,
  competencias,
  persona = "tutor",
  companionEnabled = false,
  step = "conteudo",
  lugar = { k: 0, total: 1 },
  revisao,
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
  const [tentativa, setTentativa] = useState(0);
  const [resources, setResources] = useState<OvaResource[]>([]);
  const [savingActivities, setSavingActivities] = useState<Set<number>>(() => new Set());
  const [externalCourses, setExternalCourses] = useState<ExternalCourse[]>([]);
  // O assistente já aparece aberto na lateral em telas largas (o aluno conversa
  // sobre o que está lendo sem sair do OVA); em telas pequenas começa recolhido.
  const [showTutor, setShowTutor] = useState(
    () => !isPreview && typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches
  );
  // AC.3 (Plano 4): em telas < xl o painel do tutor é um OVERLAY — vira diálogo
  // modal (foco preso + Esc). Em desktop é um painel lado a lado (sem trap).
  const isDesktop = useMedia("(min-width: 1280px)");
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
  const { speak, stop, speaking } = useSpeech();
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
  // AC.3: acompanha a quebra xl (overlay ↔ painel lado a lado).
  // AC.3: no mobile (overlay) o painel do tutor é modal — foco preso + Esc fecha
  // e devolve o foco ao botão que o abriu.
  // O botão que abre o tutor sai da tela enquanto o chat está aberto: ao fechar, o foco volta a ele.
  const fechaTutor = useCallback(() => {
    setShowTutor(false);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) document.querySelector<HTMLElement>(".tutor-botao")?.focus({ preventScroll: true });
      })
    );
  }, []);
  useFocusTrap(asideRef, { active: !isPreview && showTutor && !isDesktop, onEscape: fechaTutor });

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

  // No quiz quem fala é a parede (certo, errado, XP, pedir explicação): o companheiro sai
  // de cena, porque o balão dele cobria as alternativas, e o chat começa recolhido para a
  // parede ter largura. Ao sair do quiz, o chat volta como estava.
  const chatAntesDoQuiz = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    if (isPreview) return;
    if (activeStep === "quiz") {
      if (chatAntesDoQuiz.current === null) chatAntesDoQuiz.current = showTutor;
      setShowTutor(false);
      stopReading();
    } else if (chatAntesDoQuiz.current !== null) {
      setShowTutor(chatAntesDoQuiz.current);
      chatAntesDoQuiz.current = null;
    }
    // Só a troca de passo decide: abrir o chat durante o quiz continua valendo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep, isPreview]);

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
  }, [preview, ova.ova_id, ova.link, ova.ova_name, ova.content_source, lang, tentativa]);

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

  // CP.2: a única fala espontânea é o fim da leitura. Ela aparece junto do botão do próximo
  // passo, no fim do texto: num balão flutuante, cobria a leitura no celular.
  const terminouAgora = progress >= COMPLETED_PERC;
  useEffect(() => {
    if (!activeCompanion || !terminouAgora || activeStep !== "conteudo") return;
    companion.say({
      trigger: "done",
      spontaneous: true,
      text: t("Leitura concluída. Quer testar o que ficou no quiz?", "You finished the reading. Want to see what stuck in the quiz?")
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanion, terminouAgora, activeStep]);

  const logInteraction = (label: string) => {
    if (isPreview) return;
    registerInteraction(ova.ova_id, label).catch(() => undefined);
  };

  const trackMedia = (resource: OvaResource) => (state: MediaProgress) => {
    if (isPreview) return;
    saveMediaProgress(resource.resource_id, state)
      .then(onTracked)
      .catch(() => toast.error(t("Não deu para salvar até onde você viu.", "Couldn't save how far you got.")));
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
        toast.success(t("Atividade feita.", "Activity done."));
      })
      .catch(() => toast.error(t("Não deu para salvar a atividade. Tente de novo.", "Couldn't save the activity. Try again.")))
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

  // Plano 6: os passos do módulo, com as mesmas regras da montanha (trilha/modelo.ts).
  // "Atividades" some quando o módulo não tem. Aqui valem os números da sessão.
  const totalAtividades = activityResources.length + moduleCourses.length;
  const feitas = activitiesDone + moduleCourses.filter((c) => c.certificado.status === "aprovado").length;
  const etapas: Etapa[] = [
    { tipo: "leitura", p: shownProgress >= COMPLETED_PERC ? 1 : shownProgress / 100, href: "" },
    ...(totalAtividades ? [{ tipo: "atividades" as const, p: feitas / totalAtividades, href: "", feitas, total: totalAtividades }] : []),
    { tipo: "quiz", p: (ova.quiz?.acertos ?? 0) > 0 ? 1 : 0, href: "", travado: ova.quiz ? !ova.quiz.liberado && shownProgress < ova.quiz.leitura_minima : false, minimo: ova.quiz?.leitura_minima }
  ];
  const passos: PassoDoModulo[] = etapas.map((e) => ({ tipo: e.tipo, p: e.p, nome: nomeDaEtapa(e.tipo, t), situacao: situacaoDaEtapa(e, t) }));
  const idDoPasso = (tipo: Etapa["tipo"]): ModuleStep => (tipo === "leitura" ? "conteudo" : tipo);
  // Passo pedido que não existe neste módulo (#/modulo/7/atividades sem atividades): o
  // caminho natural é seguir para o quiz. Na pré-visualização do professor não há passos.
  const stepIndex = etapas.findIndex((e) => idDoPasso(e.tipo) === activeStep);
  const nextStep = isPreview ? undefined : stepIndex >= 0 ? etapas[stepIndex + 1] : etapas[etapas.length - 1];

  // Volta ao ponto da última leitura (só faz sentido com texto que rola).
  const parou = ova.completed ? 0 : ova.perc_scrolled ?? 0;
  // O ponto salvo fica no pé da tela: passar dele contaria como lido o que não foi lido.
  const alturaDoPonto = (el: HTMLElement) => el.offsetTop + (el.scrollHeight * parou) / 100 - window.innerHeight;
  const voltarAoPonto = () => {
    const el = contentRef.current;
    if (!el) return;
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: Math.max(0, alturaDoPonto(el)), behavior: calmo ? "auto" : "smooth" });
  };

  // A mesma linha laranja da trilha, na margem do texto: até onde a leitura foi contada.
  const folhaRef = useRef<HTMLElement>(null);
  const [lido, setLido] = useState(0);
  // Em tela grande o ponto pode já estar visível: aí o botão não teria para onde rolar.
  const [temParaOnde, setTemParaOnde] = useState(false);
  useLayoutEffect(() => {
    const el = contentRef.current;
    const folha = folhaRef.current;
    if (!el || !folha || isPreview) return;
    const mede = () => {
      const antes = folha.getBoundingClientRect().top - el.getBoundingClientRect().top;
      setLido(Math.round(Math.max(0, Math.min(folha.clientHeight, (el.scrollHeight * shownProgress) / 100 - antes))));
      setTemParaOnde(alturaDoPonto(el) > 80);
    };
    mede();
    const ro = new ResizeObserver(mede);
    ro.observe(folha);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownProgress, content, activeStep, isPreview, parou]);

  return (
    <div className="flex gap-6">
      {/* Folga no fim: o botão do tutor flutua no canto de baixo. */}
      <div ref={contentRef} className={`min-w-0 flex-1 ${isPreview || showTutor ? "" : "pb-20"}`}>
        {isPreview && (
          <p role="status" className="mb-6 rounded border border-line bg-surface-2 px-4 py-3 text-ink">
            <b className="font-semibold">{t("Pré-visualização.", "Preview.")}</b>{" "}
            {t("Aqui o quiz, o tutor e o registro de leitura ficam desligados.", "The quiz, the tutor, and reading tracking are off here.")}
          </p>
        )}

        <div className="mb-5">
          {onBack && <Voltar onClick={onBack}>{ova.subject_nome ?? t("Voltar para a matéria", "Back to the course")}</Voltar>}
          <h1 className="h-display text-ink">{ova.ova_name || content?.title}</h1>
        </div>

        {!isPreview && (
          <div className="mb-6">
            <TrechoModulo
              lugar={{ materiaId: ova.subject_id ?? 0, ...lugar }}
              passos={passos}
              ativo={etapas[Math.max(0, stepIndex)].tipo}
              // No quiz a parede já é a cena: aqui ficam só os passos.
              comCena={activeStep !== "quiz"}
              onIr={(tipo) => onStepChange(idDoPasso(tipo))}
            />
            {/* QF.2: o avanço da leitura é o que destrava o quiz; aqui ele é lido em voz alta. */}
            <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shownProgress} aria-label={t("Progresso de leitura", "Reading progress")} className="sr-only" />
            {activeStep === "conteudo" && content && parou >= 10 && temParaOnde && shownProgress < COMPLETED_PERC && (
              <button type="button" onClick={voltarAoPonto} className="btn btn-gh btn-sm mt-4">
                {t(`Continuar de onde parei (${parou}%)`, `Pick up where I left off (${parou}%)`)}
              </button>
            )}
          </div>
        )}

        {error && activeStep === "conteudo" && (
          <div role="alert" className="flex flex-wrap items-center gap-4 border-y border-line py-5">
            <p className="text-ink">{t("Não deu para abrir a leitura deste módulo.", "Couldn't open this module's reading.")}</p>
            <button type="button" className="btn btn-gh btn-sm" onClick={() => setTentativa((n) => n + 1)}>{t("Tentar de novo", "Try again")}</button>
          </div>
        )}

        {!content && !error && activeStep === "conteudo" && (
          <div className="flex min-h-[40vh] items-center justify-center">
            <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
          </div>
        )}

        {content && activeStep === "conteudo" && (
          <article ref={folhaRef} className="folha" lang={content.lang === "pt" ? "pt-BR" : content.lang}>
            {!isPreview && lido > 0 && <i className="folha-lido" style={{ height: lido }} aria-hidden="true" />}
            {lang === "en" && content.lang === "pt" && <p lang="en" className="text-muted">This module is only available in Portuguese.</p>}
            {content.intro && <p className="max-w-[70ch] text-lg text-ink">{content.intro}</p>}

            {content.sections.map((section, sectionIndex) => (
              <section
                key={section.id}
                // Fase 2: o observer usa este nó para saber quando a seção está
                // sendo lida de fato (metade visível por pelo menos 1 s).
                ref={isPreview ? undefined : observeSection(section.id, sectionIndex)}
              >
                {(section.heading || activeCompanion) && (
                  <div className="mb-3 flex flex-col justify-between gap-x-4 sm:flex-row sm:items-center">
                    {section.heading ? <h2 className="h-sec text-ink">{section.heading}</h2> : <span />}
                    {activeCompanion && (() => {
                      const lendo = speakingSectionId === section.id;
                      const qual = section.heading ?? t("esta parte", "this part");
                      return (
                        <div className="-mx-2.5 flex shrink-0">
                          <button
                            type="button"
                            onClick={() => (lendo ? stopReading() : readSection(section))}
                            className="btn-quieto"
                            aria-label={lendo ? t(`Parar de ouvir ${qual}`, `Stop listening to ${qual}`) : t(`Ouvir ${qual}`, `Listen to ${qual}`)}
                          >
                            {lendo ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                            {lendo ? t("Parar", "Stop") : t("Ouvir", "Listen")}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              track("companion_explain", "ova", ova.ova_id, { secao: section.heading });
                              askTutor(t(`Explique “${qual}” com outras palavras.`, `Explain “${qual}” in other words.`));
                            }}
                            className="btn-quieto"
                            aria-label={t(`Pedir ao tutor para explicar ${qual}`, `Ask the tutor to explain ${qual}`)}
                          >
                            <MessageCircleQuestion size={18} aria-hidden="true" />
                            {t("Explicar", "Explain")}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}
                <div className="space-y-5">
                  {section.blocks.map((block, index) => (
                    <OvaBlockView key={index} block={block} onInteract={isPreview ? undefined : logInteraction} />
                  ))}
                </div>
              </section>
            ))}

            {/* Vídeos e áudios (mídias do banco): fazem parte da leitura. */}
            {hasMedia && (
              <section>
                <h2 className="h-sec mb-4 text-ink">{t("Vídeos e áudios", "Videos and audio")}</h2>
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

            {content.generated_with_ai && (
              <p className="text-sm text-muted">
                {content.reviewed_by
                  ? t(`Texto gerado com IA e revisado por ${content.reviewed_by}.`, `AI-generated text, reviewed by ${content.reviewed_by}.`)
                  : t("Texto gerado com IA e revisado pelo professor.", "AI-generated text, reviewed by the instructor.")}
              </p>
            )}
          </article>
        )}

        {/* Passo 2: atividades do módulo */}
        {!isPreview && activeStep === "atividades" && (
          <section aria-labelledby="atividades">
            <h2 id="atividades" className="h-sec text-ink">{t("Atividades", "Activities")}</h2>
            <p className="mb-4 mt-1 text-ink">{t("Marque cada uma quando terminar.", "Mark each one when you're done.")}</p>
            {activityResources.length > 0 && (
              <ul className="divide-y divide-line rounded border border-line bg-surface">
                {activityResources.map((resource) => (
                  <li key={resource.resource_id} className="flex min-h-[64px] flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                    <Marca estado={resource.completed ? "feita" : "falta"} />
                    <span className="min-w-0 flex-1 basis-[200px] font-medium text-ink">{resource.resource_title}</span>
                    {resource.completed ? (
                      <span className="text-muted">{t("Feita", "Done")}</span>
                    ) : (
                      <button type="button" onClick={() => completeActivity(resource)} disabled={savingActivities.has(resource.resource_id)} className="btn btn-gh btn-sm">
                        {savingActivities.has(resource.resource_id) ? t("Salvando…", "Saving…") : t("Marcar como feita", "Mark as done")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 space-y-4">
              {moduleCourses.map((course) => (
                <ExternalCourseCard key={course.resource_id} course={course} onApproved={onTracked} />
              ))}
            </div>
          </section>
        )}

        {/* Passo 3: quiz do módulo (com o modo desafio que morava na aba Quiz) */}
        {!isPreview && activeStep === "quiz" && (
          <section>
            <h2 className="sr-only">Quiz</h2>
            <OvaQuiz
              key={revisao ?? "quiz"}
              revisao={revisao}
              materiaId={ova.subject_id ?? undefined}
              cor={corDoModulo(ova.subject_id ?? 0, lugar.k, lugar.total)}
              ovaId={ova.ova_id}
              studentId={studentId}
              competencias={competencias}
              onTracked={onTracked}
              onAskTutor={() => askTutor(t(
                "Errei uma questão do quiz. Pode explicar de novo os pontos principais deste módulo?",
                "I got a quiz question wrong. Can you explain the main points of this module again?"
              ))}
              onGoToContent={() => onStepChange("conteudo")}
              onSeeMountain={onBack}
              onOpenPractice={onOpenPractice}
            />
          </section>
        )}

        {/* Próximo passo: o aluno não precisa voltar ao topo. Fora da leitura, o botão não
            depende do texto ter carregado. */}
        {nextStep && (content || activeStep !== "conteudo") && (
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            {activeStep === "conteudo" && companion.line && (
              <div role="status" className="flex items-center gap-3">
                <ExploradorAvatar size={44} estado="explicando" />
                <p className="max-w-[44ch] text-ink">{companion.line.text}</p>
                <button type="button" onClick={speaking && speakingSectionId === null ? stopReading : listenCompanion} className="btn-quieto">
                  {speaking && speakingSectionId === null ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                  {speaking && speakingSectionId === null ? t("Parar", "Stop") : t("Ouvir", "Listen")}
                </button>
              </div>
            )}
            <button type="button" onClick={() => onStepChange(idDoPasso(nextStep.tipo))} className="btn btn-acc">
              {nextStep.tipo === "quiz" ? t("Ir para o quiz", "Go to the quiz") : t("Ir para as atividades", "Go to the activities")}
              <ArrowRight size={18} className="arw" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Painel lateral retrátil do assistente do conteúdo */}
      {!isPreview && showTutor && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/40 xl:hidden"
            onClick={fechaTutor}
            aria-hidden
          />
          <aside
            ref={asideRef}
            role={isDesktop ? undefined : "dialog"}
            aria-modal={isDesktop ? undefined : true}
            aria-label={isDesktop ? undefined : t("Chat do tutor", "Tutor chat")}
            className="fixed inset-y-0 right-0 z-40 w-full max-w-[440px] p-2 sm:p-4 xl:static xl:z-auto xl:w-[360px] xl:shrink-0 xl:p-0"
          >
            <div className="h-full xl:sticky xl:top-24 xl:h-[calc(100vh-7rem)]">
              <TutorChat
                ovaName={ova.ova_name}
                personaId={persona}
                messages={chat.messages}
                loading={chat.loading}
                onAsk={chat.ask}
                onClose={fechaTutor}
              />
            </div>
          </aside>
        </>
      )}

      {/* CP.1: a entrada do tutor quando o chat está fechado. */}
      {!isPreview && !showTutor && (
        <StudyCompanion
          discreto={activeStep === "quiz"}
          onOpenTutor={() => {
            setShowTutor(true);
            logInteraction(OVA_ASSISTANT_OPENED);
          }}
        />
      )}
    </div>
  );
};

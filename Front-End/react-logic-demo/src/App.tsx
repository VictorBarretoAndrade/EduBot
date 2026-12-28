/*
INTEGRAÇÃO (EduBot Track) — o app deixou de ser um demo isolado em localStorage
e passou a consumir o backend Flask:
  - Sem token -> tela de Login (POST /login)
  - Logado    -> perfil real via GET /student/me alimenta todas as views
O visual original (Lovable) foi mantido; apenas a fonte dos dados mudou.

Plano 6 (B.1) — navegação no modelo Canvas: Minhas matérias → Matéria → Módulo
(conteúdo → atividades → quiz). As abas Dashboard, Conteúdos, Atividades, Quiz e
Professor Mediador foram fundidas; os links antigos são redirecionados.
*/
import { reenviaPendentes } from "./services/envios";
import { SAINDO } from "./services/sessaoRastreio";
import { flush as flushEventos } from "./services/events";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Sidebar, STAFF_VIEWS, Topbar } from "./components/Sidebar";
import { Login } from "./components/Login";
import { TrocarSenha } from "./components/TrocarSenha";
import { ConsentModal, CONSENT_FLAG } from "./components/ConsentModal";
import { OnboardingModal, ONBOARDING_FLAG } from "./components/OnboardingModal";
import { Demo } from "./components/demoMode/Demo";
import { LearniaLogo } from "./components/brand/LearniaLogo";
import { RelevoLoader } from "./components/brand/RelevoLoader";
import { OvaState, Session, StudentProfile, clearSession, PASSWORD_CHANGE_EVENT, SESSION_EXPIRED_EVENT, getMe, getSession, getToken, hasRecordedConsent } from "./services/api";
import { syncPersonaFromProfile } from "./services/persona";
import { useLanguage, useT } from "./i18n";
import { groupBySubject } from "./services/subjects";
import { safeGet, safeSet, safeRemove } from "./services/storage";

// MELHORIA — cada tela vira um chunk separado (React.lazy), então o app só baixa
// o código da aba que o aluno abrir, em vez de tudo (inclusive os gráficos
// pesados do Recharts) no primeiro carregamento.
const CoursesHome = lazy(() => import("./components/CoursesHome").then((m) => ({ default: m.CoursesHome })));
const SubjectPage = lazy(() => import("./components/SubjectPage").then((m) => ({ default: m.SubjectPage })));
const Evolution = lazy(() => import("./components/Evolution").then((m) => ({ default: m.Evolution })));
const Reforco = lazy(() => import("./components/Reforco").then((m) => ({ default: m.Reforco })));
const PrivacyPage = lazy(() => import("./components/PrivacyPage").then((m) => ({ default: m.PrivacyPage })));
const RotaNoModulo = lazy(() => import("./components/trilha/RotaNoModulo").then((m) => ({ default: m.RotaNoModulo })));
const OvaReader = lazy(() => import("./components/ova/OvaReader").then((m) => ({ default: m.OvaReader })));
const MyClasses = lazy(() => import("./components/MyClasses").then((m) => ({ default: m.MyClasses })));
const TutorPanel = lazy(() => import("./components/TutorPanel").then((m) => ({ default: m.TutorPanel })));
// Plano 5: detalhe do aluno visto pelo professor (#/aluno/:id) e painel do gestor.
const TutorStudentDetail = lazy(() => import("./components/TutorStudentDetail").then((m) => ({ default: m.TutorStudentDetail })));
const ManagerDashboard = lazy(() => import("./components/ManagerDashboard").then((m) => ({ default: m.ManagerDashboard })));
const AccessLog = lazy(() => import("./components/AccessLog").then((m) => ({ default: m.AccessLog })));
const CreateOvaPage = lazy(() => import("./components/authoring/CreateOvaPage").then((m) => ({ default: m.CreateOvaPage })));

const ViewFallback = () => {
  const t = useT();
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      {/* Relevo: curvas de nível se abrindo. VI.2: com reduced-motion fica parado — o
          texto sr-only mantém o sentido. */}
      <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
    </div>
  );
};

// Fase 5 (A17): URLs navegáveis por hash. HashRouting dispensa reescrita no
// Apache (o app é servido em subpath /app/) e dá botão voltar/avançar + links
// compartilháveis. Plano 6: rotas do modelo Canvas + redirecionamento das antigas.
const HOME = "materias";
const STAFF_HOME = "tutor";
const KNOWN_VIEWS = ["materias", "pratica", "progresso", "privacidade", "tutor", "gestor", "criar-ova", "acessos"];
const LEGACY_VIEWS: Record<string, string> = {
  dashboard: "materias",
  contents: "materias",
  exercises: "materias",
  quiz: "materias",
  report: "progresso",
  evolution: "progresso",
  reforco: "pratica"
};
export const MODULE_STEPS = ["conteudo", "atividades", "quiz"] as const;
export type ModuleStep = (typeof MODULE_STEPS)[number];

/** `revisao`: competências a revisar no quiz (#/modulo/6/quiz/3,4). */
type Route = { view: string; ovaId?: number; step?: ModuleStep; revisao?: string; classId?: number; subjectId?: number; studentId?: number; draftId?: number; praticaId?: number };

const parseHash = (): Route => {
  const m = window.location.hash.match(/^#\/modulo\/(\d+)(?:\/(\w+))?(?:\/(\d+(?:,\d+)*))?/);
  if (m) {
    const step = MODULE_STEPS.includes(m[2] as ModuleStep) ? (m[2] as ModuleStep) : "conteudo";
    return { view: "module", ovaId: Number(m[1]), step, revisao: step === "quiz" ? m[3] : undefined };
  }
  const s = window.location.hash.match(/^#\/materia\/(\d+)/);
  if (s) return { view: "materia", subjectId: Number(s[1]) };
  const tr = window.location.hash.match(/^#\/turma\/(\d+)\/(\d+)\/?$/);
  if (tr) return { view: "turma", classId: Number(tr[1]), subjectId: Number(tr[2]) };
  // Plano 5 (19.2): #/aluno/:id abre o detalhe daquele aluno para o professor.
  const a = window.location.hash.match(/^#\/aluno\/(\d+)/);
  if (a) return { view: "aluno", studentId: Number(a[1]) };
  const c = window.location.hash.match(/^#\/criar-ova(?:\/(\d+))?\/?$/);
  if (c) return { view: "criar-ova", draftId: c[1] ? Number(c[1]) : undefined };
  const pr = window.location.hash.match(/^#\/pratica\/(\d+)\/?$/);
  if (pr) return { view: "pratica", praticaId: Number(pr[1]) };
  const raw = window.location.hash.replace(/^#\/?/, "");
  if (LEGACY_VIEWS[raw]) return { view: LEGACY_VIEWS[raw] };
  // Hash vazio -> home; hash desconhecido -> tela "Página não encontrada".
  if (!raw) return { view: HOME };
  return { view: KNOWN_VIEWS.includes(raw) ? raw : "notfound" };
};

const NaoAchou = ({ titulo, texto, acao, onIr }: { titulo: string; texto: string; acao: string; onIr: () => void }) => (
  <section>
    <h1 className="h-display text-ink">{titulo}</h1>
    <p className="mt-2 text-ink">{texto}</p>
    <button type="button" onClick={onIr} className="btn btn-pri mt-5">{acao}</button>
  </section>
);

const App = () => {
  const [route, setRoute] = useState<Route>(parseHash);
  const [session, setSession] = useState<Session | null>(() => (getToken() ? getSession() : null));
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  // D.5: modal de consentimento no primeiro login (flag em localStorage).
  const [needsConsent, setNeedsConsent] = useState<boolean>(
    () => safeGet("local", CONSENT_FLAG) !== "1"
  );
  // U.5: onboarding logo após o consentimento (outra flag em localStorage).
  const [needsOnboarding, setNeedsOnboarding] = useState<boolean>(
    () => safeGet("local", ONBOARDING_FLAG) !== "1"
  );
  // O servidor já respondeu se há consentimento gravado (ou a consulta falhou).
  const [consentChecked, setConsentChecked] = useState(false);
  const t = useT();
  const { lang } = useLanguage();

  // (Re)carrega o perfil completo do aluno — chamado no login e após cada
  // ação rastreada (progresso de mídia, quiz, recomendação), mantendo as telas
  // sempre coerentes com o backend.
  const refreshProfile = useCallback(async () => {
    try {
      const me = await getMe();
      setProfile(me);
      // AV.2 (Plano 3): alinha o cache local da persona à fonte da verdade (servidor),
      // para os pontos que a leem antes do perfil (ex.: companheiro no OVA).
      syncPersonaFromProfile(me.estudante.persona);
      setError(null);
    } catch (err) {
      // Token inválido/expirado -> volta para o login
      if ((err as { status?: number }).status === 401) {
        setSession(null);
        setProfile(null);
      } else {
        setError("load_failed");
      }
    }
  }, []);

  // Recarrega também quando o idioma muda: o conteúdo (nomes de matéria, módulos,
  // recursos, competências) vem TRADUZIDO do banco conforme ?lang= (Fase 4 — A12).
  useEffect(() => {
    if (session) refreshProfile();
  }, [session, refreshProfile, lang]);

  // Rastreio que ficou no navegador (queda de rede, aba morta pelo celular): vai agora.
  useEffect(() => {
    if (!session) return;
    void reenviaPendentes();
    void flushEventos();
  }, [session]);

  const [trocarSenha, setTrocarSenha] = useState(false);

  // Fase 0 (E0.5) do Plano de Rastreabilidade: a flag local é só cache — quem
  // manda é o backend. Ao autenticar, conferimos se existe consentimento
  // GRAVADO: se não existe (navegador novo, POST que falhou), o modal volta;
  // se existe, gravamos o cache para não piscar o modal nas próximas visitas.
  // Best-effort: se a consulta falhar, mantém o comportamento do cache.
  useEffect(() => {
    if (!session) return;
    let active = true;
    setConsentChecked(false);
    hasRecordedConsent()
      .then((recorded) => {
        if (!active) return;
        if (recorded) safeSet("local", CONSENT_FLAG, "1");
        else safeRemove("local", CONSENT_FLAG);
        setNeedsConsent(!recorded);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setConsentChecked(true);
      });
    return () => {
      active = false;
    };
    // Com senha temporária a consulta é recusada: vale a de depois da troca.
  }, [session, trocarSenha]);

  // Toda navegação passa pelo hash: o estado deriva da URL (voltar/avançar, F5 e
  // links colados funcionam em qualquer nível — matéria, módulo, passo).
  const navigate = useCallback((hash: string) => {
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute(parseHash());
  }, []);
  const changeView = useCallback((view: string) => navigate(`#/${view}`), [navigate]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHash();
      // Link legado (#/report, #/quiz...): troca a URL pela atual sem nova entrada no histórico.
      const raw = window.location.hash.replace(/^#\/?/, "");
      if (LEGACY_VIEWS[raw]) window.history.replaceState(null, "", `#/${next.view}`);
      setRoute(next);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHashChange);
    // Normaliza a URL de entrada (vazia ou legada) sem criar entrada no histórico.
    const initial = parseHash();
    const canonical =
      initial.view === "module" ||
      initial.view === "materia" ||
      initial.view === "aluno" ||
      initial.view === "turma" ||
      initial.view === "notfound" ||
      (initial.view === "criar-ova" && initial.draftId != null) ||
      initial.praticaId != null
        ? window.location.hash
        : `#/${initial.view}`;
    if (window.location.hash !== canonical) window.history.replaceState(null, "", canonical);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Última rota de turma visitada, para o voltar de #/aluno/:id retornar à turma de origem.
  const lastTurmaHashRef = useRef<string | null>(null);
  useEffect(() => {
    if (route.view === "turma" && route.classId != null && route.subjectId != null) {
      lastTurmaHashRef.current = `#/turma/${route.classId}/${route.subjectId}`;
    }
  }, [route.view, route.classId, route.subjectId]);

  // Sessão expirada (401 com token): volta ao login com aviso.
  const [expiredNotice, setExpiredNotice] = useState(false);
  useEffect(() => {
    const onExpired = () => {
      setSession(null);
      setProfile(null);
      setError(null);
      landedRef.current = false;
      lastTurmaHashRef.current = null;
      setExpiredNotice(true);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  // Senha temporária: nada carrega antes da troca.
  useEffect(() => {
    const pede = () => setTrocarSenha(true);
    window.addEventListener(PASSWORD_CHANGE_EVENT, pede);
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, pede);
  }, []);
  // Sessão nova ou encerrada (por qualquer caminho): o pedido era da conta anterior.
  useEffect(() => setTrocarSenha(false), [session]);

  // A cada troca de rota, o foco vai para o conteúdo principal (leitores de tela).
  const routeKey = JSON.stringify(route);
  const firstRouteRef = useRef(true);
  useEffect(() => {
    if (firstRouteRef.current) {
      firstRouteRef.current = false;
      return;
    }
    document.getElementById("conteudo")?.focus({ preventScroll: true });
  }, [routeKey]);

  const logout = () => {
    window.dispatchEvent(new Event(SAINDO));
    clearSession();
    setSession(null);
    setProfile(null);
    // Sem isso, o próximo login mostrava o alerta de falha antes de o perfil responder.
    setError(null);
    // Próximo login na mesma aba conta como "primeiro carregamento": o staff
    // volta a cair em Minha turma, não na home de aluno.
    landedRef.current = false;
    lastTurmaHashRef.current = null;
    window.location.hash = `#/${HOME}`;
  };

  // Sair em outra aba (o token some do localStorage) também encerra esta: antes ela
  // seguia mostrando os dados do aluno até um F5.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "token" && !event.newValue) {
        setSession(null);
        setProfile(null);
        setError(null);
        landedRef.current = false;
        lastTurmaHashRef.current = null;
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Contas da demonstração com troca de visão. Elas já nascem com o consentimento gravado: a
  // janela de privacidade espera o servidor responder, para não piscar antes do tutorial.
  const demo = profile?.estudante.demo === "coordenador" || profile?.estudante.demo === "aluno_teste" ? profile.estudante.demo : null;

  // Papel do usuário (staff = tutor/admin). Deriva do perfil carregado.
  const isStaff = profile?.estudante.role === "tutor" || profile?.estudante.role === "admin";

  // Guarda por papel: o staff não usa as telas de aluno (Prática, Meu progresso) —
  // cai em Minha turma; o aluno não acessa Turma/Visão do curso. No 1º carregamento
  // do perfil, o professor que chegou na home de aluno vai para a home dele.
  const landedRef = useRef(false);
  useEffect(() => {
    if (!profile) return;
    const { view } = route;
    const firstLoad = !landedRef.current;
    landedRef.current = true;
    if (isStaff && firstLoad && view === HOME) {
      changeView(STAFF_HOME);
      return;
    }
    if (view === "acessos" && !profile.features?.acessos) {
      changeView(isStaff ? STAFF_HOME : HOME);
    } else if (isStaff) {
      if (!STAFF_VIEWS.includes(view) && !["module", "materia", "aluno", "turma", "notfound"].includes(view)) changeView(STAFF_HOME);
    } else if (view === "tutor" || view === "turma" || view === "gestor" || view === "aluno" || view === "criar-ova" || view === "acessos") {
      changeView(HOME);
    }
  }, [profile, isStaff, route, changeView]);

  // Migration 026 — troca de visão do modo DEMO (coordenador <-> aluno de teste):
  // a sessão nova já foi gravada por switchDemoView(); recarrega o perfil e leva
  // para a home do novo papel.
  const onDemoSwitched = (next: Session) => {
    landedRef.current = false;
    lastTurmaHashRef.current = null;
    setProfile(null);
    setSession(next);
    changeView(next.demo === "coordenador" ? STAFF_HOME : HOME);
  };

  const openModule = (ova: OvaState, step: ModuleStep = "conteudo") =>
    navigate(step === "conteudo" ? `#/modulo/${ova.ova_id}` : `#/modulo/${ova.ova_id}/${step}`);
  const openSubject = (subjectId: number) => navigate(`#/materia/${subjectId}`);

  if (!session) {
    return (
      <>
        {expiredNotice && (
          <div role="alert" className="border-b border-line bg-surface px-4 py-3 text-center text-sm font-semibold text-ink">
            {t("Sua sessão expirou. Entre de novo.", "Your session expired. Sign in again.")}
          </div>
        )}
        <Login
          onLogged={(logged) => {
            setExpiredNotice(false);
            setSession(logged);
          }}
        />
      </>
    );
  }

  if (trocarSenha) {
    return (
      <TrocarSenha
        pronto={() => { setTrocarSenha(false); setError(null); refreshProfile(); }}
        sair={() => { setTrocarSenha(false); logout(); }}
      />
    );
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-bg text-muted">
        <LearniaLogo height={30} />
        {error ? (
          <div role="alert" className="flex flex-col items-center gap-4 px-4 text-center">
            <p className="text-lg text-ink">
              {t("Não deu para carregar seus dados.", "Couldn't load your data.")}
            </p>
            {/* Antes não havia ação nenhuma: o aluno ficava preso até apertar F5. */}
            <div className="flex gap-3">
              <button onClick={() => { setError(null); refreshProfile(); }} className="btn btn-pri">
                {t("Tentar de novo", "Try again")}
              </button>
              <button onClick={logout} className="btn btn-gh">
                {t("Sair", "Sign out")}
              </button>
            </div>
          </div>
        ) : (
          <RelevoLoader
            size={44}
            label={t("Carregando…", "Loading…")}
          />
        )}
      </div>
    );
  }

  const moduleOva = route.view === "module" ? profile.ovas.find((o) => o.ova_id === route.ovaId) : undefined;

  const renderView = () => {
    // Plano 5: detalhe do aluno (professor). O backend também valida (404 fora
    // de escopo), mas o front não monta a tela para quem não é staff.
    if (route.view === "aluno" && route.studentId != null && isStaff) {
      return (
        <TutorStudentDetail
          studentId={route.studentId}
          onBack={() => navigate(lastTurmaHashRef.current ?? `#/${STAFF_HOME}`)}
        />
      );
    }
    if (route.view === "module" && moduleOva) {
      const vizinhos = groupBySubject(profile, "").find((g) => g.ovas.some((o) => o.ova_id === moduleOva.ova_id))?.ovas ?? [moduleOva];
      const backToSubject = () => (moduleOva.subject_id != null ? openSubject(moduleOva.subject_id) : changeView(HOME));
      return (
        <>
          {!isStaff && (
            <RotaNoModulo profile={profile} ovaId={moduleOva.ova_id} onNavigate={navigate} onHome={() => changeView(HOME)} />
          )}
          <OvaReader
            // AUDITORIA P3: remonta por OVA — zera o estado por-sessão do companheiro
            // (saudação/marcos) e do chat ao navegar de um módulo direto para outro.
            key={moduleOva.ova_id}
            ova={moduleOva}
            studentId={session.student_id}
            competencias={isStaff ? undefined : profile.competencias.filter((c) => c.subject_id === moduleOva.subject_id)}
            persona={profile.estudante.persona}
            companionEnabled={profile.features?.companion ?? true}
            step={route.step ?? "conteudo"}
            revisao={route.revisao}
            lugar={{ k: vizinhos.findIndex((o) => o.ova_id === moduleOva.ova_id), total: vizinhos.length }}
            onStepChange={(step) => openModule(moduleOva, step)}
            onBack={backToSubject}
            onOpenPractice={() => changeView("pratica")}
            onTracked={refreshProfile}
          />
        </>
      );
    }
    // #/modulo/99999 ou #/modulo/abc: antes caía calado na home com a URL errada.
    if (route.view === "module") {
      return (
        <NaoAchou
          titulo={t("Módulo não encontrado", "Module not found")}
          texto={t("Ele pode ter sido retirado pelo professor.", "Your instructor may have removed it.")}
          acao={isStaff ? t("Ir para o início", "Go to home") : t("Ver minhas matérias", "See my courses")}
          onIr={() => changeView(isStaff ? STAFF_HOME : HOME)}
        />
      );
    }
    if (route.view === "materia" && route.subjectId != null) {
      return (
        <SubjectPage
          profile={profile}
          subjectId={route.subjectId}
          onBack={() => changeView(HOME)}
          onOpenModule={(ova) => openModule(ova)}
        />
      );
    }
    if (route.view === "notfound") {
      return (
        <NaoAchou
          titulo={t("Página não encontrada", "Page not found")}
          texto={t("O endereço que você abriu não existe ou mudou de lugar.", "The address you opened doesn't exist or has moved.")}
          acao={t("Ir para o início", "Go to home")}
          onIr={() => changeView(isStaff ? STAFF_HOME : HOME)}
        />
      );
    }
    if (route.view === "pratica") return <Reforco profile={profile} praticaId={route.praticaId} onNavigate={navigate} onTracked={refreshProfile} />;
    if (route.view === "progresso") return <Evolution profile={profile} />;
    if (route.view === "privacidade") return <PrivacyPage profile={profile} />;
    if (route.view === "tutor" && isStaff) return <MyClasses />;
    if (route.view === "turma" && route.classId != null && route.subjectId != null && isStaff) {
      return (
        <TutorPanel
          key={`${route.classId}-${route.subjectId}`}
          demo={profile.estudante.demo === "coordenador"}
          scope={{ classId: route.classId, subjectId: route.subjectId }}
        />
      );
    }
    if (route.view === "gestor" && isStaff) return <ManagerDashboard />;
    if (route.view === "acessos" && profile.features?.acessos) return <AccessLog />;
    if (route.view === "criar-ova" && isStaff) {
      return <CreateOvaPage draftId={route.draftId} onNavigate={navigate} onPublished={refreshProfile} />;
    }
    return (
      <CoursesHome
        profile={profile}
        preview={isStaff}
        onOpenSubject={openSubject}
        onOpenPractice={() => changeView("pratica")}
      />
    );
  };

  // Aba destacada na barra lateral: matéria e módulo moram "dentro" de Minhas matérias.
  const navView = ["module", "materia"].includes(route.view)
    ? HOME
    : route.view === "aluno" || route.view === "turma"
      ? STAFF_HOME
      : route.view;

  return (
    <div className="min-h-screen bg-bg text-ink">
      {/* NA.3 (Plano 4): pular para o conteúdo. preventDefault + foco programático
          para NÃO tocar no hash (o app usa hash-routing). */}
      <a
        href="#conteudo"
        onClick={(e) => {
          e.preventDefault();
          const el = document.getElementById("conteudo");
          el?.focus();
          el?.scrollIntoView();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded focus:bg-ink focus:px-4 focus:py-2 focus:font-bold focus:text-on-ink"
      >
        {t("Pular para o conteúdo", "Skip to content")}
      </a>
      {/* D.5 consentimento primeiro; U.5 onboarding logo depois. */}
      {/* Na demonstração, o tutorial guiado (Demo) faz o papel das boas-vindas. */}
      {needsConsent ? (
        (consentChecked || !demo) && <ConsentModal equipe={isStaff} onDone={() => setNeedsConsent(false)} />
      ) : (
        needsOnboarding && !isStaff && !demo && (
          <OnboardingModal
            studentName={profile.estudante.nome}
            persona={profile.estudante.persona}
            onDone={() => setNeedsOnboarding(false)}
          />
        )
      )}
      {demo && (
        <Demo key={demo} kind={demo} conta={profile.estudante.student_id} livre={!needsConsent} onSwitched={onDemoSwitched} />
      )}
      <div className="flex">
        <Sidebar activeView={navView} role={profile.estudante.role} showAccesses={profile.features?.acessos} />
        <main id="conteudo" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          <Topbar
            profile={profile}
            onChangeView={changeView}
            onNavigate={navigate}
            activeView={navView}
            studentName={profile.estudante.nome}
            role={profile.estudante.role}
            onLogout={logout}
          />
          <div className="mx-auto max-w-[1200px] px-5 py-8 lg:px-10">
            <Suspense fallback={<ViewFallback />}>{renderView()}</Suspense>
          </div>
        </main>
      </div>
    </div>
  );
};

export default App;

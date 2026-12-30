import { BarChart3, Bell, BookOpen, ChevronDown, Grid2X2, LayoutDashboard, LogOut, Menu, Search, ShieldCheck, Sparkles, Target, UserRound, Users, X } from "lucide-react";
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { StudentProfile } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { noticeTypeLabel } from "../services/labels";
import { stripCompetencyMarker } from "../services/reinforcementTarget";
import { useInterventions } from "../hooks/useInterventions";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { LearniaLogo } from "./brand/LearniaLogo";
import { LangSwitch, ThemeToggle } from "./ui/ShellControls";

interface NavItem {
  id: string;
  pt: string;
  en: string;
  icon: typeof Grid2X2;
}

interface SidebarProps {
  activeView: string;
  role: string;
  // Migration 029: item "Acessos" (só o dono da aplicação).
  showAccesses?: boolean;
}

// Cada item guarda o rótulo nos dois idiomas (traduzido no render).
// Plano 6 (B.1): o aluno tem 3 abas. Atividades e Quiz moram dentro do módulo,
// o Dashboard virou "Minhas matérias" e o Professor Mediador foi desmontado
// (sugestões na home, histórico em Meu progresso, privacidade no menu da conta).
const coursesItem: NavItem = { id: "materias", pt: "Minhas matérias", en: "My courses", icon: BookOpen };
const navItems: NavItem[] = [
  coursesItem,
  { id: "pratica", pt: "Prática personalizada", en: "Personalized practice", icon: Target },
  { id: "progresso", pt: "Meu progresso", en: "My progress", icon: BarChart3 }
];

// Itens exclusivos de tutor/admin (gestão pedagógica)
const tutorItem: NavItem = { id: "tutor", pt: "Minhas turmas", en: "My classes", icon: Users };
// Plano 5 (20.2): visão do curso — "tudo que o sistema rastreia" da turma.
const gestorItem: NavItem = { id: "gestor", pt: "Visão do programa", en: "Program overview", icon: LayoutDashboard };
const criarOvaItem: NavItem = { id: "criar-ova", pt: "Criar módulo com IA", en: "Create module with AI", icon: Sparkles };
const staffCoursesItem: NavItem = { ...coursesItem, pt: "Matérias", en: "Courses", icon: Grid2X2 };

// O menu do STAFF foca em gestão: Minhas turmas (home) + Visão do programa + Criar módulo com IA + Matérias
// (pré-visualizar o material do aluno). Matéria e módulo são subpáginas.
export const STAFF_VIEWS = ["tutor", "gestor", "criar-ova", "materias", "privacidade", "acessos"];

const acessosItem: NavItem = { id: "acessos", pt: "Acessos", en: "Access log", icon: ShieldCheck };

const itemsFor = (role: string, showAccesses = false): NavItem[] => {
  const items = role === "tutor" || role === "admin" ? [tutorItem, gestorItem, criarOvaItem, staffCoursesItem] : navItems;
  return showAccesses ? [...items, acessosItem] : items;
};

// Plano 6 (A12): marca única do produto — identidade "Relevo": logo Learnia
// (anéis de nível + trilha até a cota), o mesmo da home.
export const Wordmark = ({ small = false }: { small?: boolean }) => <LearniaLogo height={small ? 24 : 28} />;

// NA.1 (Plano 4): lista de navegação compartilhada entre a sidebar (desktop) e o
// drawer (mobile) — uma única fonte dos itens e do estilo. `aria-current="page"`
// marca a aba ativa para leitores de tela (NA.3 / A7).
const NavList = ({ items, activeView, onNavigate }: { items: NavItem[]; activeView: string; onNavigate?: () => void }) => {
  const t = useT();
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.id === activeView;
        return (
          <li key={item.id}>
            {/* Link de verdade: abre em outra aba, copia o endereço, funciona com o meio do mouse. */}
            <a href={`#/${item.id}`} onClick={onNavigate} aria-current={active ? "page" : undefined} className="nav-item">
              <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
              {t(item.pt, item.en)}
            </a>
          </li>
        );
      })}
    </ul>
  );
};

export const Sidebar = ({ activeView, role, showAccesses }: SidebarProps) => {
  const t = useT();
  return (
    <aside className="sticky top-0 hidden h-screen w-[256px] shrink-0 flex-col border-r border-line bg-surface/50 lg:flex">
      <a href="#/" className="flex h-16 items-center border-b border-line px-6" aria-label={t("Learnia, ir para o início", "Learnia, go to home")}>
        <Wordmark />
      </a>
      <nav aria-label={t("Navegação principal", "Main navigation")} className="flex-1 overflow-y-auto px-3 py-5">
        <NavList items={itemsFor(role, showAccesses)} activeView={activeView} />
      </nav>
    </aside>
  );
};

// NA.1 (Plano 4) — Navegação no celular. Hambúrguer (só < lg) que abre um drawer
// modal: role="dialog" + foco preso (useFocusTrap) + Esc/overlay fecham; escolher
// um item fecha o drawer e navega. Reaproveita o NavList (mesmos itens da sidebar).
export const MobileNav = ({ activeView, role, showAccesses }: SidebarProps) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const items = itemsFor(role, showAccesses);

  useFocusTrap(panelRef, { active: open, onEscape: () => setOpen(false) });

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={t("Abrir menu", "Open menu")}
        data-guia="menu"
        aria-expanded={open}
        aria-controls={open ? "mobile-nav" : undefined}
        className="btn-icone -ml-2 shrink-0 text-ink lg:hidden"
      >
        <Menu size={22} aria-hidden="true" />
      </button>

      {/* Portal para o body: o header tem `backdrop-blur` (backdrop-filter), que
          criaria um bloco de contenção para o `position: fixed` — o drawer ficaria
          preso à altura do header. No body, o `fixed inset-0` cobre a viewport. */}
      {open && createPortal(
        <div className="fixed inset-0 z-50 lg:hidden">
          <style>{`
            @keyframes ebDrawerIn { from { transform: translateX(-100%); } to { transform: translateX(0); } }
            .eb-drawer-in { animation: ebDrawerIn var(--dur-medio) var(--ease-subida); }
            @media (prefers-reduced-motion: reduce) { .eb-drawer-in { animation: none !important; } }
          `}</style>
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            ref={panelRef}
            id="mobile-nav"
            role="dialog"
            aria-modal="true"
            aria-label={t("Menu", "Menu")}
            className="eb-drawer-in absolute inset-y-0 left-0 flex w-[300px] max-w-[85vw] flex-col border-r border-line bg-surface shadow-soft"
          >
            <div className="flex h-16 items-center justify-between gap-3 border-b border-line pl-6 pr-3">
              <Wordmark small />
              <button
                onClick={() => setOpen(false)}
                aria-label={t("Fechar menu", "Close menu")}
                className="btn-icone"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <nav aria-label={t("Navegação principal", "Main navigation")} className="flex-1 overflow-y-auto px-3 py-5">
              <NavList items={items} activeView={activeView} onNavigate={() => setOpen(false)} />
            </nav>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

interface SearchResult {
  label: string;
  sub: string;
  hash: string;
}

interface TopbarProps {
  profile: StudentProfile;
  onChangeView: (view: string) => void;
  // Plano 6: navegação por hash completo (a busca abre a matéria/módulo direto).
  onNavigate: (hash: string) => void;
  // NA.1: a Topbar hospeda o hambúrguer/drawer (que precisa dos dados do aluno).
  activeView: string;
  studentName: string;
  role: string;
  onLogout: () => void;
}

// MELHORIA — a busca e o sino deixaram de ser decorativos:
//  - busca: filtra OVAs, competências e seções e navega para a aba certa;
//  - sino: abre os avisos do EduBot (histórico de intervenções) com badge.
// NA.2 (Plano 4): busca no padrão combobox (↑/↓/Enter/Esc + contagem anunciada) e
// sino operável por teclado (Esc fecha e devolve o foco; contagem no rótulo).
export const Topbar = ({ profile, onChangeView, onNavigate, activeView, studentName, role, onLogout }: TopbarProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(-1);
  const [showNotif, setShowNotif] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  // No celular a busca é um ícone; aberta, ocupa a barra inteira.
  const [buscando, setBuscando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lupaRef = useRef<HTMLButtonElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountBtnRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);

  // Fecha os popovers ao clicar fora deles
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setQuery("");
        setBuscando(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) setShowNotif(false);
      if (accountRef.current && !accountRef.current.contains(target)) setShowAccount(false);
    };
    // Mudou de tela (menu, voltar do navegador): nenhum popover fica aberto por cima.
    const onRoute = () => {
      setQuery("");
      setShowNotif(false);
      setShowAccount(false);
      setBuscando(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("hashchange", onRoute);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("hashchange", onRoute);
    };
  }, []);
  useEffect(() => {
    if (buscando) inputRef.current?.focus();
  }, [buscando]);
  const fecharBusca = () => {
    setQuery("");
    setBuscando(false);
    lupaRef.current?.focus();
  };

  const q = query.trim().toLowerCase();
  const staff = role === "tutor" || role === "admin";
  const results = useMemo<SearchResult[]>(() => {
    if (!q) return [];
    const out: SearchResult[] = [];
    // Só sugere seções que existem no menu do papel atual (staff não tem as abas
    // de aluno; sugerir "Meu Desempenho" para um gestor só levaria a um redirect).
    itemsFor(role, profile.features?.acessos).forEach((item) => {
      const label = t(item.pt, item.en);
      if (label.toLowerCase().includes(q)) out.push({ label, sub: t("Ir para a seção", "Go to section"), hash: `#/${item.id}` });
    });
    // Plano 6 (A13): matéria e módulo abrem direto o item, não a aba genérica.
    const subjects = new Map<number, string>();
    profile.ovas.forEach((ova) => {
      if (ova.subject_id != null && ova.subject_nome) subjects.set(ova.subject_id, ova.subject_nome);
    });
    subjects.forEach((nome, id) => {
      if (nome.toLowerCase().includes(q)) out.push({ label: nome, sub: t("Matéria", "Course"), hash: `#/materia/${id}` });
    });
    profile.ovas.forEach((ova) => {
      if (ova.ova_name.toLowerCase().includes(q))
        out.push({ label: ova.ova_name, sub: ova.subject_nome ? t(`Módulo de ${ova.subject_nome}`, `Module in ${ova.subject_nome}`) : t("Módulo", "Module"), hash: `#/modulo/${ova.ova_id}` });
    });
    // Competência → "Meu progresso" só faz sentido para o aluno.
    if (!staff) {
      profile.competencias.forEach((comp) => {
        if (comp.nome.toLowerCase().includes(q))
          out.push({ label: comp.nome, sub: t("Competência, em Meu progresso", "Learning outcome, in My progress"), hash: "#/progresso" });
      });
    }
    return out.slice(0, 8);
  }, [q, profile, t, role, staff]);

  // A opção destacada zera quando os resultados mudam.
  useEffect(() => { setActiveIdx(-1); }, [q]);

  const pick = (hash: string) => {
    onNavigate(hash);
    setQuery("");
    setActiveIdx(-1);
  };

  const onSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { e.preventDefault(); setActiveIdx(-1); if (query) setQuery(""); else if (buscando) fecharBusca(); return; }
    if (results.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx((i) => (i + 1) % results.length); }
    // AUDITORIA P4: a fórmula anterior `(i - 1 + n) % n` com i=-1 (nenhuma seleção)
    // caía em n-2 em vez do último item (n-1) — confirmado ao vivo. `i <= 0` cobre
    // tanto "nada selecionado" quanto "no primeiro item", indo direto ao último.
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIdx((i) => (i <= 0 ? results.length - 1 : i - 1)); }
    else if (e.key === "Enter" && activeIdx >= 0) { e.preventDefault(); pick(results[activeIdx].hash); }
  };

  // E.2 — sino lê a MESMA fonte do card do dashboard (não lidas) via hook único.
  const { items: notifications, dismiss } = useInterventions();
  const notifCount = notifications.length;

  const closeNotif = () => {
    setShowNotif(false);
    bellRef.current?.focus();
  };

  return (
    <header data-guia="topo" className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-bg/90 px-5 backdrop-blur-md max-[359px]:gap-1 max-[359px]:px-2 lg:px-10">
      <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-4 lg:gap-2">
        {/* NA.1: hambúrguer + drawer (só aparece em telas < lg). */}
        <MobileNav
          showAccesses={profile.features?.acessos}
          activeView={activeView}
          role={role}
        />
        <a href="#/" className="flex h-11 shrink-0 items-center lg:hidden" aria-label={t("Learnia, ir para o início", "Learnia, go to home")}><Wordmark small /></a>

        <div ref={searchRef} className={buscando ? "absolute inset-x-3 inset-y-0 z-10 flex items-center bg-bg md:relative md:inset-auto md:w-full md:max-w-[480px]" : "relative hidden w-full max-w-[480px] md:block"}>
          <div className="busca">
            <Search size={18} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded={Boolean(q)}
              aria-controls={q ? "search-results" : undefined}
              aria-activedescendant={activeIdx >= 0 ? `search-opt-${activeIdx}` : undefined}
              aria-autocomplete="list"
              aria-label={t("Buscar matérias, módulos e competências", "Search courses, modules, and learning outcomes")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder={t("Buscar matéria ou módulo", "Search courses or modules")}
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted"
            />
            {buscando && (
              <button type="button" onClick={fecharBusca} aria-label={t("Fechar a busca", "Close search")} className="btn-icone -mr-2.5 shrink-0 md:hidden">
                <X size={20} aria-hidden="true" />
              </button>
            )}
          </div>
          {/* Contagem anunciada por leitor de tela (NA.2). */}
          <span className="sr-only" role="status">
            {q ? t(`${results.length} ${results.length === 1 ? "resultado" : "resultados"}`, `${results.length} ${results.length === 1 ? "result" : "results"}`) : ""}
          </span>
          {q && (
            <div
              id="search-results"
              role="listbox"
              aria-label={t("Resultados da busca", "Search results")}
              className={`absolute left-0 right-0 z-30 max-h-[70vh] overflow-auto card shadow-soft ${buscando ? "top-[60px] md:top-12" : "top-12"}`}
            >
              {results.length === 0 ? (
                <div role="option" aria-selected={false} aria-disabled={true} className="px-4 py-4 text-muted">{t("Nada encontrado para", "No results for")} “{query}”.</div>
              ) : (
                results.map((result, index) => (
                  <button
                    key={`${result.hash}-${index}`}
                    id={`search-opt-${index}`}
                    role="option"
                    aria-selected={index === activeIdx}
                    tabIndex={-1}
                    onClick={() => pick(result.hash)}
                    onMouseEnter={() => setActiveIdx(index)}
                    className={`flex w-full flex-col items-start gap-0.5 border-b border-line px-4 py-3 text-left transition-colors duration-rapido last:border-0 ${
                      // Opção ativa por teclado: fundo + filete à esquerda (só o fundo tinha ~1,1:1 no escuro).
                      index === activeIdx ? "bg-surface-2 shadow-[inset_3px_0_0_rgb(var(--ink))]" : "hover:bg-surface-2"
                    }`}
                  >
                    <span className="font-semibold text-ink">{result.label}</span>
                    <span className="text-sm text-muted">{result.sub}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 max-[359px]:gap-0 md:gap-2">
        <button ref={lupaRef} type="button" onClick={() => setBuscando(true)} aria-label={t("Buscar", "Search")} className="btn-icone text-ink md:hidden">
          <Search size={20} aria-hidden="true" />
        </button>
        {/* Idioma e tema: na barra a partir de 640 px; no celular, no menu da conta. */}
        <LangSwitch className="hidden sm:inline-flex" />
        <ThemeToggle className="hidden sm:grid" />
        <div
          ref={notifRef}
          className="relative"
          onKeyDown={(e) => { if (e.key === "Escape" && showNotif) { e.preventDefault(); closeNotif(); } }}
        >
          <button
            ref={bellRef}
            onClick={() => setShowNotif((value) => !value)}
            aria-expanded={showNotif}
            aria-controls={showNotif ? "notif-popover" : undefined}
            className="btn-icone relative text-ink"
            aria-label={
              notifCount > 0
                ? t(`Avisos, ${notifCount} ${notifCount === 1 ? "não lido" : "não lidos"}`, `Notifications, ${notifCount} unread`)
                : t("Avisos", "Notifications")
            }
          >
            <Bell size={20} strokeWidth={1.8} aria-hidden="true" />
            {notifCount > 0 && <span className="aviso-conta" aria-hidden="true">{notifCount > 9 ? "9+" : notifCount}</span>}
          </button>
          {showNotif && (
            <div id="notif-popover" className="fixed inset-x-3 top-[60px] z-30 overflow-hidden card shadow-soft sm:absolute sm:inset-x-auto sm:right-0 sm:top-[52px] sm:w-[360px]">
              <h2 className="border-b border-line px-4 py-3 font-semibold text-ink">{t("Avisos", "Notifications")}</h2>
              <div className="max-h-96 overflow-auto">
                {notifications.length === 0 ? (
                  <p className="px-4 py-4 text-ink">{t("Nenhum aviso por enquanto.", "No notifications yet.")}</p>
                ) : (
                  notifications.map((item) => (
                    <div key={item.intervention_id} className="border-b border-line px-4 py-3 last:border-0">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-semibold text-ink">{noticeTypeLabel(item.tipo, lang)}</p>
                        <button
                          type="button"
                          onClick={() => dismiss(item.intervention_id)}
                          className="btn-icone -mr-2.5 -mt-2 shrink-0"
                          aria-label={t(`Dispensar aviso: ${noticeTypeLabel(item.tipo, lang)} (${item.data})`, `Dismiss notification: ${noticeTypeLabel(item.tipo, lang)} (${item.data})`)}
                        >
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                      {item.descricao && <p className="text-ink">{stripCompetencyMarker(item.descricao)}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Plano 6 (C3.7): menu da conta — privacidade (LGPD/GDPR) e sair. */}
        <div
          ref={accountRef}
          className="relative"
          onKeyDown={(e) => {
            if (e.key === "Escape" && showAccount) {
              e.preventDefault();
              setShowAccount(false);
              // Devolve o foco ao botão da conta (antes ia para o <body>).
              accountBtnRef.current?.focus();
            }
          }}
        >
          <button
            ref={accountBtnRef}
            onClick={() => setShowAccount((value) => !value)}
            aria-expanded={showAccount}
            aria-controls={showAccount ? "account-menu" : undefined}
            aria-label={t(`Conta de ${studentName}`, `${studentName}'s account`)}
            className="conta-botao"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-ink text-sm font-semibold text-on-ink" aria-hidden="true">
              {studentName.charAt(0).toUpperCase()}
            </span>
            <span className="hidden max-w-[160px] truncate font-medium lg:block" aria-hidden="true">{studentName}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {showAccount && (
            <div id="account-menu" className="absolute right-0 top-[52px] z-30 w-64 overflow-hidden card shadow-soft">
              <p className="border-b border-line px-4 py-3 font-semibold text-ink lg:hidden">{studentName}</p>
              <div className="border-b border-line px-4 py-2 sm:hidden">
                <div className="flex min-h-[52px] items-center justify-between text-ink">{t("Idioma", "Language")}<LangSwitch /></div>
                <div className="flex min-h-[52px] items-center justify-between text-ink">{t("Tema", "Theme")}<ThemeToggle /></div>
              </div>
              {/* O avatar pergunta na sala do professor: só quem estuda tem um. */}
              {!staff && (
                <button
                  onClick={() => { setShowAccount(false); onChangeView("avatar"); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-ink transition-colors duration-rapido hover:bg-surface-2"
                >
                  <UserRound size={18} strokeWidth={1.8} aria-hidden="true" /> {t("Meu avatar", "My avatar")}
                </button>
              )}
              <button
                onClick={() => { setShowAccount(false); onChangeView("privacidade"); }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-ink transition-colors duration-rapido hover:bg-surface-2"
              >
                <ShieldCheck size={18} strokeWidth={1.8} aria-hidden="true" /> {t("Privacidade e dados", "Privacy & data")}
              </button>
              <button
                onClick={onLogout}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-ink transition-colors duration-rapido hover:bg-surface-2"
              >
                <LogOut size={18} aria-hidden="true" /> {t("Sair", "Sign out")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

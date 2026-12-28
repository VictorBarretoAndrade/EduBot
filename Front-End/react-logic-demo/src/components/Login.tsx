/*
INTEGRAÇÃO (4.2) — Tela de login do frontend React.
Autentica RA (ou nome de usuário) + senha no POST /login do backend; o token
devolvido é guardado pelo api.ts e enviado em todas as chamadas seguintes.

Migration 026 — "Entrar com Google" abre o modo DEMO (components/demoMode/DemoSignIn).

Plano 6 — usabilidade:
  - "Esqueci minha senha": não há e-mail cadastrado nem envio de e-mail; o pedido
    vira um alerta para a coordenação da turma, que gera uma senha temporária.
  - "Esqueci meu RA": onde encontrar o RA e o login pelo nome.
  - mostrar/ocultar senha, aviso de Caps Lock, PT/EN já na entrada, autocomplete
    do navegador e mensagem própria para "muitas tentativas" (429).

O formulário vem primeiro no documento (celular e teclado); a montanha ao lado é a mesma
da página da matéria, com dados de exemplo, e carrega depois.
*/
import { ArrowLeft, ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { FormEvent, KeyboardEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { ApiError, AuthConfig, Session, getAuthConfig, login, requestPasswordReset } from "../services/api";
import { track } from "../services/events";
import { useT } from "../i18n";
import { LearniaLogo } from "./brand/LearniaLogo";
import { RelevoLoader } from "./brand/RelevoLoader";
import { LangSwitch, ThemeToggle } from "./ui/ShellControls";
import { DemoSignIn } from "./demoMode/DemoSignIn";
import { Aviso } from "./entrada/Aviso";
import "./trilha/trilha.css";
import "./entrada/entrada.css";

const CenaLogin = lazy(() => import("./entrada/Cenas").then((m) => ({ default: m.CenaLogin })));

interface LoginProps {
  onLogged: (session: Session) => void;
}

type Mode = "login" | "forgotPassword" | "forgotId" | "resetSent";
interface Erros {
  ra?: string;
  senha?: string;
  geral?: string;
}

const linkClass = "inline-flex min-h-[44px] items-center gap-1.5 text-ink underline underline-offset-4 hover:decoration-2";
const rotuloClass = "mb-1.5 block font-medium text-ink";
// No toque, o foco automático abriria o teclado por cima da tela antes de a pessoa ler.
const comMouse = () => window.matchMedia?.("(pointer: fine)").matches ?? true;

const Girando = () => <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />;

export const Login = ({ onLogged }: LoginProps) => {
  const t = useT();
  const [mode, setMode] = useState<Mode>("login");
  const [ra, setRa] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [erros, setErros] = useState<Erros>({});
  const [loading, setLoading] = useState(false);
  const raRef = useRef<HTMLInputElement>(null);
  const senhaRef = useRef<HTMLInputElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  // Migration 026: com o Google configurado, ele vem primeiro e o RA fica recolhido.
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [showRa, setShowRa] = useState(false);
  useEffect(() => {
    getAuthConfig()
      .then(setConfig)
      .catch(() => setConfig({ google_client_id: null, demo_sem_login: false }));
  }, []);
  const google = Boolean(config?.google_client_id);
  const raEnabled = config?.login_ra !== false;
  const demoSignIn = config && (
    <DemoSignIn
      config={config}
      onLogged={(session) => {
        track("logged_in", "session", session.student_id);
        onLogged(session);
      }}
    />
  );

  const go = (next: Mode) => {
    setErros({});
    setMode(next);
  };

  // Telas sem campo: o foco vai para o título (senão ficaria no botão que sumiu).
  useEffect(() => {
    if (mode === "forgotId" || mode === "resetSent") tituloRef.current?.focus();
  }, [mode]);

  const erroDe = (err: unknown): Erros => {
    if (err instanceof ApiError && err.status === 401)
      return { senha: t("RA, usuário ou senha incorretos. Confira e tente de novo.", "Wrong ID, username or password. Check them and try again.") };
    if (err instanceof ApiError && err.status === 429)
      return { geral: t("Muitas tentativas seguidas. Espere um minuto e tente de novo.", "Too many attempts in a row. Wait a minute and try again.") };
    return { geral: t("Não conseguimos conectar. Tente de novo em instantes.", "We couldn't connect. Please try again in a moment.") };
  };
  const faltaRa = () => t("Digite seu RA ou usuário.", "Enter your student ID or username.");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    const faltas: Erros = {};
    if (!ra.trim()) faltas.ra = faltaRa();
    if (!password) faltas.senha = t("Digite sua senha.", "Enter your password.");
    setErros(faltas);
    if (faltas.ra || faltas.senha) {
      (faltas.ra ? raRef : senhaRef).current?.focus();
      return;
    }
    setLoading(true);
    try {
      const session = await login(ra.trim(), password);
      // D.1: evento de sessão iniciada (o token já foi armazenado por login()).
      track("logged_in", "session", session.student_id);
      onLogged(session);
    } catch (err) {
      const novos = erroDe(err);
      setErros(novos);
      if (novos.senha) senhaRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  const submitReset = async (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (!ra.trim()) {
      setErros({ ra: faltaRa() });
      raRef.current?.focus();
      return;
    }
    setErros({});
    setLoading(true);
    try {
      await requestPasswordReset(ra.trim());
      setMode("resetSent");
    } catch (err) {
      const novos = erroDe(err);
      setErros({ geral: novos.geral ?? novos.senha });
    } finally {
      setLoading(false);
    }
  };

  const onPasswordKey = (event: KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(event.getModifierState?.("CapsLock") ?? false);

  const campoRa = (
    <div>
      <label htmlFor="ra" className={rotuloClass}>{t("RA ou usuário", "Student ID or username")}</label>
      <input
        ref={raRef}
        id="ra"
        name="username"
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={ra}
        onChange={(event) => setRa(event.target.value)}
        className="field"
        autoFocus={comMouse()}
        aria-invalid={Boolean(erros.ra)}
        aria-describedby={erros.ra ? "erro-ra" : undefined}
      />
      {erros.ra && <Aviso id="erro-ra" className="mt-2">{erros.ra}</Aviso>}
    </div>
  );

  const voltar = (
    <button type="button" onClick={() => go("login")} className={`mt-4 ${linkClass}`}>
      <ArrowLeft size={16} aria-hidden="true" /> {t("Voltar para a entrada", "Back to sign in")}
    </button>
  );

  return (
    <div className="entrada">
      <div className="entrada-form">
        <header className="flex min-h-16 items-center justify-between gap-3 px-5 py-2 lg:justify-end lg:px-10">
          <span className="lg:hidden">
            <LearniaLogo height={26} />
          </span>
          {/* Idioma já na entrada: quem não lê português não precisa entrar para trocar. */}
          <div className="entrada-topo flex items-center gap-2.5">
            <LangSwitch />
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-5 pb-8 pt-6 lg:pb-16">
          {mode === "login" && (
            <>
              <h1 className="h-display text-ink">{t("Entrar", "Sign in")}</h1>
              {!config && <RelevoLoader className="mt-6" />}
              {config && google && demoSignIn}
              {config && google && raEnabled && !showRa && (
                <button type="button" onClick={() => setShowRa(true)} className="btn btn-gh mt-4 w-full">
                  {t("Entrar com RA e senha", "Sign in with student ID")}
                </button>
              )}
              {config && raEnabled && (!google || showRa) && (
                <>
                  <p className={google ? "mt-8 text-muted" : "mt-2 text-muted"}>
                    {t("Use a conta da sua instituição.", "Use your school account.")}
                  </p>
                  <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
                    {campoRa}
                    <div>
                      <label htmlFor="password" className={rotuloClass}>{t("Senha", "Password")}</label>
                      <div className="relative">
                        <input
                          ref={senhaRef}
                          id="password"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          onKeyUp={onPasswordKey}
                          onKeyDown={onPasswordKey}
                          onBlur={() => setCapsLock(false)}
                          className="field pr-14"
                          aria-invalid={Boolean(erros.senha)}
                          aria-describedby={[erros.senha ? "erro-senha" : "", capsLock ? "caps-warning" : ""].filter(Boolean).join(" ") || undefined}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((value) => !value)}
                          aria-pressed={showPassword}
                          aria-label={showPassword ? t("Ocultar senha", "Hide password") : t("Mostrar senha", "Show password")}
                          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded text-muted transition-colors duration-rapido hover:text-ink"
                        >
                          {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                        </button>
                      </div>
                      {capsLock && (
                        <Aviso id="caps-warning" alerta={false} className="mt-2">{t("Caps Lock está ativado.", "Caps Lock is on.")}</Aviso>
                      )}
                      {erros.senha && <Aviso id="erro-senha" className="mt-2">{erros.senha}</Aviso>}
                    </div>

                    {erros.geral && <Aviso>{erros.geral}</Aviso>}

                    <button type="submit" aria-busy={loading} className="btn btn-acc btn-lg w-full">
                      {loading && <Girando />}
                      {t("Entrar", "Sign in")}
                      {!loading && <ArrowRight size={18} className="arw" aria-hidden="true" />}
                    </button>
                  </form>

                  <div className="mt-2 flex flex-wrap justify-between gap-x-6">
                    <button type="button" onClick={() => go("forgotPassword")} className={linkClass}>
                      {t("Esqueci minha senha", "Forgot password?")}
                    </button>
                    <button type="button" onClick={() => go("forgotId")} className={linkClass}>
                      {t("Esqueci meu RA", "Forgot student ID?")}
                    </button>
                  </div>
                </>
              )}
              {config && !google && demoSignIn}
              {config && !google && !raEnabled && !config.demo_sem_login && (
                <p role="status" className="mt-4 text-muted">{t("A entrada está indisponível no momento.", "Sign-in is currently unavailable.")}</p>
              )}
              <p className="mt-6 text-sm text-muted">
                {google
                  ? t("Na demonstração, o uso de IA já vem ligado. Você muda isso em “Privacidade e dados”, no menu da conta.",
                      "In the demo, AI is on by default. You can change this under “Privacy & data” in the account menu.")
                  : t("Depois de entrar, você escolhe como seus dados de estudo são usados (LGPD).",
                      "After you sign in, you choose how your study data is used (GDPR/LGPD).")}
              </p>
            </>
          )}

          {mode === "forgotPassword" && (
            <>
              <h1 className="h-display text-ink">{t("Esqueci minha senha", "Forgot your password?")}</h1>
              <p className="mt-3 text-muted">
                {t(
                  "O pedido vai para a coordenação da sua turma, que gera uma senha temporária e entrega a você.",
                  "Your request goes to your class coordinator, who will create a temporary password and give it to you."
                )}
              </p>
              <form onSubmit={submitReset} className="mt-6 space-y-5" noValidate>
                {campoRa}
                {erros.geral && <Aviso>{erros.geral}</Aviso>}
                <button type="submit" aria-busy={loading} className="btn btn-acc btn-lg w-full">
                  {loading && <Girando />}
                  {t("Pedir nova senha", "Request a new password")}
                </button>
              </form>
              {voltar}
            </>
          )}

          {mode === "resetSent" && (
            <div role="status">
              <h1 ref={tituloRef} tabIndex={-1} className="h-display text-ink outline-none">{t("Pedido enviado", "Request sent")}</h1>
              <p className="mt-3 text-muted">
                {t(
                  "Se encontrarmos sua conta, a coordenação da sua turma recebe o pedido e entrega uma senha temporária a você. Depois de entrar, você continua de onde parou.",
                  "If we find your account, your class coordinator will get the request and give you a temporary password. Once you sign in, you'll pick up right where you left off."
                )}
              </p>
              {voltar}
            </div>
          )}

          {mode === "forgotId" && (
            <>
              <h1 ref={tituloRef} tabIndex={-1} className="h-display text-ink outline-none">{t("Esqueci meu RA", "Forgot your student ID?")}</h1>
              <ul className="mt-5 divide-y divide-line border-y border-line text-ink [&>li]:py-4">
                <li>
                  {t("O RA é o seu número de matrícula. Ele está na carteirinha de estudante e no portal acadêmico.",
                     "Your student ID is your enrollment number. It's on your student card and in your school's academic portal.")}
                </li>
                <li>
                  {t("Você também pode entrar com seu nome completo no lugar do RA, do jeito que está no cadastro.",
                     "You can also sign in with your full name instead of the ID, exactly as it was registered.")}
                </li>
                <li>
                  {t("Ainda sem acesso? Procure a secretaria acadêmica ou o professor da sua turma.",
                     "Still can't get in? Contact the registrar's office or your instructor.")}
                </li>
              </ul>
              {voltar}
            </>
          )}
        </main>
      </div>

      <aside className="entrada-cena">
        <div className="px-5 pt-6 lg:px-12 lg:pt-10">
          <span className="hidden lg:block">
            <LearniaLogo height={30} />
          </span>
          <p className="max-w-[600px] text-balance text-xl font-bold text-ink md:text-2xl lg:mt-10 lg:text-4xl">
            {t("Veja onde você parou, o que falta e o que fazer agora.", "See where you are, what's left, and what to do next.")}
          </p>
        </div>
        <Suspense fallback={null}>
          <CenaLogin />
        </Suspense>
      </aside>
    </div>
  );
};

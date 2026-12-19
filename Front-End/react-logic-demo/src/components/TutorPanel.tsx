/*
MELHORIA (Roteiro Cena 4) — Painel do Tutor / Gestão Pedagógica.

Visão de turma + Central de Alertas preventivos. O botão "Analisar turma" roda
as regras do EduBot no servidor (POST /tutor/evaluate) e gera os alertas dos
alunos em risco — o beat "o Engage-Agent envia o plano de retomada e alerta o tutor".
*/
import { AlertTriangle, Bell, Check, Copy, KeyRound, LoaderCircle, RefreshCw, Target, UserPlus, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  MasteryColumn,
  MasteryRow,
  StudentRisk,
  TurmaStudent,
  TutorAlert,
  TutorClassCard,
  TutorScope,
  ackTutorAlert,
  evaluateTurma,
  getTurma,
  getTutorAlerts,
  getTutorClasses,
  getTutorMastery,
  tutorResetPassword
} from "../services/api";
import { useToast } from "./ui/Toast";
import { MasteryHeatmap } from "./MasteryHeatmap";
import { ApprovalQueue } from "./ApprovalQueue";
import { StudentsOverview } from "./StudentsOverview";
import { AddStudentForm } from "./demoMode/AddStudentForm";
import { useLanguage, useT } from "../i18n";
import { RelevoLoader } from "./brand/RelevoLoader";
import { StatusIcon } from "./ui/Relevo";
import { levelLabel, noticeTypeLabel } from "../services/labels";

const severityStyle: Record<string, string> = {
  // Relevo: severidade pelo filete à esquerda (Trilha = alta); o texto fica legível.
  alta: "border-line border-l-2 border-l-trail bg-surface text-ink",
  media: "border-line border-l-2 border-l-ink bg-surface text-ink",
  baixa: "border-line bg-bg text-ink"
};

type Translate = (pt: string, en: string) => string;

// Fase 3 — nomes dos componentes do risco. Cada um pede uma ação diferente do
// professor: "sumiu" se resolve com contato, "errando" com reforço.
export const motivoLabel = (motivo: string, t: Translate): string => {
  if (motivo === "inatividade") return t("sumiu", "inactive");
  if (motivo === "erro_quiz") return t("errando", "high error rate");
  if (motivo === "dominio_caindo") return t("esquecendo", "forgetting");
  if (motivo === "revisoes_vencidas") return t("revisões", "overdue reviews");
  if (motivo === "consumo_baixo") return t("pouco estudo", "low engagement");
  return motivo;
};

/** Texto do tooltip: a composição inteira do score, para o professor auditar. */
export const riscoDetalhe = (risco: StudentRisk, t: Translate): string => {
  const partes = Object.entries(risco.componentes)
    .sort(([, a], [, b]) => b - a)
    // Decimal no formato do idioma ("9,4" em PT; antes saía "9.4").
    .map(([motivo, peso]) => `${motivoLabel(motivo, t)}: ${peso.toLocaleString(t("pt-BR", "en-US"), { maximumFractionDigits: 1 })}`);
  return partes.length
    ? `${t("Risco", "Risk")} ${risco.score}/100 — ${partes.join(" · ")}`
    : t("Sem sinais de risco", "No risk signals");
};

// `demo` (migration 026): coordenador do modo DEMO — libera "Adicionar aluno".
export const TutorPanel = ({ demo = false, scope }: { demo?: boolean; scope: TutorScope }) => {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const { lang } = useLanguage();
  const [alunos, setAlunos] = useState<TurmaStudent[]>([]);
  const [alertas, setAlertas] = useState<TutorAlert[]>([]);
  const [mastery, setMastery] = useState<{ competencias: MasteryColumn[]; matriz: MasteryRow[] } | null>(null);
  const [classInfo, setClassInfo] = useState<TutorClassCard | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const toast = useToast();
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);

  const load = (showSpinner = false) => {
    const reqId = ++reqIdRef.current;
    if (showSpinner) setLoading(true);
    setNotFound(false);
    return Promise.all([
      getTurma(scope),
      getTutorAlerts(scope),
      getTutorMastery(scope).catch(() => null),
      getTutorClasses().catch(() => null)
    ])
      .then(([turma, al, mast, cls]) => {
        if (reqId !== reqIdRef.current) return;
        setAlunos(turma.alunos);
        setAlertas(al.alertas);
        setMastery(mast);
        if (cls) {
          const found = cls.turmas.find(
            (c) => c.class_id === scope.classId && c.subject_id === scope.subjectId
          );
          setClassInfo(found ?? null);
        }
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        } else {
          toast.error(t("Não foi possível carregar o painel da turma.", "Couldn't load the class panel."));
        }
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoading(false);
      });
  };

  useEffect(() => {
    mountedRef.current = true;
    void load(true);
    return () => {
      reqIdRef.current += 1;
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, scope.classId, scope.subjectId]);

  const analisar = async () => {
    setEvaluating(true);
    try {
      const { alertas_criados } = await evaluateTurma(scope);
      if (!mountedRef.current) return;
      toast.success(
        alertas_criados > 0
          ? t(`${alertas_criados} ${alertas_criados === 1 ? "novo alerta gerado" : "novos alertas gerados"} pela Learnia.`, `${alertas_criados} new ${alertas_criados === 1 ? "alert" : "alerts"} from Learnia.`)
          : t("Análise concluída — nenhum aluno novo em zona de risco.", "Analysis complete — no new at-risk students.")
      );
      await load(false);
    } catch {
      if (mountedRef.current) {
        toast.error(t("Não foi possível rodar a análise da turma.", "Couldn't run the class analysis."));
      }
    } finally {
      if (mountedRef.current) setEvaluating(false);
    }
  };

  // A.4: marca o alerta como tratado. Atualiza o estado local (read=true) para
  // sair da contagem de abertos sem recarregar o painel inteiro.
  // Plano 6: "Esqueci minha senha" — a senha temporária aparece UMA vez, aqui.
  const [tempPasswords, setTempPasswords] = useState<Record<number, string>>({});
  const [resetting, setResetting] = useState<number | null>(null);
  const resetPassword = (alertId: number) => {
    setResetting(alertId);
    tutorResetPassword(alertId)
      .then((r) => {
        setTempPasswords((cur) => ({ ...cur, [alertId]: r.senha_temporaria }));
        setAlertas((current) => current.map((a) => (a.alert_id === alertId ? { ...a, read: true } : a)));
      })
      .catch(() => toast.error(t("Não foi possível gerar a senha agora.", "Couldn't create the password right now.")))
      .finally(() => setResetting(null));
  };

  const [treating, setTreating] = useState<Set<number>>(() => new Set());
  const treat = (alertId: number) => {
    if (treating.has(alertId)) return;
    setTreating((prev) => new Set(prev).add(alertId));
    setAlertas((current) => current.map((a) => (a.alert_id === alertId ? { ...a, read: true } : a)));
    ackTutorAlert(alertId)
      .catch(() => {
        setAlertas((current) => current.map((a) => (a.alert_id === alertId ? { ...a, read: false } : a)));
        toast.error(t("Não foi possível marcar o alerta como tratado.", "Couldn't mark the alert as handled."));
      })
      .finally(() => {
        setTreating((prev) => {
          const next = new Set(prev);
          next.delete(alertId);
          return next;
        });
      });
  };

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <RelevoLoader size={44} />
        <span className="sr-only" role="status">{t("Carregando", "Loading")}</span>
      </div>
    );
  }

  if (notFound) {
    return (
      <section className="card space-y-3 p-6" role="alert">
        <p className="font-semibold text-ink">
          {t("Turma não encontrada.", "Class not found.")}
        </p>
        <div>
          <a
            href="#/tutor"
            className="inline-flex items-center text-sm font-semibold text-trail-text underline underline-offset-[3px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {t("← Minhas turmas", "← My classes")}
          </a>
        </div>
      </section>
    );
  }

  const alertasAbertos = alertas.filter((a) => !a.read).length;
  const alunosEmRisco = alunos.filter((a) => a.risco?.em_risco ?? (a.taxa_erro ?? 0) > 0.5).length;

  const valoresDominio: number[] = [];
  if (mastery) {
    for (const row of mastery.matriz) {
      for (const cell of row.celulas) {
        if (cell.p_mastery != null) {
          valoresDominio.push(cell.p_mastery);
        }
      }
    }
  }
  const dominioMedioTurma =
    valoresDominio.length > 0
      ? Math.round((valoresDominio.reduce((acc, v) => acc + v, 0) / valoresDominio.length) * 100)
      : null;

  const periodo = classInfo?.periodo?.trim();
  const subtituloTurma = classInfo
    ? periodo
      ? `${periodo} · ${classInfo.turma}`
      : classInfo.turma
    : null;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <a
            href="#/tutor"
            className="inline-flex items-center text-sm font-semibold text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {t("← Minhas turmas", "← My classes")}
          </a>
          <h1 className="h-display mt-2 text-ink">
            {classInfo?.materia ?? t("Turma", "Class")}
          </h1>
          <p className="mt-1.5 text-muted">
            {subtituloTurma ??
              t(
                "Acompanhe a turma e os alertas preventivos da Learnia.",
                "Monitor your class and early alerts from Learnia."
              )}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {demo && (
            <button
              onClick={() => setAdding((a) => !a)}
              aria-expanded={adding}
              aria-controls={adding ? "add-student-form" : undefined}
              className="btn btn-gh"
            >
              <UserPlus size={18} aria-hidden="true" /> {t("Adicionar aluno", "Add student")}
            </button>
          )}
          <button
            onClick={analisar}
            disabled={evaluating}
            className="btn btn-pri"
          >
            {evaluating ? (
              <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />
            ) : (
              <RefreshCw size={18} aria-hidden="true" />
            )}
            {t("Analisar turma", "Analyze class")}
          </button>
        </div>
      </div>

      {demo && adding && (
        <div id="add-student-form">
          <AddStudentForm
            classId={scope.classId}
            onClose={() => setAdding(false)}
            onCreated={() => {
              void load(false);
            }}
          />
        </div>
      )}

      {/* KPIs rápidos */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-5">
          <div className="k k-muted flex items-center justify-between">{t("Alunos ativos", "Active students")} <Users size={16} strokeWidth={1.8} aria-hidden="true" /></div>
          <div className="mt-3 text-[34px] font-bold leading-none tracking-[-0.04em] text-ink [font-variant-numeric:tabular-nums]">{alunos.length}</div>
        </div>
        <div className="card p-5">
          <div className="k k-muted flex items-center justify-between">{t("Em risco", "At risk")} <AlertTriangle size={16} strokeWidth={1.8} aria-hidden="true" /></div>
          <div className="mt-3 text-[34px] font-bold leading-none tracking-[-0.04em] text-ink [font-variant-numeric:tabular-nums]">
            {/* Fase 3: risco COMPOSTO, calculado no backend (erro + ausência +
                esquecimento + revisões + consumo). Fallback para a regra antiga
                se o backend for anterior à Fase 3. */}
            {alunosEmRisco}
          </div>
        </div>
        <div className="card p-5">
          <div className="k k-muted flex items-center justify-between">{t("Alertas abertos", "Open alerts")} <Bell size={16} strokeWidth={1.8} aria-hidden="true" /></div>
          <div className="mt-3 text-[34px] font-bold leading-none tracking-[-0.04em] text-trail-text [font-variant-numeric:tabular-nums]">{alertasAbertos}</div>
        </div>
        <div className="card p-5">
          <div className="k k-muted flex items-center justify-between">{t("Domínio médio da turma", "Class avg. mastery")} <Target size={16} strokeWidth={1.8} aria-hidden="true" /></div>
          <div className="mt-3 text-[34px] font-bold leading-none tracking-[-0.04em] text-ink [font-variant-numeric:tabular-nums]">
            {dominioMedioTurma != null ? `${dominioMedioTurma}%` : "—"}
          </div>
        </div>
      </div>

      {/* Visão operacional aluno a aluno (largura total: ao lado dos alertas os cards
          ficavam estreitos e os rótulos se sobrepunham) */}
      <StudentsOverview alunos={alunos} mastery={mastery} alertas={alertas} />

      {/* Central de alertas */}
      <div>
        <section className="card p-5" aria-label={t("Central de alertas", "Alert center")}>
          <h2 className="lab">
            <span>{t("Central de alertas", "Alert center")}</span>
            <span>{alertasAbertos} {t("abertos", "open")}</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {alertas.length === 0 && (
              <p className="text-sm text-muted sm:col-span-2 xl:col-span-3">
                {t("Sem alertas. Clique em", "No alerts. Click")} <strong>"{t("Analisar turma", "Analyze class")}"</strong> {t("para a Learnia avaliar os alunos.", "for Learnia to evaluate the students.")}
              </p>
            )}
            {alertas.map((al) => (
              <div key={al.alert_id} className={`rounded border p-3 ${al.read ? "border-line bg-bg text-muted" : severityStyle[al.severity] ?? severityStyle.baixa}`}>
                <div className="k flex items-center justify-between">
                  <span>{noticeTypeLabel(al.type, lang)}</span>
                  <span>{levelLabel(al.severity, lang)}</span>
                </div>
                <p className="mt-1 text-sm font-medium">{al.message}</p>
                {tempPasswords[al.alert_id] && (
                  <div role="status" className="mt-2 rounded border border-mata/50 bg-mata/10 p-2.5 text-sm text-mata">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {t("Senha temporária:", "Temporary password:")}{" "}
                        <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-base font-bold tracking-wider">{tempPasswords[al.alert_id]}</code>
                      </span>
                      <button
                        onClick={() => navigator.clipboard?.writeText(tempPasswords[al.alert_id]).then(() => toast.success(t("Copiada.", "Copied.")))}
                        aria-label={t("Copiar senha temporária", "Copy temporary password")}
                        className="rounded p-1 transition hover:bg-surface"
                      >
                        <Copy size={14} aria-hidden="true" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs">
                      {t("Entregue ao aluno pessoalmente. Ela só aparece agora.", "Give it to the student in person. It's only shown now.")}
                    </p>
                  </div>
                )}
                <div className="mt-2 flex justify-end">
                  {al.type === "redefinir_senha" && !al.read ? (
                    <button
                      onClick={() => resetPassword(al.alert_id)}
                      disabled={resetting === al.alert_id}
                      className="btn btn-gh btn-sm"
                    >
                      {resetting === al.alert_id
                        ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                        : <KeyRound size={14} aria-hidden="true" />}
                      {t("Gerar senha temporária", "Create temporary password")}
                    </button>
                  ) : al.read && !treating.has(al.alert_id) ? (
                    <span className="tag tag-ok">
                      <StatusIcon kind="ok" /> {t("Tratado", "Handled")}
                    </span>
                  ) : (
                    <button
                      onClick={() => treat(al.alert_id)}
                      disabled={treating.has(al.alert_id)}
                      className="btn btn-gh btn-sm"
                    >
                      {treating.has(al.alert_id)
                        ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                        : <Check size={14} aria-hidden="true" />}
                      {t("Marcar como tratado", "Mark as handled")}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* B.5 — fila de aprovação das ações propostas pelo agente */}
      <ApprovalQueue scope={scope} />

      {/* D.6 — heatmap turma × competência (domínio por BKT) */}
      <MasteryHeatmap scope={scope} />
    </section>
  );
};

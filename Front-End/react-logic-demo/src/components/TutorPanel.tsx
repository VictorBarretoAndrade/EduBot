/*
Página da turma (#/turma/:turma/:matéria): quem precisa de quê, e onde a turma trava?

De cima para baixo: os alunos que pedem ação (com o recado a aprovar e o alerta na linha de
cada um), a turma na montanha da matéria e a matriz aluno × competência. "Analisar turma"
roda as regras no servidor (POST /tutor/evaluate) e gera os alertas dos alunos em risco.
*/
import { LoaderCircle, RefreshCw, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  MasteryColumn,
  MasteryRow,
  TurmaStudent,
  TutorClassCard,
  TutorScope,
  evaluateTurma,
  getTurma,
  getTutorAlerts,
  getTutorClasses,
  getTutorMastery,
  getTutorQueue
} from "../services/api";
import { Voltar } from "./ui/Voltar";
import { useToast } from "./ui/Toast";
import { MasteryHeatmap } from "./MasteryHeatmap";
import { OutrosAvisos, StudentsOverview } from "./StudentsOverview";
import { AddStudentForm } from "./demoMode/AddStudentForm";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { RelevoLoader } from "./brand/RelevoLoader";
import { IconeEstado, META, estadoDoValor } from "./ui/Dominio";
import { ErroDeCarga, Numeros } from "./professor/comum";
import { usePendencias } from "./professor/pendencias";
import { errouEmOutra } from "./professor/situacao";
import { AtividadesDaTurma } from "./professor/Atividades";
import { ListaDaTurma } from "./professor/ListaDaTurma";
import { TrilhaTurma } from "./professor/TrilhaTurma";
import { classLabel } from "./SubjectBlock";

/** Aluno → matéria em que ele mais erra. A turma só traz a taxa da matéria pedida, então a
    página pergunta pelas outras; se alguma falhar, o texto fica em "outra matéria". */
const ondeErram = async (scope: TutorScope, turmas: TutorClassCard[]): Promise<Map<number, string>> => {
  const outras = await Promise.all(
    turmas
      .filter((c) => c.class_id === scope.classId && c.subject_id !== scope.subjectId)
      .map((c) =>
        getTurma({ classId: c.class_id, subjectId: c.subject_id })
          .then(({ alunos }) => ({ materia: c.materia, alunos }))
          .catch(() => ({ materia: c.materia, alunos: [] as TurmaStudent[] }))
      )
  );
  // Percorre na ordem das turmas: com taxas iguais, o nome é sempre o mesmo.
  const pior = new Map<number, { taxa: number; materia: string }>();
  for (const { materia, alunos } of outras)
    for (const a of alunos) {
      const taxa = a.taxa_erro ?? 0;
      if (taxa > 0.3 && taxa > (pior.get(a.student_id)?.taxa ?? 0)) pior.set(a.student_id, { taxa, materia });
    }
  return new Map([...pior].map(([id, p]) => [id, p.materia]));
};

// `demo` (migration 026): coordenador do modo DEMO — libera "Adicionar aluno".
export const TutorPanel = ({ demo = false, scope }: { demo?: boolean; scope: TutorScope }) => {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const { lang } = useLanguage();
  const [alunos, setAlunos] = useState<TurmaStudent[]>([]);
  const pend = usePendencias();
  const [materiaDoErro, setMateriaDoErro] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [mastery, setMastery] = useState<{ competencias: MasteryColumn[]; matriz: MasteryRow[] } | null>(null);
  const [titulo, setTitulo] = useState<{ materia?: string; turma?: string; modulos?: number }>({});
  /** Decide só ao abrir: se a lista mudasse de lugar depois do cadastro, ela remontaria e as
      senhas temporárias, que aparecem uma vez, sumiriam da tela. */
  const [vaziaAoAbrir, setVaziaAoAbrir] = useState(false);
  const chave = `${scope.classId}/${scope.subjectId}`;
  const abertaRef = useRef<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const toast = useToast();
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);

  const load = (showSpinner = false) => {
    const reqId = ++reqIdRef.current;
    if (showSpinner) {
      setLoading(true);
      setMateriaDoErro(new Map());
    }
    setNotFound(false);
    setFalhou(false);
    return Promise.all([
      getTurma(scope),
      getTutorAlerts(scope),
      getTutorQueue(scope).catch(() => ({ fila: [] })),
      getTutorMastery(scope).catch(() => null),
      getTutorClasses().catch(() => null)
    ])
      .then(([turma, al, fila, mast, cls]) => {
        if (reqId !== reqIdRef.current) return;
        setAlunos(turma.alunos);
        if (abertaRef.current !== chave) {
          abertaRef.current = chave;
          setVaziaAoAbrir(turma.alunos.length === 0);
        }
        pend.carrega(al.alertas, fila.fila);
        setMastery(mast);
        if (cls) {
          // O par turma e matéria pode não estar na lista (matéria desligada da turma): cada
          // nome vem de qualquer cartão que o tenha.
          const daTurma: TutorClassCard | undefined = cls.turmas.find((c) => c.class_id === scope.classId);
          const daMateria = cls.turmas.find((c) => c.subject_id === scope.subjectId);
          setTitulo({
            materia: daMateria?.materia,
            modulos: daMateria?.modulos,
            turma: daTurma && classLabel(daTurma.turma, daTurma.periodo)
          });
          if (turma.alunos.some(errouEmOutra)) {
            void ondeErram(scope, cls.turmas).then((onde) => {
              if (reqId === reqIdRef.current) setMateriaDoErro(onde);
            });
          }
        }
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        } else if (showSpinner) {
          // Sem dado nenhum: diz que falhou, em vez de mostrar uma turma vazia.
          setFalhou(true);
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
    // Só a turma nova mostra o carregamento: trocar o idioma mantém o que está aberto (as
    // senhas temporárias recém-criadas, por exemplo).
    void load(abertaRef.current !== chave);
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
          ? t("A Learnia abriu ", "Learnia opened ") + plural(alertas_criados, lang, ["novo alerta.", "novos alertas."], ["new alert.", "new alerts."])
          : t("Análise concluída. Nenhum aluno novo precisa de atenção.", "Analysis complete. No new students need attention.")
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

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <RelevoLoader size={44} hint={t("Carregando a turma", "Loading the class")} />
      </div>
    );
  }

  if (notFound) {
    return (
      <section role="alert">
        <h1 className="h-display text-ink">{t("Turma não encontrada", "Class not found")}</h1>
        <p className="mt-2 text-muted">{t("Ela pode ter sido encerrada ou não ser sua.", "It may have ended, or it isn't one of yours.")}</p>
        <a href="#/tutor" className="btn btn-pri mt-5">{t("Ver minhas turmas", "See my classes")}</a>
      </section>
    );
  }

  if (falhou) {
    return <ErroDeCarga tentar={() => void load(true)}>{t("Não foi possível carregar a turma.", "Couldn't load the class.")}</ErroDeCarga>;
  }

  const alertasAbertos = pend.alertas.filter((a) => !a.read).length;
  // Fase 3: risco COMPOSTO, calculado no backend (erro, ausência, esquecimento, revisões e
  // consumo). Sem ele (backend anterior), vale a regra antiga da taxa de erro.
  const precisam = alunos.filter((a) => a.risco?.em_risco ?? (a.taxa_erro ?? 0) > 0.5).length;
  const valores = (mastery?.matriz ?? []).flatMap((r) => r.celulas.flatMap((c) => (c.p_mastery != null ? [c.p_mastery] : [])));
  const dominio = valores.length ? Math.round((100 * valores.reduce((s, v) => s + v, 0)) / valores.length) : null;

  const lista = (
    <ListaDaTurma
      scope={scope}
      alunos={alunos}
      matriz={mastery?.matriz ?? []}
      nome={[titulo.materia, titulo.turma].filter(Boolean).join(" ")}
      mudou={() => void load(false)}
    />
  );

  return (
    <div className="space-y-10">
      <header className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <Voltar href="#/tutor">{t("Minhas turmas", "My classes")}</Voltar>
            <h1 className="h-display text-ink">{titulo.materia ?? t("Turma", "Class")}</h1>
            {titulo.turma && <p className="mt-2 text-muted">{titulo.turma}</p>}
          </div>
          <div data-guia="turma-acoes" className="flex flex-wrap gap-3">
            {demo && (
              <button
                type="button"
                onClick={() => setAdding((a) => !a)}
                aria-expanded={adding}
                aria-controls={adding ? "add-student-form" : undefined}
                className="btn btn-gh"
              >
                <UserPlus size={18} aria-hidden="true" /> {t("Adicionar aluno", "Add student")}
              </button>
            )}
            <button type="button" onClick={analisar} disabled={evaluating} className="btn btn-acc">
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

        <Numeros
          guia="turma-numeros"
          itens={[
            { valor: alunos.length, rotulo: alunos.length === 1 ? t("aluno", "student") : t("alunos", "students") },
            precisam > 0 && { valor: precisam, rotulo: precisam === 1 ? t("precisa de atenção", "needs attention") : t("precisam de atenção", "need attention") },
            alertasAbertos > 0 && { valor: alertasAbertos, rotulo: alertasAbertos === 1 ? t("alerta aberto", "open alert") : t("alertas abertos", "open alerts") },
            dominio != null && {
              valor: <><IconeEstado estado={estadoDoValor(dominio)} className="h-[18px] w-[18px]" />{dominio}</>,
              rotulo: t(`domínio médio (meta\u00a0${META})`, `average mastery (goal\u00a0${META})`)
            }
          ]}
        />
      </header>

      {/* Turma vazia: cadastrar vem primeiro. */}
      {vaziaAoAbrir && lista}
      <StudentsOverview alunos={alunos} matriz={mastery?.matriz ?? []} pend={pend} materiaDoErro={materiaDoErro} />
      <OutrosAvisos alunos={alunos} pend={pend} />
      <AtividadesDaTurma scope={scope} />
      {alunos.length > 0 && <TrilhaTurma alunos={alunos} subjectId={scope.subjectId} modulos={titulo.modulos} />}
      <MasteryHeatmap mastery={mastery} alunos={alunos} />
      {!vaziaAoAbrir && lista}
    </div>
  );
};

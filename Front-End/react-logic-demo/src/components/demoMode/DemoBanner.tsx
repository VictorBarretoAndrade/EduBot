/*
Migration 026 — faixa do modo DEMO ("Student View" do Canvas).

Aparece só nas contas de demonstração que podem trocar de visão (coordenador e
aluno de teste). O botão chama POST /demo/switch, que devolve a sessão da outra
conta do mesmo workspace. "Como funciona?" abre um roteiro curto que mostra como
as peças se ligam: o que o aluno faz vira dado, o modelo de domínio (BKT) e o
risco são recalculados e o Engage-Agent gera alertas no painel do coordenador.
*/
import { ArrowLeftRight, ChevronDown, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { DemoKind, Session, switchDemoView } from "../../services/api";
import { useT } from "../../i18n";
import { safeGet, safeSet } from "../../services/storage";
import { useToast } from "../ui/Toast";

const GUIDE_FLAG = "edubot.demo.guide_seen";

interface DemoBannerProps {
  kind: DemoKind;
  onSwitched: (session: Session) => void;
}

export const DemoBanner = ({ kind, onSwitched }: DemoBannerProps) => {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // O roteiro abre sozinho na primeira visita; depois fica a critério da pessoa.
  const [open, setOpen] = useState(() => safeGet("local", GUIDE_FLAG) !== "1");
  const coord = kind === "coordenador";

  const toggleGuide = () => {
    setOpen((value) => !value);
    safeSet("local", GUIDE_FLAG, "1");
  };

  const switchView = () => {
    setBusy(true);
    safeSet("local", GUIDE_FLAG, "1");
    switchDemoView()
      .then(onSwitched)
      .catch(() => toast.error(t("Não foi possível trocar de visão agora.", "Couldn't switch views right now.")))
      .finally(() => setBusy(false));
  };

  const steps = coord
    ? [
        t("Em “Minhas turmas”, abra uma matéria: os avisos, o risco e o domínio por competência já estão calculados.",
          "In “My classes”, open a course: alerts, risk and mastery per learning outcome are already calculated."),
        t("Clique num aluno para ver o detalhe, ou use “Adicionar aluno” para criar um, com ou sem histórico de exemplo.",
          "Click a student to see the details, or use “Add student” to create one, with or without a sample history."),
        t("Troque para a visão de aluno, estude um módulo e responda o quiz.", "Switch to the student view, study a module and take the quiz."),
        t("Volte e clique em “Analisar turma”: a Learnia reavalia seu aluno de teste e o aviso aparece aqui.",
          "Come back and click “Analyze class”: Learnia re-evaluates your test student and the alert shows up here."),
        t("Em “Criar módulo com IA”, cole o plano de uma aula. A IA monta o módulo; você revisa e publica para as turmas da matéria.",
          "In “Create module with AI”, paste a lesson plan. The AI builds the module; you review it and publish it to the classes taking the course.")
      ]
    : [
        t("Você é o aluno de teste da sua turma de demonstração e começa sem nenhum histórico.",
          "You're the test student of your demo class, and you start with no history."),
        t("Abra uma matéria, leia um módulo e faça o quiz.", "Open a course, read a module and take the quiz."),
        t("Suas respostas mudam o que a Learnia sabe de você em cada competência.",
          "Your answers change what Learnia knows about you in each learning outcome."),
        t("Volte para a visão de coordenador e encontre você na lista da turma.", "Switch back to the coordinator view and find yourself in the class list.")
      ];

  return (
    <div className="border-b border-line bg-surface-2 text-ink">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2 lg:px-10">
        <p className="min-w-0 text-sm">
          {t("Demonstração, na visão de ", "Demo, viewing as ")}
          <strong className="font-semibold">{coord ? t("coordenador", "coordinator") : t("aluno de teste", "test student")}</strong>
          <span className="hidden text-muted lg:inline">
            {t(". Os alunos e os dados são de exemplo e só você vê.", ". Students and data are samples, and only you can see them.")}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleGuide}
            aria-expanded={open}
            aria-controls="demo-guide"
            className="btn btn-sm -ml-3 hover:bg-surface lg:ml-0"
          >
            {t("Como funciona", "How it works")}
            <ChevronDown size={16} className={`transition-transform duration-rapido ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
          <button type="button" onClick={switchView} disabled={busy} aria-busy={busy} className="btn btn-gh btn-sm">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <ArrowLeftRight size={16} aria-hidden="true" />}
            {coord ? t("Ver como aluno", "View as student") : t("Ver como coordenador", "View as coordinator")}
          </button>
        </div>
      </div>
      {open && (
        <ol id="demo-guide" className={`mx-auto grid max-w-[1400px] gap-x-6 gap-y-3 px-5 pb-4 pt-1 text-sm text-ink sm:grid-cols-2 lg:px-10 ${steps.length > 4 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
          {steps.map((step, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="font-semibold" aria-hidden="true">{i + 1}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

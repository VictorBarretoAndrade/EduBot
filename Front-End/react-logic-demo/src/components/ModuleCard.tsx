/*
Um módulo dentro da página da matéria: o conteúdo, as atividades e o quiz DELE, cada
um com a situação do aluno e link direto para o passo (#/modulo/:id/:passo).
*/
import { ArrowRight, BookOpenText, ClipboardList, Trophy } from "lucide-react";
import { ReactNode } from "react";
import { OvaState } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { plural } from "../services/format";
import { moduleProgress } from "../services/subjects";
import { Elev, StatusIcon, StatusKind, StatusTag } from "./ui/Relevo";

const Row = ({ href, icon: Icon, title, detail, status, children }: {
  href: string;
  icon: typeof BookOpenText;
  title: string;
  detail: string;
  status?: { kind: StatusKind; text: string };
  children?: ReactNode;
}) => (
  <li>
    <a
      href={href}
      className="group flex items-center gap-3 px-4 py-3 transition-colors duration-rapido hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
    >
      <Icon size={17} className="shrink-0 text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="num block text-[12px] text-muted">{detail}</span>
      </span>
      {status && <StatusTag kind={status.kind}>{status.text}</StatusTag>}
      <ArrowRight size={15} className="shrink-0 text-ink transition-transform duration-medio ease-subida group-hover:translate-x-1" aria-hidden="true" />
    </a>
    {children}
  </li>
);

export const ModuleCard = ({ ova, index, onOpen }: { ova: OvaState; index: number; onOpen: () => void }) => {
  const t = useT();
  const { lang } = useLanguage();
  const perc = moduleProgress(ova);
  const href = `#/modulo/${ova.ova_id}`;
  const media = ova.recursos.filter((r) => r.tipo === "video" || r.tipo === "podcast").length;
  const activities = ova.recursos.filter((r) => r.tipo === "atividade" || r.tipo === "curso_externo");
  const activitiesDone = activities.filter((r) => r.concluido).length;
  const quiz = ova.quiz;
  const done = { kind: "ok" as const, text: t("Concluído", "Completed") };

  const quizDetail = () => {
    if (!quiz) return t("Teste o que aprendeu", "Check what you learned");
    if (quiz.respondidas > 0)
      return t(
        `${quiz.acertos} de ${quiz.respondidas} ${quiz.respondidas === 1 ? "questão certa" : "questões certas"}`,
        `${quiz.acertos} of ${quiz.respondidas} ${quiz.respondidas === 1 ? "question" : "questions"} correct`
      );
    return quiz.liberado
      ? t("Ainda não feito", "Not taken yet")
      : t(`Leia ${quiz.leitura_minima}% do conteúdo para liberar`, `Read ${quiz.leitura_minima}% of the content to unlock`);
  };

  return (
    <article className="card overflow-hidden" aria-labelledby={`modulo-${ova.ova_id}`}>
      <h3>
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-center gap-4 p-4 text-left transition-colors duration-rapido hover:bg-surface-2"
      >
        <span
          className={`num flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold ${
            ova.completed
              ? "border-mata bg-mata text-on-ink"
              : perc > 0
                ? "border-ink bg-surface text-ink"
                : "border-dashed border-line-strong bg-surface text-muted"
          }`}
          aria-hidden="true"
        >
          {ova.completed ? <span className="h-4 w-4 [&>svg]:h-4 [&>svg]:w-4"><StatusIcon kind="ok" /></span> : index + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className="k k-muted block">{t(`Módulo ${index + 1}`, `Module ${index + 1}`)}</span>
          <span id={`modulo-${ova.ova_id}`} className="block font-semibold text-ink">{ova.ova_name}</span>
          {perc > 0 && !ova.completed && <Elev value={perc} small className="mt-3 max-w-[280px]" />}
        </span>
        <ArrowRight size={18} className="shrink-0 text-ink transition-transform duration-medio ease-subida group-hover:translate-x-1" aria-hidden="true" />
      </button>
      </h3>

      <ul className="divide-y divide-line border-t border-line">
        <Row
          href={href}
          icon={BookOpenText}
          title={t("Conteúdo", "Content")}
          detail={[
            perc > 0 ? t(`${perc}% lido`, `${perc}% read`) : t("Não iniciado", "Not started"),
            media > 0 ? plural(media, lang, ["vídeo ou áudio", "vídeos e áudios"], ["video or audio", "videos and audio"]) : ""
          ].filter(Boolean).join(" · ")}
          status={ova.completed ? done : undefined}
        />
        {activities.length > 0 && (
          <Row
            href={`${href}/atividades`}
            icon={ClipboardList}
            title={t("Atividades", "Activities")}
            detail={t(`${activitiesDone} de ${activities.length} concluídas`, `${activitiesDone} of ${activities.length} completed`)}
            status={activitiesDone === activities.length ? { ...done, text: t("Concluídas", "Completed") } : undefined}
          >
            <ul className="space-y-1.5 pb-3 pl-12 pr-4 text-sm text-muted">
              {activities.map((a) => (
                <li key={a.resource_id} className="flex items-start gap-2">
                  <span className={`mt-1 h-3 w-3 shrink-0 [&>svg]:h-3 [&>svg]:w-3 ${a.concluido ? "text-mata" : "rounded-full border border-line-strong"}`} aria-hidden="true">
                    {a.concluido && <StatusIcon kind="ok" />}
                  </span>
                  <span className="min-w-0">
                    {a.titulo}
                    <span className="sr-only">{a.concluido ? t(" (concluída)", " (completed)") : t(" (pendente)", " (pending)")}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Row>
        )}
        {/* Backend antigo não manda `quiz`: a linha aparece sem números. */}
        <Row
          href={`${href}/quiz`}
          icon={Trophy}
          title="Quiz"
          detail={quizDetail()}
          status={quiz && quiz.acertos > 0 ? { kind: "ok", text: t("Feito", "Taken") } : undefined}
        />
      </ul>
    </article>
  );
};

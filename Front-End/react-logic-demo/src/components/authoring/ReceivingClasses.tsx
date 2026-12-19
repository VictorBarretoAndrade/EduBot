import { useT } from "../../i18n";
import { AuthoringSubject, AuthoringSubjectClass } from "../../services/authoring";

interface ReceivingClassesProps {
  subject?: AuthoringSubject;
  published?: boolean;
}

const formatClassLabel = (cls: AuthoringSubjectClass): string => {
  const periodo = cls.periodo?.trim();
  return periodo ? `${periodo} · ${cls.nome}` : cls.nome;
};

export const ReceivingClasses = ({ subject, published = false }: ReceivingClassesProps) => {
  const t = useT();
  if (!subject) return null;

  const classes = subject.classes ?? [];

  if (published) {
    if (classes.length === 0) return null;
    return (
      <div className="mt-2 text-xs">
        <p className="font-semibold text-ink">
          {t("Já disponível para:", "Now available to:")}
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
          {classes.map((cls) => (
            <li key={cls.class_id}>{formatClassLabel(cls)}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded border border-line bg-surface-2 px-3 py-2 text-xs">
      {classes.length > 0 ? (
        <>
          <p className="font-semibold text-ink">
            {t("Turmas que vão receber este OVA:", "Classes that will receive this module:")}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
            {classes.map((cls) => (
              <li key={cls.class_id}>{formatClassLabel(cls)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-muted">
          {t(
            "Todos os alunos do curso que têm esta matéria vão receber o OVA.",
            "All students taking this course will receive the module."
          )}
        </p>
      )}
    </div>
  );
};

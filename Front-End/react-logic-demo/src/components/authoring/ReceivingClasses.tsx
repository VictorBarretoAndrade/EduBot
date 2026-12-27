import { useT } from "../../i18n";
import { AuthoringSubject } from "../../services/authoring";
import { classLabel } from "../SubjectBlock";

interface ReceivingClassesProps {
  subject?: AuthoringSubject;
  published?: boolean;
}

export const ReceivingClasses = ({ subject, published = false }: ReceivingClassesProps) => {
  const t = useT();
  if (!subject) return null;

  const classes = subject.classes ?? [];

  const nomes = classes.map((cls) => classLabel(cls.nome, cls.periodo)).join(", ");

  if (published) {
    if (classes.length === 0) return null;
    return <p className="mt-1 text-muted">{t(`Já disponível para: ${nomes}.`, `Now available to: ${nomes}.`)}</p>;
  }

  return (
    <p className="mt-1.5 text-sm text-muted">
      {classes.length > 0
        ? t(`Vai para: ${nomes}.`, `Goes to: ${nomes}.`)
        : t("Vai para todos os alunos do curso que têm esta matéria.", "Goes to all students taking this course.")}
    </p>
  );
};

/*
Plano 6 — curso externo com certificado (Cisco Networking Academy).

O aluno abre o curso no site da Cisco, conclui e envia o certificado em PDF. O
Engage-Agent avalia o arquivo (hoje de forma simulada, ver services/certificates
no backend) e, se for o certificado certo, o recurso conta como concluído.
*/
import { Check, ExternalLink, FileUp, LoaderCircle, TriangleAlert } from "lucide-react";
import { ChangeEvent, useRef, useState } from "react";
import { ApiError, CertificateState, ExternalCourse, uploadCertificate } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { formatDate } from "../services/format";

interface ExternalCourseCardProps {
  course: ExternalCourse;
  onApproved?: () => void;
}

export const ExternalCourseCard = ({ course, onApproved }: ExternalCourseCardProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const [cert, setCert] = useState<CertificateState>(course.certificado);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const approved = cert.status === "aprovado";

  const send = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    if (file.type && file.type !== "application/pdf") {
      setError(t("Envie o certificado em PDF.", "Please upload the certificate as a PDF."));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError(t("O PDF passa de 5 MB.", "The PDF is larger than 5 MB."));
      return;
    }
    setSending(true);
    try {
      const result = await uploadCertificate(course.resource_id, file);
      setCert(result);
      if (result.status === "aprovado") onApproved?.();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 413
        ? t("O PDF passa de 5 MB.", "The PDF is larger than 5 MB.")
        : t("Não foi possível enviar agora. Tente de novo.", "Couldn't upload right now. Please try again."));
    } finally {
      setSending(false);
    }
  };

  const recusado = Boolean(error) || cert.status === "recusado";
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="text-lg font-semibold text-ink">{course.titulo}</div>
          <div className="mt-0.5 text-sm text-muted">
            {t("Curso gratuito da Cisco Networking Academy, com certificado.",
               "Free Cisco Networking Academy course with a certificate.")}
          </div>
        </div>
        {approved && (
          <span className="tag tag-ok">
            <Check strokeWidth={2.4} aria-hidden="true" /> {t("Certificado aprovado", "Certificate approved")}
          </span>
        )}
      </div>

      {!approved && (
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-ink">
          <li>{t("Faça o curso no site da Cisco.", "Take the course on Cisco's website.")}</li>
          <li>{t("Ao terminar, baixe o certificado em PDF.", "When you finish, download your certificate as a PDF.")}</li>
          <li>{t("Envie o PDF aqui. A Learnia confere o certificado.", "Upload the PDF here. Learnia will check it.")}</li>
        </ol>
      )}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {course.url && (
          <a href={course.url} target="_blank" rel="noopener noreferrer" className="btn btn-gh">
            {t("Abrir o curso na Cisco", "Open the course on Cisco")}
            <ExternalLink size={16} aria-hidden="true" />
            <span className="sr-only">{t("(abre em outra aba)", "(opens in a new tab)")}</span>
          </a>
        )}
        {!approved && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={send}
              aria-label={t(`Enviar certificado de ${course.titulo}`, `Upload certificate for ${course.titulo}`)}
            />
            <button type="button" onClick={() => inputRef.current?.click()} disabled={sending} aria-busy={sending} className="btn btn-pri">
              {sending ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <FileUp size={18} aria-hidden="true" />}
              {sending ? t("Conferindo…", "Checking…") : t("Enviar certificado", "Upload certificate")}
            </button>
          </>
        )}
      </div>

      {(cert.feedback || error) && (
        <div role="status" className="mt-4 flex items-start gap-2 text-sm text-ink">
          {recusado
            ? <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            : <Check size={16} strokeWidth={2.4} className="mt-0.5 shrink-0 text-mata" aria-hidden="true" />}
          <span>
            {error ?? cert.feedback}
            {!error && cert.enviado_em && (
              <span className="block text-muted">
                {t("Enviado em", "Submitted on")} {formatDate(cert.enviado_em.slice(0, 10), lang)}
                {cert.mock ? t(", avaliação de demonstração", ", demo review") : ""}
              </span>
            )}
          </span>
        </div>
      )}
    </div>
  );
};

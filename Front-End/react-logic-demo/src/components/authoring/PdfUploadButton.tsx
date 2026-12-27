/*
Botão acessível de envio de PDF para extração local de texto no navegador (pdf.js).
Exibe progresso de leitura por página, avisos de truncamento e erros por código.
*/
import { FileUp, LoaderCircle } from "lucide-react";
import { ChangeEvent, useId, useState } from "react";
import { useLanguage, useT } from "../../i18n";
import { formatNumber, plural } from "../../services/format";
import { PdfTextError, extractPdfText } from "../../services/pdfText";
import { Aviso } from "../entrada/Aviso";

export const MAX_SOURCE_TEXT_CHARS = 200_000;

export interface PdfExtractedMeta {
  fileName: string;
  pages: number;
  pagesRead: number;
}

interface PdfUploadButtonProps {
  onText: (text: string, meta: PdfExtractedMeta) => void;
  disabled?: boolean;
}

export const PdfUploadButton = ({ onText, disabled = false }: PdfUploadButtonProps) => {
  const t = useT();
  const inputId = useId();

  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isDisabled = disabled || reading;

  const messageForCode = (code: PdfTextError["code"]): string => {
    switch (code) {
      case "not_pdf":
        return t("Escolha um arquivo PDF.", "Choose a PDF file.");
      case "too_big":
        return t("O PDF passa de 25 MB.", "The PDF exceeds 25 MB.");
      case "no_text":
        return t(
          "Este PDF não tem texto selecionável (parece escaneado). Cole o texto manualmente.",
          "This PDF has no selectable text (it appears to be scanned). Paste the text manually."
        );
      case "read_failed":
      default:
        return t("Não foi possível ler o PDF.", "Could not read the PDF.");
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;

    setError(null);
    setWarning(null);
    setProgress({ page: 0, total: 0 });
    setReading(true);

    try {
      const result = await extractPdfText(file, (page, total) => {
        setProgress({ page, total });
      });

      let finalText = result.text;
      const warnings: string[] = [];

      if (result.pagesRead < result.pages) {
        warnings.push(
          t(
            `O PDF tem ${result.pages} páginas; só as primeiras ${result.pagesRead} páginas foram lidas.`,
            `The PDF has ${result.pages} pages; only the first ${result.pagesRead} pages were read.`
          )
        );
      }

      if (finalText.length > MAX_SOURCE_TEXT_CHARS) {
        finalText = finalText.slice(0, MAX_SOURCE_TEXT_CHARS);
        warnings.push(
          t(
            "O texto extraído passou de 200.000 caracteres e foi cortado nesse limite.",
            "The extracted text exceeded 200,000 characters and was truncated to that limit."
          )
        );
      }

      setWarning(warnings.length > 0 ? warnings.join(" ") : null);
      onText(finalText, {
        fileName: file.name,
        pages: result.pages,
        pagesRead: result.pagesRead
      });
    } catch (err) {
      if (err instanceof PdfTextError) {
        setError(messageForCode(err.code));
      } else {
        setError(t("Não foi possível ler o PDF.", "Could not read the PDF."));
      }
    } finally {
      setReading(false);
      setProgress(null);
      inputEl.value = "";
    }
  };

  const progressText =
    reading && progress
      ? progress.total > 0
        ? t(
            `Lendo página ${progress.page} de ${progress.total}…`,
            `Reading page ${progress.page} of ${progress.total}…`
          )
        : t("Abrindo PDF…", "Opening PDF…")
      : "";

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div>
        <input
          id={inputId}
          type="file"
          accept="application/pdf,.pdf"
          disabled={isDisabled}
          onChange={handleFileChange}
          className="peer sr-only"
        />
        <label
          htmlFor={inputId}
          aria-disabled={isDisabled || undefined}
          className={`btn btn-gh btn-sm peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-trail ${
            isDisabled ? "pointer-events-none cursor-not-allowed border-line bg-surface-2 text-muted" : "cursor-pointer"
          }`}
        >
          {reading ? (
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          ) : (
            <FileUp size={16} aria-hidden="true" />
          )}
          <span>{t("Enviar PDF", "Upload PDF")}</span>
        </label>
      </div>

      <div
        role="status"
        aria-live="polite"
        className={
          reading
            ? "text-sm text-muted"
            : warning
              ? ""
              : "sr-only"
        }
      >
        {reading ? (
          <span>{progressText}</span>
        ) : warning ? (
          <Aviso alerta={false}>{warning}</Aviso>
        ) : (
          ""
        )}
      </div>

      {error && <Aviso>{error}</Aviso>}
    </div>
  );
};

/** Embaixo do texto do material: de onde ele veio, se foi cortado e quanto do limite já usou. */
export const RodapeMaterial = ({ id, texto, pdf, cortado }: { id: string; texto: string; pdf: PdfExtractedMeta | null; cortado: boolean }) => {
  const { t, lang } = useLanguage();
  return (
    <div id={id} className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-muted">
      <span className="min-w-0">
        {pdf &&
          t(
            `Texto de ${pdf.fileName} (${plural(pdf.pagesRead, "pt", ["página", "páginas"], ["page", "pages"])}).`,
            `Text from ${pdf.fileName} (${plural(pdf.pagesRead, "en", ["página", "páginas"], ["page", "pages"])}).`
          )}
        {cortado && ` ${t("Passou do limite: o final foi cortado.", "Over the limit: the end was cut off.")}`}
      </span>
      <span>
        {t(
          `${formatNumber(texto.length, lang)} de ${formatNumber(MAX_SOURCE_TEXT_CHARS, lang)} caracteres`,
          `${formatNumber(texto.length, lang)} of ${formatNumber(MAX_SOURCE_TEXT_CHARS, lang)} characters`
        )}
      </span>
    </div>
  );
};

/*
Extração do texto de um PDF NO NAVEGADOR (pdf.js), para o material de apoio da
autoria. O arquivo nunca sai da máquina do professor: só o texto extraído vai à
API, pelo mesmo campo `source_text` de sempre. Assim o servidor não precisa de
dependência nova nem processa PDF de terceiros.

O pdf.js (~1 MB) só é baixado quando o professor escolhe um arquivo.
*/

export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_PDF_PAGES = 300;

export class PdfTextError extends Error {
  constructor(public code: "not_pdf" | "too_big" | "no_text" | "read_failed", message: string) {
    super(message);
  }
}

export interface PdfTextResult {
  text: string;
  pages: number;
  /** Páginas lidas (pode ser menor que `pages` se passar de MAX_PDF_PAGES). */
  pagesRead: number;
}

/** Junta os itens de texto de uma página em linhas (quebra quando o y muda). */
function pageToText(items: { str?: string; hasEOL?: boolean; transform?: number[] }[]): string {
  let out = "";
  let lastY: number | null = null;
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const y = it.transform ? it.transform[5] : null;
    if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && !out.endsWith("\n")) out += "\n";
    out += it.str;
    if (it.hasEOL) out += "\n";
    else if (it.str && !it.str.endsWith(" ")) out += " ";
    if (y !== null) lastY = y;
  }
  return out
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractPdfText(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<PdfTextResult> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) throw new PdfTextError("not_pdf", "O arquivo não é um PDF.");
  if (file.size > MAX_PDF_BYTES) throw new PdfTextError("too_big", "O PDF passa de 25 MB.");

  let doc;
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const data = new Uint8Array(await file.arrayBuffer());
    doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  } catch {
    throw new PdfTextError("read_failed", "Não foi possível ler o PDF.");
  }

  const total = doc.numPages;
  const pagesRead = Math.min(total, MAX_PDF_PAGES);
  const parts: string[] = [];
  try {
    for (let i = 1; i <= pagesRead; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      parts.push(pageToText(content.items as { str?: string; hasEOL?: boolean; transform?: number[] }[]));
      page.cleanup();
      onProgress?.(i, pagesRead);
    }
  } finally {
    void doc.destroy();
  }

  const text = parts.filter(Boolean).join("\n\n").trim();
  if (text.replace(/\s/g, "").length < 40) {
    // PDF escaneado (só imagem): sem OCR no navegador.
    throw new PdfTextError("no_text", "O PDF não tem texto selecionável (parece escaneado).");
  }
  return { text, pages: total, pagesRead };
}

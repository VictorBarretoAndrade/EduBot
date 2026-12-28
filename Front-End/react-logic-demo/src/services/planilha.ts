/* Planilhas CSV: baixar para o Excel e ler o que ele salva. */

/** Aspas dobradas e apóstrofo no que começaria uma fórmula (nomes vêm de fora). */
export const csvCell = (value: string | number): string => {
  const text = String(value);
  const formula = typeof value === "string" && /^[=+\-@\t\r]/.test(text);
  return `"${(formula ? `'${text}` : text).replace(/"/g, '""')}"`;
};

export const baixaPlanilha = (arquivo: string, linhas: (string | number)[][]): void => {
  const csv = linhas.map((l) => l.map(csvCell).join(";")).join("\r\n");
  // BOM: o Excel abre o UTF-8 com os acentos certos.
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = arquivo;
  link.click();
  URL.revokeObjectURL(url);
};

/** O Excel em português salva CSV em Windows-1252; os outros, em UTF-8. */
export const textoDaPlanilha = (bytes: ArrayBuffer): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
};

/** "Computação Quântica 2024.2" → "computacao-quantica-2024-2", para nome de arquivo. */
export const nomeDeArquivo = (texto: string): string =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "turma";

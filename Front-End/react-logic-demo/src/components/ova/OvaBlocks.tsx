/*
Renderização unificada dos blocos de conteúdo de um OVA (legados e gerados por IA).
Garante acessibilidade (ícone + rótulo textual nos destaques, nunca apenas cor;
região de código navegável por teclado; fórmulas em MathML, que o leitor de tela lê).
*/
import { AlertTriangle, BookOpenText, Info, Lightbulb } from "lucide-react";
import { useT } from "../../i18n";
import { juntaConta } from "../../services/format";
import { CalloutVariant, OvaBlock } from "../../services/ovaContent";
import { Accordion } from "./Accordion";
import { Carousel } from "./Carousel";
import { Formula } from "./Formula";

export interface OvaBlockViewProps {
  block: OvaBlock;
  onInteract?: (label: string) => void;
}

const ICONE: Record<CalloutVariant, typeof Info> = {
  atencao: AlertTriangle,
  exemplo: BookOpenText,
  dica: Lightbulb,
  nota: Info
};

const NOME: Record<CalloutVariant, [pt: string, en: string]> = {
  atencao: ["Atenção", "Warning"],
  exemplo: ["Exemplo", "Example"],
  dica: ["Dica", "Tip"],
  nota: ["Nota", "Note"]
};

const noop = (_label: string) => {
  /* sem callback de interação (ex.: modo pré-visualização) */
};

export const OvaBlockView = ({ block, onInteract }: OvaBlockViewProps) => {
  const t = useT();

  switch (block.kind) {
    case "paragraph":
      return <p className="leitura">{juntaConta(block.text)}</p>;

    case "image":
      return (
        <img
          src={block.src}
          alt={block.alt ?? ""}
          loading="lazy"
          className="mx-auto max-h-[420px] w-full rounded object-contain"
        />
      );

    case "carousel":
      return <Carousel items={block.items} onInteract={onInteract ?? noop} />;

    case "accordion":
      return <Accordion items={block.items} onInteract={onInteract ?? noop} />;

    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          className={`${
            block.ordered ? "list-decimal" : "list-disc"
          } leitura space-y-2 pl-6`}
        >
          {block.items.map((item, idx) => (
            <li key={idx}>{juntaConta(item)}</li>
          ))}
        </ListTag>
      );
    }

    case "callout": {
      const Icon = ICONE[block.variant] ?? Info;
      const nomes = NOME[block.variant] ?? NOME.nota;
      const variantLabel = t(...nomes);
      // Título igual ao rótulo ("Exemplo: Exemplo"), em qualquer idioma, não se repete.
      const titulo = block.title?.trim() ?? "";
      const calloutTitle = nomes.some((n) => n.toLowerCase() === titulo.toLowerCase()) ? "" : titulo;
      return (
        <aside
          aria-label={calloutTitle ? `${variantLabel}: ${calloutTitle}` : variantLabel}
          className={`rounded border bg-surface-2 px-5 py-4 text-ink ${block.variant === "atencao" ? "border-ink" : "border-line"}`}
        >
          <p className="mb-1 flex items-start gap-2 font-semibold">
            <Icon size={18} aria-hidden="true" className="mt-[3px] shrink-0" />
            <span>{calloutTitle ? `${variantLabel}: ${calloutTitle}` : variantLabel}</span>
          </p>
          <p className="max-w-[70ch]">{juntaConta(block.text)}</p>
        </aside>
      );
    }

    case "code":
      return (
        <div className="overflow-hidden rounded border border-line-strong bg-surface-2 text-ink">
          {block.language && (
            <div className="border-b border-line bg-surface px-4 py-1.5 font-mono text-xs text-muted">
              {block.language}
            </div>
          )}
          <pre
            tabIndex={0}
            className="overflow-x-auto p-4 font-mono text-sm leading-relaxed text-ink"
          >
            <code>{block.text}</code>
          </pre>
        </div>
      );

    case "formula":
      return <Formula latex={block.latex} />;

    default:
      return null;
  }
};

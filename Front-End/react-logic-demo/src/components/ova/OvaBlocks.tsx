/*
Renderização unificada dos blocos de conteúdo de um OVA (legados e gerados por IA).
Garante acessibilidade (ícone + rótulo textual nos destaques, nunca apenas cor;
região de código navegável por teclado; fórmulas com aria-label descritivo).
*/
import { AlertTriangle, BookOpenText, Info, Lightbulb } from "lucide-react";
import { useT } from "../../i18n";
import { CalloutVariant, OvaBlock } from "../../services/ovaContent";
import { Accordion } from "./Accordion";
import { Carousel } from "./Carousel";

export interface OvaBlockViewProps {
  block: OvaBlock;
  onInteract?: (label: string) => void;
}

interface CalloutStyle {
  icon: typeof Info;
  boxClass: string;
  headerClass: string;
}

const CALLOUT_STYLES: Record<CalloutVariant, CalloutStyle> = {
  atencao: {
    icon: AlertTriangle,
    boxClass: "border-l-2 border-trail py-2 pl-4 text-ink",
    headerClass: "text-trail-text"
  },
  exemplo: {
    icon: BookOpenText,
    boxClass: "rounded border border-line border-l-2 border-l-ink bg-surface-2 p-5 text-ink",
    headerClass: "text-ink"
  },
  dica: {
    icon: Lightbulb,
    boxClass: "rounded border border-line border-l-2 border-l-mata bg-surface-2 p-5 text-ink",
    headerClass: "text-mata"
  },
  nota: {
    icon: Info,
    boxClass: "rounded border border-line border-l-2 border-l-line-strong bg-surface-2 p-5 text-ink",
    headerClass: "text-muted"
  }
};

const noop = (_label: string) => {
  /* sem callback de interação (ex.: modo pré-visualização) */
};

export const OvaBlockView = ({ block, onInteract }: OvaBlockViewProps) => {
  const t = useT();

  switch (block.kind) {
    case "paragraph":
      return <p className="max-w-[70ch] text-[17px] leading-[1.65] text-ink">{block.text}</p>;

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
          } max-w-[70ch] space-y-2 pl-6 text-[17px] leading-[1.65] text-ink`}
        >
          {block.items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ListTag>
      );
    }

    case "callout": {
      const style = CALLOUT_STYLES[block.variant] ?? CALLOUT_STYLES.nota;
      const Icon = style.icon;
      const variantLabel =
        block.variant === "atencao"
          ? t("Atenção", "Warning")
          : block.variant === "exemplo"
            ? t("Exemplo", "Example")
            : block.variant === "dica"
              ? t("Dica", "Tip")
              : t("Nota", "Note");
      // Título igual ao rótulo da variante ("Exemplo · Exemplo") não se repete.
      const calloutTitle =
        block.title && block.title.trim().toLowerCase() !== variantLabel.toLowerCase() ? block.title : undefined;
      return (
        <aside
          aria-label={calloutTitle ? `${variantLabel}: ${calloutTitle}` : variantLabel}
          className={style.boxClass}
        >
          <div className={`mb-2 flex flex-wrap items-center gap-2 text-sm font-bold ${style.headerClass}`}>
            <Icon size={18} aria-hidden="true" className="shrink-0" />
            <span className="font-mono text-[11.5px] font-medium uppercase tracking-[0.1em]">{variantLabel}</span>
            {calloutTitle && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-base font-bold normal-case tracking-normal text-ink">{calloutTitle}</span>
              </>
            )}
          </div>
          <p className="max-w-[70ch] text-[16px] leading-[1.65] text-ink">{block.text}</p>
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
      return (
        <div className="overflow-x-auto rounded border border-line bg-surface-2 px-4 py-3 text-center">
          <code
            aria-label={t(`Fórmula: ${block.latex}`, `Formula: ${block.latex}`)}
            className="font-mono text-base text-ink"
          >
            {block.latex}
          </code>
        </div>
      );

    default:
      return null;
  }
};

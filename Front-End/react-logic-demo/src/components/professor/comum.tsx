/* Peças pequenas das telas do professor e da coordenação. */
import { KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
import { ApiError } from "../../services/api";
import { type Lang, useT } from "../../i18n";
import "./professor.css";

/** O servidor explica o erro em português; em inglês (ou sem explicação) vale o texto da tela. */
export const mensagemDoServidor = (err: unknown, lang: Lang): string | null =>
  lang === "pt" && err instanceof ApiError && err.status >= 400 && err.status < 500 && err.message.includes(" ") ? err.message : null;

export interface ItemNumero {
  valor: ReactNode;
  rotulo: string;
}

/** Números em uma linha, sem cartão (os mesmos de "Meu progresso"). */
export const Numeros = ({ itens, guia }: { itens: (ItemNumero | false | null)[]; guia?: string }) => (
  <dl data-guia={guia} className="grid grid-cols-2 gap-x-6 gap-y-5 sm:flex sm:flex-wrap sm:gap-x-8 lg:gap-x-12">
    {itens.map((i) => i && (
      <div key={i.rotulo} className="flex flex-col-reverse justify-end">
        <dt className="text-sm text-muted">{i.rotulo}</dt>
        <dd className="flex items-center gap-2 text-xl font-bold text-ink">{i.valor}</dd>
      </div>
    ))}
  </dl>
);

/** Mostra os primeiros `n`; o resto abre com um botão. Nunca esconde um item só. O botão some
    ao abrir, então o foco vai para o primeiro item que apareceu. */
export const useCorte = <I,>(lista: I[], n: number, rotulo: (resto: number) => string): [I[], ReactNode] => {
  const [tudo, setTudo] = useState(false);
  const abriu = useRef<{ lista: Element; antes: number } | null>(null);
  useEffect(() => {
    const a = abriu.current;
    abriu.current = null;
    const novo = a?.lista.children[a.antes] as HTMLElement | undefined;
    if (!novo) return;
    const alvo = novo.querySelector<HTMLElement>("a, button");
    if (!alvo) novo.tabIndex = -1;
    (alvo ?? novo).focus({ preventScroll: true });
  }, [tudo]);
  if (tudo || lista.length <= n + 1) return [lista, null];
  const abre = (botao: HTMLElement) => {
    // A lista cortada é a última antes do botão (tabela ou <ul>), sem contar as de dentro de uma linha.
    const antes = [...(botao.closest("section")?.querySelectorAll("tbody, ul") ?? [])].filter(
      (l) => !l.parentElement?.closest("li, tr") && l.compareDocumentPosition(botao) & Node.DOCUMENT_POSITION_FOLLOWING
    );
    const ultima = antes[antes.length - 1];
    if (ultima) abriu.current = { lista: ultima, antes: ultima.children.length };
    setTudo(true);
  };
  return [
    lista.slice(0, n),
    <button key="mais" type="button" onClick={(e) => abre(e.currentTarget)} className="btn btn-gh btn-sm mt-3">
      {rotulo(lista.length - n)}
    </button>
  ];
};

export const ErroDeCarga = ({ children, tentar }: { children: ReactNode; tentar?: () => void }) => {
  const t = useT();
  return (
    <div role="alert">
      <p className="text-ink">{children}</p>
      {tentar && <button type="button" onClick={tentar} className="btn btn-pri mt-4">{t("Tentar de novo", "Try again")}</button>}
    </div>
  );
};

/** Abas da página (setas, Home e End mudam de aba). */
export const Abas = <I extends string>({ abas, aba, muda, rotulo, children }: {
  abas: { id: I; nome: string }[];
  aba: I;
  muda: (id: I) => void;
  rotulo: string;
  children: ReactNode;
}) => {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const tecla = (e: KeyboardEvent, i: number) => {
    const n = abas.length;
    const alvo = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (alvo === null) return;
    e.preventDefault();
    muda(abas[alvo].id);
    refs.current[alvo]?.focus();
  };
  return (
    <div>
      <div role="tablist" aria-label={rotulo} className="abas">
        {abas.map((a, i) => (
          <button
            key={a.id}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="tab"
            id={`tab-${a.id}`}
            aria-selected={aba === a.id}
            aria-controls={`panel-${a.id}`}
            tabIndex={aba === a.id ? 0 : -1}
            onClick={() => muda(a.id)}
            onKeyDown={(e) => tecla(e, i)}
          >
            {a.nome}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${aba}`} aria-labelledby={`tab-${aba}`} className="mt-8 space-y-10">
        {children}
      </div>
    </div>
  );
};

/*
MELHORIA — Limite de erro (Error Boundary).

Sem isto, qualquer exceção em um componente derrubava a tela inteira para um
branco silencioso. Agora um erro de render é capturado e mostra uma tela de
recuperação com botão de recarregar, em vez de quebrar todo o app.
*/
import { TriangleAlert } from "lucide-react";
import { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Erro não tratado na interface:", error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    // Fora do LanguageProvider (envolve o app inteiro): lê o idioma salvo direto.
    let en = false;
    try {
      en = window.localStorage.getItem("edubot.lang") === "en";
    } catch {
      /* storage bloqueado: fica em PT */
    }
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center bg-bg p-6 text-center">
        <TriangleAlert className="text-ink" size={40} strokeWidth={1.6} aria-hidden="true" />
        <h1 className="h-display mt-4 text-ink">{en ? "Something went wrong" : "Algo deu errado"}</h1>
        <p className="mt-2 max-w-md text-muted">
          {en
            ? "This screen ran into an unexpected error. Reload the page to try again."
            : "Esta tela teve um erro inesperado. Recarregue a página para tentar de novo."}
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn btn-pri mt-6">
          {en ? "Reload the page" : "Recarregar a página"}
        </button>
      </div>
    );
  }
}

import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(_error: Error): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Erro inesperado na interface do J Sampaio Postos", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="global-error-page" role="alert">
          <section className="global-error-card" aria-labelledby="global-error-title">
            <AlertTriangle size={42} aria-hidden="true" />
            <h1 id="global-error-title">Algo não saiu como esperado</h1>
            <p>
              O sistema encontrou um erro ao abrir esta tela. Atualize a página
              para tentar novamente.
            </p>
            <button
              onClick={() => window.location.reload()}
            >
              <RotateCcw size={16} aria-hidden="true" />
              Atualizar página
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;

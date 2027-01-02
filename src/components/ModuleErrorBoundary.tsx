import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { captureModuleError, type TelemetryModule } from "@/lib/sentry";

interface ModuleErrorBoundaryProps {
  module: TelemetryModule;
  title?: string;
  description?: string;
  children: ReactNode;
  onRetry?: () => void;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ModuleErrorBoundary extends Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  override state: ModuleErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: unknown): ModuleErrorBoundaryState {
    const msg =
      error instanceof Error
        ? error.message
        : "Ocurrió un error inesperado al renderizar este módulo.";
    return {
      hasError: true,
      message: msg,
    };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    captureModuleError(this.props.module, error, {
      componentStackLength: info.componentStack?.length ?? 0,
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: "" });
    this.props.onRetry?.();
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="rounded-xl border border-amber-300 bg-card p-6 text-foreground shadow-xs"
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-300">
            <AlertTriangle className="size-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="text-base font-bold text-foreground">
              {this.props.title ?? "Error al mostrar este módulo"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {this.props.description ??
                "El resto de tu sesión y tus borradores locales siguen protegidos. Puedes reintentar sin perder datos."}
            </p>
            {this.state.message && (
              <p className="break-words rounded bg-muted/50 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
                {this.state.message}
              </p>
            )}
            <div className="pt-2">
              <Button
                type="button"
                size="sm"
                onClick={this.handleReset}
                className="min-h-[40px] gap-1.5 bg-primary text-white hover:bg-[#0B63CE]"
              >
                <RotateCcw className="size-4" />
                Reintentar
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpRight, MessageCircle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface QuotaLimitModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceLabel: "atletas" | "entrenadores";
  currentCount: number;
  maxLimit: number;
  planLabel: string;
  clubName?: string;
}

export function QuotaLimitModal({
  open,
  onOpenChange,
  resourceLabel,
  currentCount,
  maxLimit,
  planLabel,
  clubName,
}: QuotaLimitModalProps) {
  const upgradeUrl = `https://wa.me/584128503939?text=${encodeURIComponent(
    `Hola, el club ${clubName ?? ""} alcanzó el límite de ${resourceLabel} (${currentCount}/${maxLimit}) en su ${planLabel} y quiero solicitar un upgrade.`
  )}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <ShieldAlert className="size-5 text-amber-500" />
            Límite de tu plan alcanzado
          </DialogTitle>
          <DialogDescription>
            Tu club está utilizando{" "}
            <strong>
              {currentCount} / {maxLimit}
            </strong>{" "}
            {resourceLabel} permitidos en el <strong>{planLabel}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-muted-foreground space-y-1.5">
          <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Creación bloqueada temporalmente por cuota</span>
          </div>
          <p>
            Tus registros existentes siguen intactos y disponibles. Para ampliar la capacidad de {resourceLabel},
            solicita una actualización de plan.
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          <Button asChild className="gap-1.5">
            <a href={upgradeUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="size-4" />
              Solicitar Upgrade
              <ArrowUpRight className="size-3.5" />
            </a>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/contacto">Contacto</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

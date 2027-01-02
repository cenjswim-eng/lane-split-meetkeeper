import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  LEGAL_LAST_UPDATED,
  LEGAL_VERSIONS,
  recordLegalAcceptances,
  type LegalDocumentType,
} from "@/lib/legal";

export function LegalReacceptanceModal({
  open,
  userId,
  clubId,
  missingTypes,
  onAccepted,
  onSignOut,
}: {
  open: boolean;
  userId: string;
  clubId?: string | null;
  missingTypes: LegalDocumentType[];
  onAccepted: () => void;
  onSignOut: () => Promise<void> | void;
}) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleConfirm() {
    if (!checked || busy) return;
    setBusy(true);
    try {
      const typesToSave: LegalDocumentType[] = missingTypes.length
        ? missingTypes
        : ["terms", "privacy"];
      await recordLegalAcceptances({
        userId,
        clubId: clubId ?? null,
        documentTypes: typesToSave,
      });
      toast.success("Aceptación legal registrada.");
      onAccepted();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "No se pudo registrar la aceptación legal."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="w-[calc(100%-2rem)] max-w-lg rounded-xl [&>button]:hidden"
      >
        <DialogHeader>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-accent">
            <ShieldCheck className="size-4" />
            <span>Actualización legal obligatoria</span>
          </div>
          <DialogTitle className="text-xl text-foreground">
            Revisa y acepta los Términos y Política de Privacidad vigentes
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Hemos actualizado nuestras políticas de protección de datos de menores (LOPNNA / COPPA / GDPR-K), roles de tratamiento y seguridad técnica. Debes aceptar las versiones vigentes para continuar operando en tu club.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-lg border border-border bg-muted/50 p-3.5 text-xs text-muted-foreground">
          <p className="font-mono text-[11px] text-foreground">
            Términos: {LEGAL_VERSIONS.terms} · Privacidad: {LEGAL_VERSIONS.privacy} · Actualizado: {LEGAL_LAST_UPDATED}
          </p>
          <div className="flex flex-wrap gap-4">
            <Link
              to="/terminos"
              target="_blank"
              className="font-semibold text-accent underline underline-offset-4"
            >
              Leer Términos de uso →
            </Link>
            <Link
              to="/privacidad"
              target="_blank"
              className="font-semibold text-accent underline underline-offset-4"
            >
              Leer Política de Privacidad →
            </Link>
          </div>
        </div>

        <label className="flex items-start gap-2.5 rounded-lg border border-border bg-card p-3 text-xs leading-relaxed text-foreground">
          <Checkbox
            checked={checked}
            disabled={busy}
            onCheckedChange={(v) => setChecked(v === true)}
            aria-label="Acepto los Términos de uso y la Política de Privacidad vigentes"
            className="mt-0.5"
          />
          <span>
            He leído y acepto los <strong>Términos de uso ({LEGAL_VERSIONS.terms})</strong> y la{" "}
            <strong>Política de Privacidad ({LEGAL_VERSIONS.privacy})</strong>, incluyendo mis obligaciones como
            responsable de los datos y autorizaciones parentales de atletas menores de edad.
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void onSignOut()}
            className="text-xs text-muted-foreground"
          >
            Cerrar sesión
          </Button>
          <Button
            type="button"
            disabled={!checked || busy}
            onClick={() => void handleConfirm()}
            className="min-h-[44px] bg-primary font-semibold text-white hover:bg-[#0B63CE]"
          >
            {busy && <LoaderCircle className="animate-spin" />}
            Aceptar y continuar al panel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

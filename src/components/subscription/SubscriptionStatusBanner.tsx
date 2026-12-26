import { AlertTriangle, MessageCircle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { useClubSubscription } from "@/hooks/useClubSubscription";
import { isSuperAdminRole } from "@/lib/tenant-rbac";

export function SubscriptionStatusBanner() {
  const { club, role } = useAuthClub();
  const sub = useClubSubscription();

  if (!club || isSuperAdminRole(role)) return null;
  if (!sub.isExpired && sub.subscriptionStatus !== "past_due" && sub.subscriptionStatus !== "suspended") {
    return null;
  }

  const renewUrl = `https://wa.me/584128503939?text=${encodeURIComponent(
    `Hola, quiero renovar la suscripción del club ${club.name} (${club.federation_code || "sin código"}) que figura en estado ${sub.subscriptionStatus}.`
  )}`;

  return (
    <div
      role="region"
      aria-label="Estado de suscripción del club"
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm"
    >
      <div className="flex items-start gap-2.5">
        {sub.subscriptionStatus === "suspended" ? (
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
        ) : (
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
        )}
        <div>
          <p className="font-semibold text-foreground">
            {sub.subscriptionStatus === "suspended"
              ? "Suscripción suspendida — Modo solo lectura activo"
              : "Tu período de suscripción venció o tiene pago pendiente — Modo solo lectura activo"}
          </p>
          <p className="text-xs text-muted-foreground">
            Puedes consultar todo tu historial, atletas y reportes PDF. Renueva tu plan para volver a crear o editar registros.
          </p>
        </div>
      </div>

      <Button asChild size="sm" className="min-h-[40px] gap-1.5 font-semibold shrink-0">
        <a href={renewUrl} target="_blank" rel="noopener noreferrer">
          <MessageCircle className="size-4" />
          Renovar suscripción
        </a>
      </Button>
    </div>
  );
}

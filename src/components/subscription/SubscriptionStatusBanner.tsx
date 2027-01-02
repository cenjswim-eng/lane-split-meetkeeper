import { useEffect, useState } from "react";
import { AlertTriangle, BellRing, CalendarClock, MessageCircle, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { useClubSubscription } from "@/hooks/useClubSubscription";
import { isSuperAdminRole } from "@/lib/tenant-rbac";
import {
  buildClubRenewalWhatsAppUrl,
  classifyRenewalUrgency,
  dismissPreventiveBannerToday,
  formatRenewalDate,
  getRenewalCountdownLabel,
  isPreventiveBannerDismissed,
  markRenewalModalSeenToday,
  shouldShowDailyRenewalModal,
} from "@/lib/subscription-reminders";

export function SubscriptionStatusBanner() {
  const { club, role } = useAuthClub();
  const sub = useClubSubscription();
  const [dismissedToday, setDismissedToday] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const urgency = classifyRenewalUrgency({
    isExpired: sub.isExpired,
    subscriptionStatus: sub.subscriptionStatus,
    daysRemaining: sub.daysRemaining,
  });

  useEffect(() => {
    if (!club || isSuperAdminRole(role)) return;
    if (urgency === "preventive") {
      setDismissedToday(isPreventiveBannerDismissed(club.id, sub.currentPeriodEnd));
    } else {
      setDismissedToday(false);
    }

    if (
      shouldShowDailyRenewalModal({
        clubId: club.id,
        urgency,
        role,
        periodEnd: sub.currentPeriodEnd,
      })
    ) {
      setModalOpen(true);
    }
  }, [club, role, urgency, sub.currentPeriodEnd]);

  if (!club || isSuperAdminRole(role)) return null;
  if (urgency === "none") return null;

  const renewUrl = buildClubRenewalWhatsAppUrl({
    clubName: club.name,
    federationCode: club.federation_code,
    planLabel: sub.planLabel,
    daysRemaining: sub.daysRemaining,
    currentPeriodEnd: sub.currentPeriodEnd,
    urgency,
  });
  const expiryDateText = formatRenewalDate(sub.currentPeriodEnd);
  const countdownText = getRenewalCountdownLabel(sub.daysRemaining);

  const showBanner = !(urgency === "preventive" && dismissedToday);

  function closeDailyModal() {
    if (club) {
      markRenewalModalSeenToday(club.id, sub.currentPeriodEnd);
    }
    setModalOpen(false);
  }

  return (
    <>
      {showBanner && (
        <div
          role="region"
          aria-label="Estado y recordatorio de suscripción del club"
          className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-xs shadow-xs sm:text-sm ${
            urgency === "expired"
              ? "border-red-500/40 bg-red-50/90 text-foreground"
              : urgency === "urgent"
              ? "border-amber-500/50 bg-amber-500/12 text-foreground"
              : "border-accent/30 bg-secondary text-foreground"
          }`}
        >
          <div className="flex min-w-0 items-start gap-3">
            {sub.subscriptionStatus === "suspended" ? (
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
                <ShieldAlert className="size-4.5" />
              </span>
            ) : urgency === "expired" || urgency === "urgent" ? (
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <AlertTriangle className="size-4.5" />
              </span>
            ) : (
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-card text-accent">
                <CalendarClock className="size-4.5" />
              </span>
            )}

            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-foreground">
                  {urgency === "expired"
                    ? sub.subscriptionStatus === "suspended"
                      ? "Suscripción suspendida — Modo solo lectura activo"
                      : "Tu período de suscripción venció — Modo solo lectura activo"
                    : `Recordatorio de renovación · ${countdownText}`}
                </p>
                <Badge
                  variant="outline"
                  className={
                    urgency === "expired"
                      ? "border-red-300 bg-card text-red-700"
                      : urgency === "urgent"
                      ? "border-amber-300 bg-card text-amber-300"
                      : "border-accent/30 bg-card text-accent"
                  }
                >
                  {sub.planLabel}
                  {sub.currentPeriodEnd ? ` · Vence ${expiryDateText}` : ""}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {urgency === "expired"
                  ? "Puedes consultar todo tu historial, atletas y reportes PDF. Renueva tu plan para volver a crear o editar registros."
                  : "Renueva antes de la fecha límite para mantener activas las inscripciones Hy-Tek, asistencia en piscina y edición de atletas. Tus datos históricos siempre quedan guardados."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {urgency === "preventive" && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Ocultar recordatorio por hoy"
                className="h-9 gap-1 text-xs text-muted-foreground hover:bg-card/95 hover:text-foreground"
                onClick={() => {
                  dismissPreventiveBannerToday(club.id, sub.currentPeriodEnd);
                  setDismissedToday(true);
                }}
              >
                <X className="size-3.5" />
                Ocultar hoy
              </Button>
            )}
            <Button
              asChild
              size="sm"
              className={`min-h-[40px] gap-1.5 font-semibold ${
                urgency === "preventive"
                  ? "bg-primary text-white hover:bg-[#0B63CE]"
                  : "bg-amber-600 text-white hover:bg-amber-700"
              }`}
            >
              <a href={renewUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="size-4" />
                {urgency === "expired" ? "Renovar suscripción" : "Renovar plan"}
              </a>
            </Button>
          </div>
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={(o) => (!o ? closeDailyModal() : setModalOpen(true))}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl border-border bg-card">
          <DialogHeader>
            <div className="mb-2 inline-flex w-fit items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-300">
              <BellRing className="size-3.5" />
              {countdownText}
            </div>
            <DialogTitle className="text-xl font-bold text-foreground">
              Tu plan está por vencer
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              El <strong>{sub.planLabel}</strong> de <strong>{club.name}</strong> finaliza el{" "}
              <strong className="text-foreground">{expiryDateText}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 rounded-xl border border-border bg-background/60 p-4 text-xs leading-relaxed text-muted-foreground">
            <p className="font-semibold text-foreground">¿Qué ocurre si se vence la fecha límite?</p>
            <p>
              Tu cuenta pasará automáticamente a <strong>modo solo lectura</strong> hasta que registremos la renovación: no perderás atletas, historial de tiempos, asistencia ni reportes PDF.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="outline" onClick={closeDailyModal}>
              Recordarme mañana
            </Button>
            <Button
              asChild
              className="gap-1.5 bg-primary hover:bg-[#0B63CE]"
              onClick={closeDailyModal}
            >
              <a href={renewUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="size-4" />
                Renovar por WhatsApp
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

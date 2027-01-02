import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BellRing,
  CheckCircle2,
  Copy,
  Edit3,
  LoaderCircle,
  Mail,
  MessageCircle,
  RotateCcw,
  Send,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AdminClubOverviewRow } from "@/lib/subscription-quotas";
import {
  buildCustomReminderWhatsAppUrl,
  DEFAULT_EXPIRED_REMINDER_TEMPLATE,
  DEFAULT_REMINDER_TEMPLATE,
  formatRenewalDate,
  getRenewalCountdownLabel,
  REMINDER_TEMPLATE_PLACEHOLDERS,
  renderRenewalReminderMessage,
  selectClubsDueForReminderWindow,
  TWO_DAY_REMINDER_DAYS,
} from "@/lib/subscription-reminders";
import { sendSubscriptionReminderEmail } from "@/lib/subscription-reminders.functions";

interface RenewalRemindersPanelProps {
  clubs: AdminClubOverviewRow[];
  onSent?: () => Promise<void> | void;
}

const LEAD_DAY_OPTIONS = [
  { days: 2, label: "≈ 2 días" },
  { days: 3, label: "3 días" },
  { days: 5, label: "5 días" },
  { days: 7, label: "7 días" },
] as const;

export function RenewalRemindersPanel({ clubs, onSent }: RenewalRemindersPanelProps) {
  const sendEmailFn = useServerFn(sendSubscriptionReminderEmail);

  const [leadDays, setLeadDays] = useState<number>(TWO_DAY_REMINDER_DAYS);
  const [includeExpired, setIncludeExpired] = useState(false);
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  const [template, setTemplate] = useState<string>(DEFAULT_REMINDER_TEMPLATE);
  const [customMessages, setCustomMessages] = useState<Record<string, string>>({});
  const [editingClubId, setEditingClubId] = useState<string | null>(null);
  const [whatsappTargets, setWhatsappTargets] = useState<Record<string, string>>({});
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({});
  const [sentIds, setSentIds] = useState<Record<string, string>>({});
  const [bulkSending, setBulkSending] = useState(false);

  const dueClubs = useMemo(
    () => selectClubsDueForReminderWindow(clubs, leadDays, includeExpired),
    [clubs, leadDays, includeExpired]
  );

  const twoDayUrgentCount = useMemo(
    () => selectClubsDueForReminderWindow(clubs, TWO_DAY_REMINDER_DAYS, false).length,
    [clubs]
  );

  const sendableClubs = useMemo(
    () => dueClubs.filter((c) => Boolean(c.admin_email) && !sentIds[c.id]),
    [dueClubs, sentIds]
  );

  function getMessageForClub(club: AdminClubOverviewRow & { urgency: string }): string {
    if (customMessages[club.id] !== undefined) return customMessages[club.id]!;
    const activeTpl =
      club.urgency === "expired" && template === DEFAULT_REMINDER_TEMPLATE
        ? DEFAULT_EXPIRED_REMINDER_TEMPLATE
        : template;
    return renderRenewalReminderMessage(activeTpl, club);
  }

  function insertPlaceholder(token: string) {
    setTemplate((prev) => `${prev}${prev.endsWith(" ") || !prev ? "" : " "}${token}`);
  }

  async function handleSendEmail(club: AdminClubOverviewRow & { daysRemaining: number | null; urgency: string }) {
    if (!club.admin_email) {
      toast.error(`${club.name} no tiene correo de administrador registrado.`);
      return;
    }
    setSendingIds((prev) => ({ ...prev, [club.id]: true }));
    try {
      const message = getMessageForClub(club).trim();
      if (message.length < 10) {
        toast.error("El mensaje debe tener al menos 10 caracteres.");
        return;
      }
      await sendEmailFn({
        data: {
          clubId: club.id,
          clubName: club.name,
          recipientEmail: club.admin_email,
          planLabel: `Plan ${club.plan_type.toUpperCase()}`,
          currentPeriodEnd: club.current_period_end,
          daysRemaining: club.daysRemaining,
          message,
        },
      });
      setSentIds((prev) => ({ ...prev, [club.id]: new Date().toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" }) }));
      toast.success(`Recordatorio enviado por correo a ${club.admin_email}.`);
      await onSent?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo enviar el correo recordatorio.");
    } finally {
      setSendingIds((prev) => ({ ...prev, [club.id]: false }));
    }
  }

  async function handleSendBulk() {
    if (!sendableClubs.length) {
      toast.info("No hay clubes pendientes con correo en esta ventana.");
      return;
    }
    if (
      !window.confirm(
        `¿Enviar el mensaje recordatorio por correo a ${sendableClubs.length} club(es) próximos a vencer (ventana ≤ ${leadDays} días)?`
      )
    ) {
      return;
    }
    setBulkSending(true);
    let sent = 0;
    let failed = 0;
    for (const club of sendableClubs) {
      try {
        await sendEmailFn({
          data: {
            clubId: club.id,
            clubName: club.name,
            recipientEmail: club.admin_email!,
            planLabel: `Plan ${club.plan_type.toUpperCase()}`,
            currentPeriodEnd: club.current_period_end,
            daysRemaining: club.daysRemaining,
            message: getMessageForClub(club).trim(),
          },
        });
        setSentIds((prev) => ({ ...prev, [club.id]: new Date().toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" }) }));
        sent++;
      } catch {
        failed++;
      }
    }
    setBulkSending(false);
    if (sent > 0) {
      toast.success(`Se enviaron ${sent} recordatorio(s) por correo${failed ? ` (${failed} con error)` : ""}.`);
      await onSent?.();
    } else {
      toast.error("No se pudo enviar ningún correo. Verifica la configuración de correo en el servidor.");
    }
  }

  return (
    <section
      id="recordatorios-vencimiento"
      className="space-y-4 rounded-xl border border-amber-500/35 bg-card p-5 shadow-xs"
    >
      {/* Encabezado del apartado */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
            <BellRing className="size-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-foreground">
                Recordatorios de Vencimiento
              </h2>
              <Badge
                variant="outline"
                className={
                  twoDayUrgentCount > 0
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                }
              >
                {twoDayUrgentCount > 0
                  ? `${twoDayUrgentCount} en ventana de ≈ 2 días`
                  : "Sin vencimientos en ≈ 2 días"}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Envía un mensaje personalizado por <strong>Correo</strong> o <strong>WhatsApp</strong> cuando una suscripción esté a punto de vencer (predeterminado: <strong>2 días antes</strong>).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowTemplateEditor((v) => !v)}
            className="gap-1.5"
          >
            <Settings2 className="size-4" />
            {showTemplateEditor ? "Ocultar plantilla" : "Editar plantilla"}
          </Button>
          {sendableClubs.length > 0 && (
            <Button
              type="button"
              size="sm"
              disabled={bulkSending}
              onClick={() => void handleSendBulk()}
              className="gap-1.5"
            >
              {bulkSending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
              Enviar correo a todos ({sendableClubs.length})
            </Button>
          )}
        </div>
      </div>

      {/* Filtros de ventana de días */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ventana de días antes del vencimiento">
          {LEAD_DAY_OPTIONS.map((opt) => (
            <Button
              key={opt.days}
              type="button"
              size="sm"
              variant={leadDays === opt.days ? "default" : "outline"}
              onClick={() => setLeadDays(opt.days)}
              className="h-8 text-xs"
            >
              {opt.label}
            </Button>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
          <input
            type="checkbox"
            checked={includeExpired}
            onChange={(e) => setIncludeExpired(e.target.checked)}
            className="size-4 rounded border-input accent-primary"
          />
          Incluir ya vencidos / suspendidos
        </label>
      </div>

      {/* Editor de plantilla de mensaje */}
      {showTemplateEditor && (
        <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="renewal-template-editor" className="text-xs font-semibold uppercase tracking-wide text-foreground">
              Plantilla base del mensaje recordatorio
            </Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 text-xs text-muted-foreground"
              onClick={() => {
                setTemplate(DEFAULT_REMINDER_TEMPLATE);
                setCustomMessages({});
                toast.success("Plantilla restaurada.");
              }}
            >
              <RotateCcw className="size-3.5" />
              Restaurar predeterminada
            </Button>
          </div>
          <Textarea
            id="renewal-template-editor"
            rows={4}
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            className="bg-background/80 text-xs leading-relaxed"
            placeholder="Escribe el mensaje recordatorio..."
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground mr-1">Insertar variable:</span>
            {REMINDER_TEMPLATE_PLACEHOLDERS.map((p) => (
              <button
                key={p.token}
                type="button"
                onClick={() => insertPlaceholder(p.token)}
                className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-accent transition-colors hover:bg-secondary"
              >
                {p.token} <span className="font-sans text-muted-foreground">({p.label})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Listado de clubes en la ventana */}
      {dueClubs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
          <CheckCircle2 className="mx-auto mb-2 size-7 text-emerald-400" />
          <p className="text-sm font-medium text-foreground">
            Ningún club vence en los próximos {leadDays} día(s)
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Puedes ampliar la ventana a 5 o 7 días para planificar recordatorios preventivos.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {dueClubs.map((club) => {
            const msg = getMessageForClub(club);
            const isEditing = editingClubId === club.id;
            const isSending = Boolean(sendingIds[club.id]);
            const sentAt = sentIds[club.id];
            const isCriticalWindow = club.daysRemaining !== null && club.daysRemaining <= 2 && club.daysRemaining >= 0;

            const badgeCls =
              club.urgency === "expired"
                ? "border-destructive/50 bg-destructive/15 text-destructive"
                : isCriticalWindow
                ? "border-amber-500/50 bg-amber-500/20 text-amber-300"
                : "border-sky-500/40 bg-sky-500/15 text-sky-300";

            return (
              <article
                key={club.id}
                className="space-y-3 rounded-lg border border-border bg-muted/30 p-4 transition-colors hover:border-accent/40"
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {club.federation_code ? `[${club.federation_code}] ` : ""}
                        {club.name}
                      </span>
                      <Badge variant="outline" className={`text-[11px] ${badgeCls}`}>
                        {getRenewalCountdownLabel(club.daysRemaining)}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        Plan {club.plan_type.toUpperCase()}
                      </Badge>
                      {sentAt && (
                        <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/15 text-[11px] text-emerald-300">
                          <CheckCircle2 className="mr-1 size-3" />
                          Enviado {sentAt}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Vence: <span className="font-mono text-foreground">{formatRenewalDate(club.current_period_end)}</span>
                      {" · "}
                      Correo: <span className="text-foreground">{club.admin_email || "Sin correo registrado"}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Input
                      type="tel"
                      placeholder="WhatsApp (ej. 58412...)"
                      value={whatsappTargets[club.id] ?? ""}
                      onChange={(e) =>
                        setWhatsappTargets((prev) => ({ ...prev, [club.id]: e.target.value }))
                      }
                      aria-label={`Número de WhatsApp de ${club.name}`}
                      className="h-8 w-44 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 text-xs"
                      onClick={() => setEditingClubId(isEditing ? null : club.id)}
                    >
                      <Edit3 className="size-3.5" />
                      {isEditing ? "Listo" : "Editar"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 text-xs"
                      onClick={async () => {
                        await navigator.clipboard.writeText(msg);
                        toast.success(`Mensaje copiado para ${club.name}.`);
                      }}
                    >
                      <Copy className="size-3.5" />
                      Copiar
                    </Button>
                    <Button size="sm" asChild className="h-8 gap-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700">
                      <a
                        href={buildCustomReminderWhatsAppUrl(msg, whatsappTargets[club.id])}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <MessageCircle className="size-3.5" />
                        WhatsApp
                      </a>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSending || !club.admin_email}
                      onClick={() => void handleSendEmail(club)}
                      className="h-8 gap-1 text-xs"
                    >
                      {isSending ? <LoaderCircle className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />}
                      Enviar correo
                    </Button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-1.5">
                    <Textarea
                      rows={3}
                      value={msg}
                      onChange={(e) =>
                        setCustomMessages((prev) => ({ ...prev, [club.id]: e.target.value }))
                      }
                      className="bg-background/80 text-xs leading-relaxed"
                    />
                    {customMessages[club.id] !== undefined && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-[11px] text-muted-foreground"
                        onClick={() =>
                          setCustomMessages((prev) => {
                            const next = { ...prev };
                            delete next[club.id];
                            return next;
                          })
                        }
                      >
                        Volver a la plantilla general
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="rounded-md border border-border/70 bg-background/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    {msg}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">
        Nota: el correo automático diario se sigue ejecutando en segundo plano vía Edge Function (<code>check-expiring-subscriptions</code>). Este apartado te permite revisar y enviar avisos directos cuando falten aproximadamente 2 días.
      </p>
    </section>
  );
}

import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { DEFAULT_RENEWAL_WHATSAPP, formatRenewalDate, getRenewalCountdownLabel } from './subscription-reminders';

const sendReminderSchema = z.object({
  clubId: z.string().uuid(),
  clubName: z.string().trim().min(1).max(160),
  recipientEmail: z.email().max(254),
  planLabel: z.string().trim().min(1).max(60),
  currentPeriodEnd: z.string().max(64).nullable(),
  daysRemaining: z.number().int().min(-3650).max(3650).nullable(),
  message: z.string().trim().min(10).max(2000),
});

const SEND_COOLDOWN_MS = 60_000;
const recentSends = new Map<string, number>();

export const sendSubscriptionReminderEmail = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => sendReminderSchema.parse(input))
  .handler(async ({ context, data }) => {
    // Solo el dueño principal o un superadmin puede disparar recordatorios de suscripción.
    const [ownerRes, superRes] = await Promise.all([
      context.supabase.rpc('is_app_owner'),
      (context.supabase.rpc as any)('is_superadmin'),
    ]);
    const isAuthorized = Boolean(ownerRes.data) || (!superRes.error && Boolean(superRes.data));
    if (!isAuthorized) {
      throw new Error('Solo el superadministrador puede enviar recordatorios de suscripción.');
    }

    const dedupeKey = `${data.clubId}:${data.recipientEmail.toLowerCase()}`;
    const now = Date.now();
    const lastSent = recentSends.get(dedupeKey) ?? 0;
    if (now - lastSent < SEND_COOLDOWN_MS) {
      throw new Error('Ya se envió un recordatorio a este club hace menos de un minuto.');
    }

    const daysLabel = getRenewalCountdownLabel(data.daysRemaining);
    const expiryLabel = formatRenewalDate(data.currentPeriodEnd);
    const renewText = encodeURIComponent(
      `Hola, quiero renovar ${data.planLabel} de ${data.clubName} (vence: ${expiryLabel}).`
    );
    const renewUrl = `https://wa.me/${DEFAULT_RENEWAL_WHATSAPP}?text=${renewText}`;

    const { sendTemplateEmail } = await import('./email-templates/send-email');
    const dayBucket = new Date(now).toISOString().slice(0, 10);
    const result = await sendTemplateEmail('subscription-reminder', data.recipientEmail, {
      templateData: {
        clubName: data.clubName,
        planLabel: data.planLabel,
        expiryLabel,
        daysLabel,
        message: data.message,
        renewUrl,
      },
      idempotencyKey: `manual-renewal-${data.clubId}-${dayBucket}-${Math.floor(now / SEND_COOLDOWN_MS)}`,
    });

    if (!result.sent) {
      throw new Error('El destinatario tiene bloqueada la recepción de correos.');
    }

    recentSends.set(dedupeKey, now);

    // Registrar auditoría en subscription_alerts_log y actualizar last_renewal_alert_at (best-effort)
    try {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      await Promise.all([
        (supabaseAdmin as any)
          .from('clubs')
          .update({ last_renewal_alert_at: new Date(now).toISOString() })
          .eq('id', data.clubId),
        (supabaseAdmin as any).from('subscription_alerts_log').insert({
          club_id: data.clubId,
          recipient_email: data.recipientEmail,
          alert_type: 'manual_2day_reminder',
          days_remaining: data.daysRemaining ?? 0,
          period_end_snapshot: data.currentPeriodEnd ?? new Date(now).toISOString(),
          status: 'sent',
        }),
      ]);
    } catch {
      // No fallar si la migración 0057 aún no está aplicada
    }

    return { ok: true, sentTo: data.recipientEmail };
  });

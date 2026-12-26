import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

interface ExpiringClubRow {
  club_id: string;
  club_name: string;
  federation_code: string;
  plan_type: string;
  subscription_status: "active" | "trialing";
  current_period_end: string;
  days_remaining: number;
  last_renewal_alert_at: string | null;
  admin_user_id: string | null;
  admin_email: string | null;
  admin_name: string;
}

function safeCompareSecret(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const enc = new TextEncoder();
  const a = enc.encode(provided);
  const b = enc.encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatCaracasDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-VE", {
    timeZone: "America/Caracas",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

async function sendResendEmail(params: {
  apiKey: string;
  from: string;
  to: string[];
  subject: string;
  html: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: params.from,
        to: params.to,
        subject: params.subject,
        html: params.html,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: (data as { message?: string }).message ?? `HTTP ${res.status}` };
    }
    return { ok: true, id: String((data as { id?: string }).id ?? "") };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

function buildClubReminderEmail(club: ExpiringClubRow, whatsappNumber: string): string {
  const expiryLabel = formatCaracasDate(club.current_period_end);
  const waText = encodeURIComponent(
    `Hola, quiero renovar la suscripción de ${club.club_name} (${club.federation_code || club.plan_type}) que vence el ${expiryLabel}.`
  );
  const waUrl = `https://wa.me/${whatsappNumber}?text=${waText}`;
  const daysText =
    club.days_remaining <= 0
      ? "vence hoy"
      : club.days_remaining === 1
      ? "vence en 1 día"
      : `vence en ${club.days_remaining} días`;

  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;">
      <p style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#0284c7;text-transform:uppercase;margin:0 0 8px;">
        Swim Lane Coach · Aviso de Renovación
      </p>
      <h1 style="font-size:20px;margin:0 0 12px;color:#0f172a;">
        Hola ${escapeHtml(club.admin_name)},
      </h1>
      <p style="font-size:14px;line-height:1.6;margin:0 0 16px;">
        Te recordamos cordialmente que la suscripción de <strong>${escapeHtml(club.club_name)}</strong>
        (plan <strong>${escapeHtml(club.plan_type.toUpperCase())}</strong>) <strong>${daysText}</strong>.
      </p>
      <div style="background:#f1f5f9;border-left:4px solid #0284c7;padding:12px 16px;border-radius:6px;margin:0 0 20px;font-size:14px;">
        <strong>Fecha exacta de vencimiento:</strong> ${escapeHtml(expiryLabel)}<br/>
        <strong>Días restantes:</strong> ${club.days_remaining}
      </div>
      <p style="font-size:13px;line-height:1.6;color:#475569;margin:0 0 20px;">
        Renueva a tiempo para mantener activas las inscripciones Hy-Tek, asistencia en piscina y reportes PDF sin interrupciones (tus datos históricos siempre permanecen resguardados).
      </p>
      <a href="${waUrl}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;">
        Renovar por WhatsApp ahora
      </a>
    </div>
  </div>`;
}

function buildSuperAdminDigestEmail(
  clubs: ExpiringClubRow[],
  alertedIds: Set<string>,
  whatsappNumber: string
): string {
  const rowsHtml = clubs
    .map((c) => {
      const expiryLabel = formatCaracasDate(c.current_period_end);
      const waText = encodeURIComponent(
        `Hola ${c.admin_name}, te escribo de Swim Lane Coach para ayudarte con la renovación de ${c.club_name} (vence el ${expiryLabel}).`
      );
      const statusLabel = alertedIds.has(c.club_id) ? "Enviado" : "Pendiente / Sin correo";
      return `
      <tr>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(c.club_name)}</strong><br/><span style="color:#64748b;font-size:12px;">${escapeHtml(c.plan_type)} · ${escapeHtml(c.admin_email || "Sin correo")}</span></td>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;">${escapeHtml(expiryLabel)} (${c.days_remaining}d)</td>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;">${statusLabel}</td>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;"><a href="https://wa.me/${whatsappNumber}?text=${waText}" style="color:#0284c7;font-weight:700;">WhatsApp</a></td>
      </tr>`;
    })
    .join("");

  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:0 auto;padding:24px;color:#0f172a;">
    <h2 style="margin:0 0 8px;">Resumen diario: ${clubs.length} club(es) por vencer (próximos 5 días)</h2>
    <p style="font-size:13px;color:#475569;margin:0 0 16px;">Clubes activos o en prueba detectados hoy para seguimiento comercial.</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #e2e8f0;">
      <thead>
        <tr style="background:#f1f5f9;text-align:left;">
          <th style="padding:10px;">Club / Contacto</th>
          <th style="padding:10px;">Vencimiento</th>
          <th style="padding:10px;">Alerta Club</th>
          <th style="padding:10px;">Seguimiento</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST" && req.method !== "GET") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!safeCompareSecret(req.headers.get("x-cron-secret"), cronSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const superAdminEmail = Deno.env.get("SUPERADMIN_EMAIL");
  const fromEmail = Deno.env.get("RESEND_FROM_EMAIL") ?? "Swim Lane Coach <soporte@swimlanecoach.app>";
  const whatsappNumber = Deno.env.get("WHATSAPP_RENEWAL_NUMBER") ?? "584128503939";

  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !superAdminEmail) {
    return Response.json({ error: "Missing required environment variables" }, { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: expiringClubs, error } = await supabase.rpc("get_clubs_expiring_for_renewal_alert", {
    p_days_ahead: 5,
    p_cooldown_days: 10,
  });

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  const clubs = (expiringClubs ?? []) as ExpiringClubRow[];
  if (clubs.length === 0) {
    return Response.json({ ok: true, detected: 0, emailed_successfully: 0, message: "Sin clubes por vencer hoy." });
  }

  const alertedIds = new Set<string>();
  const logRows: Array<Record<string, unknown>> = [];

  for (const club of clubs) {
    if (!club.admin_email) {
      logRows.push({
        club_id: club.club_id,
        recipient_email: "",
        alert_type: "club_admin_reminder",
        days_remaining: club.days_remaining,
        period_end_snapshot: club.current_period_end,
        status: "failed",
        error_message: "Club sin correo de club_admin registrado",
      });
      continue;
    }

    const res = await sendResendEmail({
      apiKey: resendApiKey,
      from: fromEmail,
      to: [club.admin_email],
      subject: `Aviso de renovación: ${club.club_name} (${club.days_remaining} día(s) restantes)`,
      html: buildClubReminderEmail(club, whatsappNumber),
    });

    if (res.ok) {
      alertedIds.add(club.club_id);
      logRows.push({
        club_id: club.club_id,
        recipient_email: club.admin_email,
        alert_type: "club_admin_reminder",
        days_remaining: club.days_remaining,
        period_end_snapshot: club.current_period_end,
        resend_email_id: res.id,
        status: "sent",
      });
    } else {
      logRows.push({
        club_id: club.club_id,
        recipient_email: club.admin_email,
        alert_type: "club_admin_reminder",
        days_remaining: club.days_remaining,
        period_end_snapshot: club.current_period_end,
        status: "failed",
        error_message: res.error,
      });
    }
  }

  const alertedClubIds = [...alertedIds];
  if (alertedClubIds.length > 0) {
    await supabase
      .from("clubs")
      .update({ last_renewal_alert_at: new Date().toISOString() })
      .in("id", alertedClubIds);
  }

  await sendResendEmail({
    apiKey: resendApiKey,
    from: fromEmail,
    to: [superAdminEmail],
    subject: `[SwimLaneCoach] ${clubs.length} club(es) por vencer en los próximos 5 días`,
    html: buildSuperAdminDigestEmail(clubs, alertedIds, whatsappNumber),
  });

  if (logRows.length > 0) {
    await supabase.from("subscription_alerts_log").insert(logRows);
  }

  return Response.json({
    ok: true,
    detected: clubs.length,
    emailed_successfully: alertedClubIds.length,
    alerted_club_ids: alertedClubIds,
  });
});

import type { AdminClubOverviewRow } from "./subscription-quotas";

export type RenewalUrgency = "none" | "preventive" | "urgent" | "expired";

export const PREVENTIVE_REMINDER_DAYS = 7;
export const URGENT_REMINDER_DAYS = 2;
export const DEFAULT_RENEWAL_WHATSAPP = "584128503939";

const BANNER_DISMISS_PREFIX = "slc_renewal_banner_dismiss_v1";
const MODAL_SEEN_PREFIX = "slc_renewal_modal_seen_v1";

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignorar errores de cuota o entorno sin almacenamiento
  }
}

/**
 * Clasifica la urgencia del recordatorio de suscripción para un club.
 */
export function classifyRenewalUrgency(params: {
  isExpired: boolean;
  subscriptionStatus: string;
  daysRemaining: number | null;
  preventiveDays?: number;
  urgentDays?: number;
}): RenewalUrgency {
  const {
    isExpired,
    subscriptionStatus,
    daysRemaining,
    preventiveDays = PREVENTIVE_REMINDER_DAYS,
    urgentDays = URGENT_REMINDER_DAYS,
  } = params;

  if (isExpired || subscriptionStatus === "past_due" || subscriptionStatus === "suspended") {
    return "expired";
  }

  if (daysRemaining === null) return "none";
  if (daysRemaining <= urgentDays) return "urgent";
  if (daysRemaining <= preventiveDays) return "preventive";
  return "none";
}

export function getRenewalCountdownLabel(daysRemaining: number | null): string {
  if (daysRemaining === null) return "Sin fecha límite";
  if (daysRemaining < 0) {
    const overdue = Math.abs(daysRemaining);
    return overdue === 1 ? "Venció hace 1 día" : `Venció hace ${overdue} días`;
  }
  if (daysRemaining === 0) return "Vence hoy";
  if (daysRemaining === 1) return "Vence mañana (1 día)";
  return `Quedan ${daysRemaining} días`;
}

export function formatRenewalDate(isoDate: string | null): string {
  if (!isoDate) return "—";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("es-VE", {
      timeZone: "America/Caracas",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(parsed);
  } catch {
    return isoDate.slice(0, 10);
  }
}

export function computeDaysUntilEnd(
  currentPeriodEnd: string | null,
  nowMs = Date.now()
): number | null {
  if (!currentPeriodEnd) return null;
  const endMs = Date.parse(currentPeriodEnd);
  if (!Number.isFinite(endMs)) return null;
  return Math.ceil((endMs - nowMs) / 86_400_000);
}

export function buildClubRenewalWhatsAppUrl(params: {
  clubName: string;
  federationCode?: string | null;
  planLabel: string;
  daysRemaining: number | null;
  currentPeriodEnd: string | null;
  urgency: RenewalUrgency;
  whatsappNumber?: string;
}): string {
  const {
    clubName,
    federationCode,
    planLabel,
    daysRemaining,
    currentPeriodEnd,
    urgency,
    whatsappNumber = DEFAULT_RENEWAL_WHATSAPP,
  } = params;

  const codeTag = federationCode ? ` (${federationCode})` : "";
  const dateLabel = formatRenewalDate(currentPeriodEnd);
  const statusPhrase =
    urgency === "expired"
      ? `venció (${dateLabel})`
      : daysRemaining === 0
      ? `vence hoy (${dateLabel})`
      : `está próximo a vencer el ${dateLabel} (${getRenewalCountdownLabel(daysRemaining)})`;

  const message = `Hola, quiero renovar el ${planLabel} del club ${clubName}${codeTag} en Swim Lane Coach, que ${statusPhrase}.`;
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
}

export function buildSuperAdminReminderMessage(
  club: Pick<
    AdminClubOverviewRow,
    "name" | "federation_code" | "plan_type" | "current_period_end" | "subscription_status"
  >,
  nowMs = Date.now()
): string {
  const days = computeDaysUntilEnd(club.current_period_end, nowMs);
  const dateLabel = formatRenewalDate(club.current_period_end);
  const codeTag = club.federation_code ? ` [${club.federation_code}]` : "";

  if (club.subscription_status === "past_due" || club.subscription_status === "suspended" || (days !== null && days < 0)) {
    return (
      `Hola, te escribimos de Swim Lane Coach. El plan ${club.plan_type.toUpperCase()} de ${club.name}${codeTag} ` +
      `venció el ${dateLabel}. Todos los datos del club y atletas siguen guardados de forma segura; ` +
      `avísanos por aquí para reactivarlo sin perder nada.`
    );
  }

  const countdown = getRenewalCountdownLabel(days).toLowerCase();
  return (
    `Hola, te recordamos amablemente de Swim Lane Coach que el plan ${club.plan_type.toUpperCase()} ` +
    `de ${club.name}${codeTag} ${countdown} (fecha límite: ${dateLabel}). ` +
    `Si deseas renovar a tiempo para evitar pasar a modo solo lectura, podemos coordinarlo por aquí.`
  );
}

export function buildSuperAdminWhatsAppUrl(
  club: Pick<
    AdminClubOverviewRow,
    "name" | "federation_code" | "plan_type" | "current_period_end" | "subscription_status"
  >,
  whatsappNumber = DEFAULT_RENEWAL_WHATSAPP,
  nowMs = Date.now()
): string {
  const msg = buildSuperAdminReminderMessage(club, nowMs);
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
}

function localDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function isPreventiveBannerDismissed(
  clubId: string,
  periodEnd: string | null,
  nowMs = Date.now()
): boolean {
  const raw = safeStorageGet(`${BANNER_DISMISS_PREFIX}:${clubId}`);
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { day?: string; periodEnd?: string | null };
    return parsed.day === localDayKey(nowMs) && parsed.periodEnd === periodEnd;
  } catch {
    return false;
  }
}

export function dismissPreventiveBannerToday(
  clubId: string,
  periodEnd: string | null,
  nowMs = Date.now()
): void {
  safeStorageSet(
    `${BANNER_DISMISS_PREFIX}:${clubId}`,
    JSON.stringify({ day: localDayKey(nowMs), periodEnd })
  );
}

export function shouldShowDailyRenewalModal(params: {
  clubId: string;
  urgency: RenewalUrgency;
  role: string | null | undefined;
  periodEnd: string | null;
  nowMs?: number;
}): boolean {
  const { clubId, urgency, role, periodEnd, nowMs = Date.now() } = params;
  if (urgency !== "urgent") return false;
  if (role === "viewer" || role === "superadmin" || role === "super_admin") return false;

  const raw = safeStorageGet(`${MODAL_SEEN_PREFIX}:${clubId}`);
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as { day?: string; periodEnd?: string | null };
    return !(parsed.day === localDayKey(nowMs) && parsed.periodEnd === periodEnd);
  } catch {
    return true;
  }
}

export function markRenewalModalSeenToday(
  clubId: string,
  periodEnd: string | null,
  nowMs = Date.now()
): void {
  safeStorageSet(
    `${MODAL_SEEN_PREFIX}:${clubId}`,
    JSON.stringify({ day: localDayKey(nowMs), periodEnd })
  );
}

export function selectExpiringClubsForReminders(
  clubs: readonly AdminClubOverviewRow[],
  daysAhead = PREVENTIVE_REMINDER_DAYS,
  nowMs = Date.now()
): Array<AdminClubOverviewRow & { daysRemaining: number | null }> {
  return clubs
    .filter((c) => c.subscription_status !== "suspended")
    .map((c) => ({ ...c, daysRemaining: computeDaysUntilEnd(c.current_period_end, nowMs) }))
    .filter(
      (c) =>
        (c.daysRemaining !== null && c.daysRemaining <= daysAhead) ||
        c.subscription_status === "past_due"
    )
    .sort((a, b) => (a.daysRemaining ?? -999) - (b.daysRemaining ?? -999));
}

export const TWO_DAY_REMINDER_DAYS = 2;
export const FREE_TRIAL_DAYS = 8;

export function computeTrialEndDate(days = FREE_TRIAL_DAYS, baseIso?: string): string {
  const base = baseIso ? new Date(`${baseIso}T12:00:00Z`) : new Date();
  const safeDays = Math.max(1, Math.trunc(days));
  return new Date(base.getTime() + safeDays * 86_400_000).toISOString().slice(0, 10);
}

export const REMINDER_TEMPLATE_PLACEHOLDERS = [
  { token: "{contacto}", label: "Contacto" },
  { token: "{club}", label: "Club" },
  { token: "{codigo}", label: "Código" },
  { token: "{plan}", label: "Plan" },
  { token: "{dias}", label: "Cuenta regresiva" },
  { token: "{fecha}", label: "Fecha vencimiento" },
] as const;

export const DEFAULT_REMINDER_TEMPLATE =
  "Hola {contacto}, te recordamos amablemente de Swim Lane Coach que la suscripción ({plan}) del club {club}{codigo} {dias} (fecha límite: {fecha}). Si deseas renovar a tiempo para mantener el servicio activo sin interrupciones, avísanos por este medio. Todos tus datos históricos permanecen protegidos.";

export const DEFAULT_EXPIRED_REMINDER_TEMPLATE =
  "Hola {contacto}, te escribimos de Swim Lane Coach. La suscripción ({plan}) del club {club}{codigo} {dias} (fecha límite: {fecha}). Todos tus atletas y marcas siguen resguardados de forma segura; escríbenos por aquí para reactivar el acceso cuando lo necesites.";

export function renderRenewalReminderMessage(
  template: string,
  club: Pick<
    AdminClubOverviewRow,
    "name" | "federation_code" | "plan_type" | "current_period_end" | "subscription_status" | "admin_email"
  >,
  nowMs = Date.now()
): string {
  const days = computeDaysUntilEnd(club.current_period_end, nowMs);
  const dateLabel = formatRenewalDate(club.current_period_end);
  const codeTag = club.federation_code ? ` [${club.federation_code}]` : "";
  const countdown = getRenewalCountdownLabel(days).toLowerCase();
  const planLabel = `Plan ${club.plan_type.toUpperCase()}`;
  const contactLabel = club.admin_email ? club.admin_email.split("@")[0] : "equipo";

  return template
    .replaceAll("{contacto}", contactLabel)
    .replaceAll("{club}", club.name)
    .replaceAll("{codigo}", codeTag)
    .replaceAll("{plan}", planLabel)
    .replaceAll("{dias}", countdown)
    .replaceAll("{fecha}", dateLabel);
}

export function selectClubsDueForReminderWindow(
  clubs: readonly AdminClubOverviewRow[],
  leadDays = TWO_DAY_REMINDER_DAYS,
  includeExpired = false,
  nowMs = Date.now()
): Array<AdminClubOverviewRow & { daysRemaining: number | null; urgency: RenewalUrgency }> {
  return clubs
    .filter((c) => includeExpired || c.subscription_status !== "suspended")
    .map((c) => {
      const daysRemaining = computeDaysUntilEnd(c.current_period_end, nowMs);
      const isExpired =
        (daysRemaining !== null && daysRemaining < 0) ||
        c.subscription_status === "past_due" ||
        c.subscription_status === "suspended";
      const urgency = classifyRenewalUrgency({
        isExpired,
        subscriptionStatus: c.subscription_status,
        daysRemaining,
        urgentDays: TWO_DAY_REMINDER_DAYS,
      });
      return { ...c, daysRemaining, urgency };
    })
    .filter((c) => {
      if (c.urgency === "expired") return includeExpired;
      return c.daysRemaining !== null && c.daysRemaining >= 0 && c.daysRemaining <= leadDays;
    })
    .sort((a, b) => (a.daysRemaining ?? -999) - (b.daysRemaining ?? -999));
}

export function buildCustomReminderWhatsAppUrl(
  message: string,
  phoneNumber?: string | null
): string {
  const digits = (phoneNumber ?? "").replace(/\D/g, "");
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/**
 * Lógica de negocio para Control de Accesos, Suscripciones Mensuales y
 * Preservación de Datos Históricos por Perfil (Swim Lane Coach).
 */

export type AccountAccessStatus = "pending" | "approved" | "rejected" | "suspended" | "none";

export type PlanTier = "Entrenador" | "Club" | "Liga / Federación";

export interface PreservedDataCounts {
  athletes: number;
  clubs: number;
  meets: number;
  results: number;
  documents?: number;
  standards?: number;
}

export interface ManagedAccountProfile {
  id: string;
  user_id: string;
  email: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  created_at: string;
  decided_at: string | null;
  plan_name: string;
  subscription_expires_at: string | null; // YYYY-MM-DD
  suspended_at: string | null;
  reactivated_at: string | null;
  suspension_reason: string | null;
  owner_notes: string | null;
  display_name: string;
  club_name: string;
  club_code: string;
  has_admin_role: boolean;
  is_owner: boolean;
  athletes_count: number;
  clubs_count: number;
  meets_count: number;
  results_count: number;
  documents_count: number;
}

export interface AccessAuditEntry {
  id: string;
  access_request_id: string | null;
  user_id: string;
  email: string;
  action: "approved" | "rejected" | "suspended" | "reactivated" | "renewed" | "synced" | "updated";
  reason: string | null;
  plan_name: string | null;
  expires_at: string | null;
  preserved_snapshot: PreservedDataCounts;
  created_at: string;
}

export type SubscriptionHealth =
  | "active"
  | "expiring_soon"
  | "expired"
  | "suspended"
  | "pending"
  | "rejected";

export type AccountFilterMode =
  | "all"
  | "active"
  | "suspended"
  | "expired_or_due"
  | "pending"
  | "rejected";

export const DEFAULT_SUSPENSION_REASONS = [
  "Falta de renovación mensual",
  "Pausa temporal solicitada por el club",
  "Pendiente confirmación de pago",
  "Cambio de temporada / inactividad temporal",
] as const;

export const PLAN_TIERS: readonly PlanTier[] = ["Entrenador", "Club", "Liga / Federación"];

function parseIsoDayUtc(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function formatUtcIsoDay(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Calcula la nueva fecha de vencimiento mensual (YYYY-MM-DD):
 * - Si la suscripción aún está vigente (`currentExpiresAt >= todayIso`), suma `months` desde la fecha de corte actual.
 * - Si ya venció o no tenía vencimiento previo, suma `months` a partir de `todayIso`.
 */
export function computeNextRenewalDate(
  currentExpiresAt: string | null | undefined,
  months = 1,
  todayIso = new Date().toISOString().slice(0, 10)
): string {
  const safeMonths = Math.max(1, Math.min(24, Math.trunc(months)));
  const todayDt = parseIsoDayUtc(todayIso) ?? new Date();
  const currDt = currentExpiresAt ? parseIsoDayUtc(currentExpiresAt) : null;

  const baseDt = currDt && currDt.getTime() >= todayDt.getTime() ? currDt : todayDt;
  const year = baseDt.getUTCFullYear();
  const monthIdx = baseDt.getUTCMonth() + safeMonths;
  const day = baseDt.getUTCDate();

  // Ajustar al último día del mes destino si el día origen (ej. 31) no existe en ese mes
  const lastDayTargetMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayTargetMonth);
  return formatUtcIsoDay(new Date(Date.UTC(year, monthIdx, clampedDay)));
}

/** Calcula la diferencia en días (`targetIso - todayIso`). Negativo = ya venció. */
export function daysUntilDate(targetIso: string | null | undefined, todayIso = new Date().toISOString().slice(0, 10)): number | null {
  if (!targetIso) return null;
  const t = parseIsoDayUtc(targetIso);
  const c = parseIsoDayUtc(todayIso);
  if (!t || !c) return null;
  return Math.round((t.getTime() - c.getTime()) / 86_400_000);
}

/** Evalúa el estado operativo + vigencia mensual de un perfil. */
export function classifyAccountSubscription(
  account: Pick<ManagedAccountProfile, "status" | "subscription_expires_at">,
  todayIso = new Date().toISOString().slice(0, 10)
): {
  health: SubscriptionHealth;
  daysRemaining: number | null;
  label: string;
} {
  if (account.status === "suspended") {
    return {
      health: "suspended",
      daysRemaining: daysUntilDate(account.subscription_expires_at, todayIso),
      label: "Suspendida · Datos guardados",
    };
  }
  if (account.status === "pending") {
    return { health: "pending", daysRemaining: null, label: "Pendiente de aprobación" };
  }
  if (account.status === "rejected") {
    return { health: "rejected", daysRemaining: null, label: "Rechazada" };
  }

  const days = daysUntilDate(account.subscription_expires_at, todayIso);
  if (days === null) {
    return { health: "active", daysRemaining: null, label: "Activa (sin corte)" };
  }
  if (days < 0) {
    return {
      health: "expired",
      daysRemaining: days,
      label: `Vencida hace ${Math.abs(days)} día${Math.abs(days) === 1 ? "" : "s"}`,
    };
  }
  if (days <= 5) {
    return {
      health: "expiring_soon",
      daysRemaining: days,
      label: days === 0 ? "Vence hoy" : `Vence en ${days} día${days === 1 ? "" : "s"}`,
    };
  }
  return {
    health: "active",
    daysRemaining: days,
    label: `Activa · ${days} días restantes`,
  };
}

/** Formatea un resumen legible del volumen de información guardada para el perfil. */
export function formatPreservedDataSummary(counts: PreservedDataCounts): string {
  const parts: string[] = [];
  if (counts.athletes > 0) parts.push(`${counts.athletes} atleta${counts.athletes === 1 ? "" : "s"}`);
  if (counts.clubs > 0) parts.push(`${counts.clubs} club${counts.clubs === 1 ? "" : "es"}`);
  if (counts.meets > 0) parts.push(`${counts.meets} torneo${counts.meets === 1 ? "" : "s"}`);
  if (counts.results > 0) parts.push(`${counts.results} marca${counts.results === 1 ? "" : "s"}`);
  if (counts.documents && counts.documents > 0) {
    parts.push(`${counts.documents} doc.`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Perfil listo (sin registros cargados aún)";
}

/** Total numérico de registros históricos conservados para un perfil. */
export function totalPreservedRecords(counts: PreservedDataCounts): number {
  return (
    (counts.athletes || 0) +
    (counts.clubs || 0) +
    (counts.meets || 0) +
    (counts.results || 0) +
    (counts.documents || 0)
  );
}

/** Filtra la lista de perfiles gestionados por estado de suscripción y búsqueda textual. */
export function filterManagedAccounts(
  accounts: readonly ManagedAccountProfile[],
  mode: AccountFilterMode,
  searchQuery: string,
  todayIso = new Date().toISOString().slice(0, 10)
): ManagedAccountProfile[] {
  const q = searchQuery.trim().toLowerCase();

  return accounts.filter((acc) => {
    const { health } = classifyAccountSubscription(acc, todayIso);

    if (mode === "active" && acc.status !== "approved") return false;
    if (mode === "suspended" && acc.status !== "suspended") return false;
    if (mode === "pending" && acc.status !== "pending") return false;
    if (mode === "rejected" && acc.status !== "rejected") return false;
    if (mode === "expired_or_due" && health !== "expired" && health !== "expiring_soon") return false;

    if (!q) return true;
    const haystack = [
      acc.email,
      acc.display_name,
      acc.club_name,
      acc.club_code,
      acc.plan_name,
      acc.suspension_reason ?? "",
      acc.owner_notes ?? "",
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(q);
  });
}

/** Calcula los KPIs ejecutivos de control de suscripciones y datos respaldados. */
export function computeAccessSummaryStats(
  accounts: readonly ManagedAccountProfile[],
  todayIso = new Date().toISOString().slice(0, 10)
) {
  let active = 0;
  let suspended = 0;
  let pending = 0;
  let expired = 0;
  let expiringSoon = 0;
  let suspendedAthletes = 0;
  let suspendedResults = 0;
  let totalAthletes = 0;
  let totalResults = 0;

  for (const acc of accounts) {
    const { health } = classifyAccountSubscription(acc, todayIso);
    totalAthletes += acc.athletes_count;
    totalResults += acc.results_count;

    if (acc.status === "approved") active++;
    else if (acc.status === "suspended") {
      suspended++;
      suspendedAthletes += acc.athletes_count;
      suspendedResults += acc.results_count;
    } else if (acc.status === "pending") {
      pending++;
    }

    if (health === "expired") expired++;
    else if (health === "expiring_soon") expiringSoon++;
  }

  return {
    totalAccounts: accounts.length,
    active,
    suspended,
    pending,
    expired,
    expiringSoon,
    suspendedAthletes,
    suspendedResults,
    totalAthletes,
    totalResults,
  };
}

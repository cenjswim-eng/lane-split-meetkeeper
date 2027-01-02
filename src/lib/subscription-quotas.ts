import type { SubscriptionPlanType, SubscriptionStatusType, TenantClub, TenantRole } from "./tenant-rbac.ts";
import { isSuperAdminRole } from "./tenant-rbac.ts";

export interface PlanQuotaPreset {
  planType: SubscriptionPlanType;
  label: string;
  maxAthletes: number;
  maxCoaches: number;
  suggestedUsdMonth: number;
}

export const PLAN_QUOTA_PRESETS: Record<SubscriptionPlanType, PlanQuotaPreset> = {
  trial: { planType: "trial", label: "Prueba Gratuita (8 días)", maxAthletes: 25, maxCoaches: 2, suggestedUsdMonth: 0 },
  entrenador: { planType: "entrenador", label: "Plan Entrenador", maxAthletes: 60, maxCoaches: 2, suggestedUsdMonth: 19 },
  club: { planType: "club", label: "Plan Club", maxAthletes: 200, maxCoaches: 5, suggestedUsdMonth: 39 },
  fundador: { planType: "fundador", label: "Plan Fundador", maxAthletes: 1000, maxCoaches: 20, suggestedUsdMonth: 29 },
};

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatusType, string> = {
  active: "Activo",
  trialing: "En prueba",
  past_due: "Pago pendiente",
  suspended: "Suspendido",
};

export interface ClubSubscriptionState {
  planType: SubscriptionPlanType;
  planLabel: string;
  subscriptionStatus: SubscriptionStatusType;
  currentPeriodEnd: string | null;
  daysRemaining: number | null;
  isExpired: boolean;
  isReadOnly: boolean;
  athletesCount: number;
  maxAthletes: number;
  coachesCount: number;
  maxCoaches: number;
  canAddAthlete: boolean;
  canAddCoach: boolean;
}

export function computeClubSubscriptionState(params: {
  club: Pick<
    TenantClub,
    | "status"
    | "plan_type"
    | "subscription_status"
    | "current_period_end"
    | "max_athletes"
    | "max_coaches"
    | "athletes_count"
    | "coaches_count"
  > | null | undefined;
  role: TenantRole | string | null | undefined;
  athletesCountOverride?: number;
  coachesCountOverride?: number;
  nowMs?: number;
}): ClubSubscriptionState {
  const { club, role, athletesCountOverride, coachesCountOverride, nowMs = Date.now() } = params;
  const planType = (club?.plan_type ?? "trial") as SubscriptionPlanType;
  const preset = PLAN_QUOTA_PRESETS[planType] ?? PLAN_QUOTA_PRESETS.trial;
  const subStatus: SubscriptionStatusType =
    club?.subscription_status ??
    (club?.status === "suspended" ? "suspended" : club?.status === "active" ? "active" : "trialing");

  const currentPeriodEnd = club?.current_period_end ?? null;
  const endMs = currentPeriodEnd ? Date.parse(currentPeriodEnd) : NaN;
  const daysRemaining = Number.isFinite(endMs)
    ? Math.ceil((endMs - nowMs) / 86_400_000)
    : null;

  const periodPassed = Number.isFinite(endMs) ? endMs < nowMs : false;
  const isExpired = subStatus === "past_due" || subStatus === "suspended" || periodPassed;
  const superAdmin = isSuperAdminRole(role);
  const isReadOnly = !superAdmin && (isExpired || role === "viewer");

  const maxAthletes = club?.max_athletes ?? preset.maxAthletes;
  const maxCoaches = club?.max_coaches ?? preset.maxCoaches;
  const athletesCount = athletesCountOverride ?? club?.athletes_count ?? 0;
  const coachesCount = coachesCountOverride ?? club?.coaches_count ?? 0;

  return {
    planType,
    planLabel: preset.label,
    subscriptionStatus: subStatus,
    currentPeriodEnd,
    daysRemaining,
    isExpired,
    isReadOnly,
    athletesCount,
    maxAthletes,
    coachesCount,
    maxCoaches,
    canAddAthlete: superAdmin || (!isReadOnly && athletesCount < maxAthletes),
    canAddCoach: superAdmin || (!isReadOnly && coachesCount < maxCoaches),
  };
}

export interface AdminClubOverviewRow {
  id: string;
  name: string;
  federation_code: string;
  association: string;
  plan_type: SubscriptionPlanType;
  subscription_status: SubscriptionStatusType;
  current_period_end: string | null;
  max_athletes: number;
  max_coaches: number;
  athletes_count: number;
  coaches_count: number;
  admin_email?: string | null;
  invited_admin_email?: string | null;
  invite_token?: string | null;
  created_at?: string;
}

export interface AdminPaymentRow {
  id: string;
  club_id: string;
  club_name: string;
  amount_usd: number;
  payment_method: string;
  reference: string;
  period_days: number;
  notes: string;
  created_at: string;
}

export function computeAdminDashboardKpis(
  clubs: readonly AdminClubOverviewRow[],
  totalAthletesPlatform: number,
  monthlyRevenueUsd: number,
  nowMs = Date.now()
) {
  const activeClubs = clubs.filter((c) => c.subscription_status === "active").length;
  const in7DaysMs = nowMs + 7 * 86_400_000;
  const trialingOrExpiringSoon = clubs.filter((c) => {
    if (c.subscription_status === "trialing") return true;
    if (!c.current_period_end) return false;
    const end = Date.parse(c.current_period_end);
    return Number.isFinite(end) && end <= in7DaysMs && c.subscription_status !== "suspended";
  }).length;

  return {
    activeClubs,
    trialingOrExpiringSoon,
    totalAthletesPlatform,
    monthlyRevenueUsd,
  };
}

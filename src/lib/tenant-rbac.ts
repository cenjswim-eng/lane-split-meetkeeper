/**
 * Arquitectura Multi-Club (Multi-Tenant) y Control de Roles (RBAC)
 *
 * Roles:
 * - superadmin / super_admin: Acceso completo SaaS (soporte, cambio de club, suspensión, planes y roles).
 * - club_admin: Entrenador principal con control total de su propio club activo.
 * - coach / assistant: Entrenador/Asistente (lectura del club, escritura solo en asistencias y competencias/inscripciones; DELETE y config del club bloqueados).
 * - viewer: Solo lectura del club activo (sin acciones destructivas ni creación/edición).
 */

export type TenantRole =
  | "superadmin"
  | "super_admin"
  | "club_admin"
  | "coach"
  | "assistant"
  | "viewer";

export type ClubStatus = "active" | "trial" | "suspended";
export type ClubCourse = "SCM" | "LCM" | "SCY";
export type SubscriptionPlanType = "trial" | "entrenador" | "club" | "fundador";
export type SubscriptionStatusType = "active" | "trialing" | "past_due" | "suspended";

export interface TenantClub {
  id: string;
  name: string;
  short_name?: string | null;
  federation_code: string;
  association: string;
  logo_url?: string | null;
  logo_path?: string | null;
  default_course: ClubCourse;
  status: ClubStatus;
  onboarding_completed: boolean;
  created_at?: string;
  // Campos comerciales / cuotas (Fase 4)
  plan_type?: SubscriptionPlanType;
  subscription_status?: SubscriptionStatusType;
  current_period_end?: string | null;
  max_athletes?: number;
  max_coaches?: number;
  athletes_count?: number;
  coaches_count?: number;
}

export interface TenantProfile {
  id: string;
  club_id: string;
  full_name: string;
  role: TenantRole;
  created_at?: string;
}

export interface TenantClubSummary {
  id: string;
  name: string;
  federation_code: string;
  status: ClubStatus;
  onboarding_completed: boolean;
}

export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  superadmin: "Super Admin SaaS",
  super_admin: "Super Admin SaaS",
  club_admin: "Entrenador Principal",
  coach: "Entrenador",
  assistant: "Asistente / Delegado",
  viewer: "Solo Lectura",
};

export const CLUB_STATUS_LABELS: Record<ClubStatus, string> = {
  active: "Activo",
  trial: "Prueba gratuita",
  suspended: "Suspendido",
};

export function isSuperAdminRole(role: TenantRole | string | null | undefined): boolean {
  return role === "superadmin" || role === "super_admin";
}

/** El rol puede eliminar atletas, resultados históricos o documentos del club. */
export function canDeleteAthletesOrResults(role: TenantRole | null | undefined): boolean {
  return isSuperAdminRole(role) || role === "club_admin";
}

/** El rol puede editar marca del club, categorías, suscripción o configuración crítica. */
export function canManageClubConfig(role: TenantRole | null | undefined): boolean {
  return isSuperAdminRole(role) || role === "club_admin";
}

/** Solo superadmin gestiona cuentas, planes y suspensiones SaaS en /admin y /access. */
export function canManageSubscriptions(role: TenantRole | null | undefined): boolean {
  return isSuperAdminRole(role);
}

/** El usuario puede registrar asistencias y gestionar inscripciones/competencias (viewer es solo lectura). */
export function canEditAttendanceAndMeets(
  role: TenantRole | null | undefined,
  clubStatus: ClubStatus | null | undefined
): boolean {
  if (!role) return false;
  if (isSuperAdminRole(role)) return true;
  if (clubStatus === "suspended") return false;
  return role === "club_admin" || role === "coach" || role === "assistant";
}

/** Determina si la sesión está bloqueada por suspensión del club. */
export function isClubSuspended(
  role: TenantRole | null | undefined,
  club: Pick<TenantClub, "status"> | null | undefined
): boolean {
  if (isSuperAdminRole(role)) return false;
  return club?.status === "suspended";
}

/** Determina si se debe redirigir al usuario al asistente guiado /onboarding. */
export function needsClubOnboarding(
  role: TenantRole | null | undefined,
  club: Pick<TenantClub, "status" | "onboarding_completed"> | null | undefined
): boolean {
  if (!club) return false;
  if (role !== "club_admin") return false;
  if (club.status === "suspended") return false;
  return club.onboarding_completed === false;
}

/** Valida los campos del Paso 1 del Onboarding (Identidad del Club). */
export function validateOnboardingStep1(input: { name: string; association: string }): string | null {
  if (!input.name.trim() || input.name.trim().length < 2) {
    return "Indica el nombre oficial del club (mínimo 2 caracteres).";
  }
  if (!input.association.trim() || input.association.trim().length < 2) {
    return "Indica la ciudad, estado o asociación del club.";
  }
  return null;
}

/** Normaliza y valida el Paso 2 del Onboarding (Código Hy-Tek 3-5 letras, asociación, piscina). */
export function normalizeHyTekClubCode(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5);
}

export function validateOnboardingStep2(input: {
  federation_code: string;
  association: string;
  default_course: string;
}): string | null {
  const cleanCode = normalizeHyTekClubCode(input.federation_code);
  if (!/^[A-Z0-9]{3,5}$/.test(cleanCode)) {
    return "El código Hy-Tek debe tener entre 3 y 5 caracteres alfanuméricos (ej. JSWIM).";
  }
  if (!input.association.trim()) {
    return "Indica la asociación o estado federativo.";
  }
  if (!["SCM", "LCM", "SCY"].includes(input.default_course)) {
    return "Selecciona la piscina habitual (25m SCM o 50m LCM).";
  }
  return null;
}

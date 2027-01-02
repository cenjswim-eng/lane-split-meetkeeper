import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const ALLOWED_ACTIVE_MEMBER_ROLES = [
  "club_admin",
  "coach",
  "superadmin",
  "super_admin",
] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClubMemberAccessRow {
  club_id: string | null;
  app_role: string | null;
  active: boolean | null;
}

interface ClubStatusRow {
  id: string;
  status: string | null;
  subscription_status: string | null;
}

/**
 * Verifica con cliente privilegiado (server-only) si el creador de un recurso
 * (ej. shared_report) sigue activo en `club_members` para el club correspondiente
 * (o como `user_roles.admin` en cuentas legadas), asegurando que clubes suspendidos
 * invaliden enlaces compartidos inmediatamente.
 */
export async function isSharedReportOwnerActive(
  supabaseAdmin: SupabaseClient<Database>,
  ownerId: string,
  storagePath?: string | null
): Promise<boolean> {
  if (!ownerId || !UUID_RE.test(ownerId)) return false;

  const pathParts = (storagePath ?? "").split("/");
  const candidateClubId = pathParts[1] && UUID_RE.test(pathParts[1]) ? pathParts[1] : null;
  // Las columnas Multi-Club (`club_members.user_id/app_role`, `clubs.subscription_status`) aún no están en `types.ts` generado.
  const untypedClient = supabaseAdmin as unknown as SupabaseClient;

  try {
    let memberQuery = untypedClient
      .from("club_members")
      .select("club_id, app_role, active")
      .eq("user_id", ownerId)
      .eq("active", true)
      .in("app_role", [...ALLOWED_ACTIVE_MEMBER_ROLES]);

    if (candidateClubId) {
      memberQuery = memberQuery.eq("club_id", candidateClubId);
    }

    const memberRes = await memberQuery.limit(10);
    const members = (memberRes.data ?? []) as ClubMemberAccessRow[];
    if (!memberRes.error && members.length > 0) {
      // Superadmin nunca queda bloqueado por estado de un club específico
      if (
        members.some(
          (m) => m.app_role === "superadmin" || m.app_role === "super_admin"
        )
      ) {
        return true;
      }

      const clubIds = [...new Set(members.map((m) => m.club_id).filter((id): id is string => Boolean(id)))];
      if (clubIds.length > 0) {
        const clubsRes = await untypedClient
          .from("clubs")
          .select("id, status, subscription_status")
          .in("id", clubIds);
        const clubs = (clubsRes.data ?? []) as ClubStatusRow[];
        if (!clubsRes.error && clubs.length > 0) {
          const hasActiveClub = clubs.some(
            (c) => c.status !== "suspended" && c.subscription_status !== "suspended"
          );
          if (hasActiveClub) return true;
          return false;
        }
      }
      return true;
    }
  } catch {
    // Continuar con fallback legado si faltan columnas app_role
  }

  // Fallback para cuentas históricas anteriores a la migración club_members
  const legacyRole = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", ownerId)
    .eq("role", "admin")
    .maybeSingle();

  return !legacyRole.error && Boolean(legacyRole.data);
}

/**
 * Valida permisos Multi-Club usando el contexto autenticado de sesión (get_user_role + is_club_active),
 * con fallback controlado a has_role('admin') para cuentas o entornos legados.
 */
export async function checkSessionClubAccess(
  supabase: SupabaseClient<Database>,
  userId: string,
  allowedRoles: readonly string[] = ALLOWED_ACTIVE_MEMBER_ROLES
): Promise<{ allowed: boolean; role: string | null }> {
  if (!userId) return { allowed: false, role: null };

  try {
    const [roleRes, activeRes] = await Promise.all([
      (supabase as unknown as SupabaseClient).rpc("get_user_role"),
      (supabase as unknown as SupabaseClient).rpc("is_club_active"),
    ]);

    if (roleRes && !roleRes.error && typeof roleRes.data === "string" && roleRes.data.length > 0) {
      const role = roleRes.data;
      if (role === "superadmin" || role === "super_admin") {
        return { allowed: true, role };
      }
      const isAllowedRole = allowedRoles.includes(role);
      const isActive = !activeRes || activeRes.error ? true : Boolean(activeRes.data);
      return { allowed: isAllowedRole && isActive, role };
    }
  } catch {
    // Fallback abajo
  }

  const legacy = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!legacy || legacy.error) return { allowed: false, role: null };
  return { allowed: Boolean(legacy.data), role: legacy.data ? "admin" : null };
}

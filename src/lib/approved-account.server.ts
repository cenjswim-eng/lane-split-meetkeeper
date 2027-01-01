import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * Server functions that fetch pages or spend paid services call this first: a valid sign-in is
 * not enough, the account must still be approved (suspending an account removes the role).
 */
export async function requireApprovedAccount(context: { supabase: SupabaseClient<Database>; userId: string }) {
  if (!context?.userId) throw new Error("Debes iniciar sesión para importar resultados.");
  const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (role.error) throw new Error("No se pudieron verificar los permisos de tu cuenta.");
  if (role.data !== true) throw new Error("Tu cuenta no tiene acceso activo para leer resultados.");
}

import { supabase } from "@/integrations/supabase/client";
import { cleanFederationId, duplicateUpdatePayload, findRosterDuplicate, formatRosterCedula, type RosterDuplicate, type RosterIdentity } from "./roster-rules";

export type ExistingAthlete = {
  id: string; first_name: string; last_name: string; birth_date: string | null;
  federation_id: string | null; gender: string | null; club_id: string | null;
};

const COLUMNS = "id, first_name, last_name, birth_date, federation_id, gender, club_id";

/**
 * Busca en la cuenta otra ficha con el mismo ID de federación o el mismo
 * apellido + nombre + nacimiento. Solo ve las fichas del propio entrenador.
 */
export async function lookupRosterDuplicate(candidate: RosterIdentity): Promise<RosterDuplicate<ExistingAthlete> | null> {
  const rows = new Map<string, ExistingAthlete>();
  const fed = cleanFederationId(candidate.federation_id);
  const dottedFed = formatRosterCedula(candidate.federation_id);
  const idVariants = [...new Set([fed, dottedFed].filter(Boolean))];
  if (idVariants.length > 0) {
    const byId = await supabase.from("athletes").select(COLUMNS).in("federation_id", idVariants).limit(20);
    if (byId.error) throw new Error(byId.error.message);
    for (const row of byId.data) rows.set(row.id, row);
  }
  if (candidate.birth_date) {
    const byBirth = await supabase.from("athletes").select(COLUMNS).eq("birth_date", candidate.birth_date).order("id").limit(500);
    if (byBirth.error) throw new Error(byBirth.error.message);
    for (const row of byBirth.data) rows.set(row.id, row);
  }
  return findRosterDuplicate(candidate, [...rows.values()]);
}

/** Actualiza la ficha existente en lugar de crear otra; no cambia su club ni su historial. */
export async function updateExistingAthlete(id: string, values: Parameters<typeof duplicateUpdatePayload>[0]) {
  const { error } = await supabase.from("athletes").update(duplicateUpdatePayload(values)).eq("id", id);
  if (error) throw new Error(error.message);
}

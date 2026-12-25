import { supabase } from "@/integrations/supabase/client";
import {
  cleanFederationId,
  findAthletesNeedingRosterNormalization,
  type RosterNormalizationInput,
} from "@/lib/roster-rules";

export interface BatchStandardizeResult {
  totalChecked: number;
  pendingCount: number;
  updatedCount: number;
  skippedCollisions: Array<{ id: string; name: string; reason: string }>;
}

/**
 * Estandariza en lote los atletas ya registrados en Supabase al formato
 * HY-TEK Team Manager 8.0:
 * - Nombres y apellidos en Title Case limpio (sin comas ni mayúsculas sostenidas, conservando tildes)
 * - Inicial del segundo nombre extraída en `middle_initial`
 * - Cédula / ID# punteada sin prefijo `V-` (ej. `33.440.206`)
 *
 * Previene colisiones de `UNIQUE(federation_id)` actualizando primero solo los
 * campos de nombre si el ID punteado entra en conflicto con otro registro duplicado.
 */
export async function standardizeClubRosterInSupabase<
  T extends RosterNormalizationInput & { id: string }
>(athletes: readonly T[]): Promise<BatchStandardizeResult> {
  const diffs = findAthletesNeedingRosterNormalization(athletes);
  if (diffs.length === 0) {
    return {
      totalChecked: athletes.length,
      pendingCount: 0,
      updatedCount: 0,
      skippedCollisions: [],
    };
  }

  // Mapa de IDs limpios para detectar si dos filas de la plantilla colisionarían al normalizar
  const seenNormalizedIds = new Map<string, string>();
  for (const a of athletes) {
    const cleanId = cleanFederationId(a.federation_id);
    if (cleanId && !seenNormalizedIds.has(cleanId)) {
      seenNormalizedIds.set(cleanId, a.id);
    }
  }

  let updatedCount = 0;
  const skippedCollisions: BatchStandardizeResult["skippedCollisions"] = [];

  for (const diff of diffs) {
    const patchToSave = { ...diff.patch };
    const cleanTargetFed = cleanFederationId(patchToSave.federation_id);
    const firstOwner = cleanTargetFed ? seenNormalizedIds.get(cleanTargetFed) : undefined;

    if (patchToSave.federation_id && firstOwner && firstOwner !== diff.id) {
      // Otro atleta ya posee esta misma cédula: omitir cambio de federation_id para no fallar el trigger único
      skippedCollisions.push({
        id: diff.id,
        name: `${patchToSave.last_name}, ${patchToSave.first_name}`,
        reason: `Cédula ${patchToSave.federation_id} duplicada con otro atleta existente`,
      });
      delete patchToSave.federation_id;
    }

    const { error } = await supabase
      .from("athletes")
      .update(patchToSave as any)
      .eq("id", diff.id);

    if (error) {
      // Reintentar solo nombres si falló el trigger guard_roster_identity en BD
      if (patchToSave.federation_id !== undefined && /ID ya pertenece|duplicate|unique/i.test(error.message)) {
        const { federation_id: _dropped, ...nameOnlyPatch } = patchToSave;
        const retry = await supabase
          .from("athletes")
          .update(nameOnlyPatch as any)
          .eq("id", diff.id);
        skippedCollisions.push({
          id: diff.id,
          name: `${patchToSave.last_name}, ${patchToSave.first_name}`,
          reason: error.message,
        });
        if (!retry.error) updatedCount++;
      } else {
        skippedCollisions.push({
          id: diff.id,
          name: `${patchToSave.last_name}, ${patchToSave.first_name}`,
          reason: error.message,
        });
      }
      continue;
    }

    updatedCount++;
  }

  return {
    totalChecked: athletes.length,
    pendingCount: diffs.length,
    updatedCount,
    skippedCollisions,
  };
}

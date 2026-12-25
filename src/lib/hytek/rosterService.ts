/**
 * [FASE 2] Servicio de Equipos (Clubes) y Plantillas de Atletas (Roster) Hy-Tek
 *
 * 1. Normalización estricta HY3 (team_code <= 5 mayúsculas, nombres <= 20/30/16 sin espacios dobles).
 * 2. Detector de Duplicados (`checkDuplicateAthlete`): coincidencia exacta por `federation_id`
 *    o coincidencia difusa por `(last_name + first_name + birth_date)` ignorando acentos y mayúsculas.
 * 3. Transferencia de Equipo (`transferAthlete`): cambia `team_id` / `is_unattached` manteniendo ID e historial.
 * 4. Cálculo de Categoría: edad actual y edad al 31 de diciembre del año en curso.
 */

import type {
  CreateRosterAthleteInput,
  CreateRosterTeamInput,
  DuplicateAthleteCheckResult,
  RosterAthlete,
  RosterCategoryInfo,
  RosterTeam,
  RosterTransferInput,
} from '../../types/roster.ts';
import {
  formatRosterCedula,
  formatRosterTitleCase,
  normalizeRosterPersonData,
} from './teamManagerRosterFormat.ts';

export { formatRosterCedula, formatRosterTitleCase, normalizeRosterPersonData };

export const HYTEK_ROSTER_LIMITS = {
  TEAM_CODE_MAX: 5,
  TEAM_NAME_MAX: 30,
  TEAM_SHORT_NAME_MAX: 16,
  LSC_CODE_MAX: 4,
  COUNTRY_CODE_LEN: 3,
  FIRST_NAME_MAX: 20,
  LAST_NAME_MAX: 20,
  PREFERRED_NAME_MAX: 20,
  MIDDLE_INITIAL_MAX: 1,
  FEDERATION_ID_MAX: 14,
} as const;

/** Normaliza caracteres incompatibles con archivos .hy3 (acentos, saltos de línea, espacios dobles). */
export function normalizeHy3Text(
  raw: string | null | undefined,
  maxLength?: number,
  options: { stripCommas?: boolean; uppercase?: boolean } = {}
): string {
  if (!raw) return '';
  let clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '');

  if (options.stripCommas) {
    clean = clean.replace(/,/g, ' ');
  }

  clean = clean.replace(/\s+/g, ' ').trim();

  if (options.uppercase) {
    clean = clean.toUpperCase();
  }

  if (typeof maxLength === 'number' && maxLength >= 0) {
    clean = clean.slice(0, maxLength).trimEnd();
  }
  return clean;
}

/** Fuerza `team_code` a mayúsculas sin espacios ni símbolos (máx. 5 chars, ej. 'JSWIM', 'UN'). */
export function normalizeTeamCodeHy3(raw: string | null | undefined): string {
  return normalizeHy3Text(raw, undefined, { uppercase: true })
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, HYTEK_ROSTER_LIMITS.TEAM_CODE_MAX);
}

/** Normaliza el `federation_id` eliminando guiones, puntos y espacios (máx. 14 chars). */
export function normalizeFederationIdHy3(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = normalizeHy3Text(raw, undefined, { uppercase: true })
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, HYTEK_ROSTER_LIMITS.FEDERATION_ID_MAX);
  return clean.length > 0 ? clean : null;
}

/** Normaliza todos los campos de un club/equipo cumpliendo exactamente longitudes HY3. */
export function normalizeTeamInput(
  input: CreateRosterTeamInput
): Omit<RosterTeam, 'id' | 'created_at' | 'updated_at'> {
  const team_code = normalizeTeamCodeHy3(input.team_code);
  if (!team_code) {
    throw new Error('El código del equipo (team_code) es obligatorio (1 a 5 caracteres alfanuméricos).');
  }
  const name = normalizeHy3Text(input.name, HYTEK_ROSTER_LIMITS.TEAM_NAME_MAX, { stripCommas: true });
  if (!name) {
    throw new Error('El nombre oficial del equipo es obligatorio.');
  }
  const short_name =
    normalizeHy3Text(input.short_name || name, HYTEK_ROSTER_LIMITS.TEAM_SHORT_NAME_MAX, {
      stripCommas: true,
    }) || team_code;

  const lsc_code =
    normalizeHy3Text(input.lsc_code || 'LAR', HYTEK_ROSTER_LIMITS.LSC_CODE_MAX, {
      uppercase: true,
    }).replace(/[^A-Z0-9]/g, '') || 'LAR';

  const country_code =
    normalizeHy3Text(input.country_code || 'VEN', HYTEK_ROSTER_LIMITS.COUNTRY_CODE_LEN, {
      uppercase: true,
    })
      .replace(/[^A-Z]/g, '')
      .padEnd(3, 'X')
      .slice(0, 3) || 'VEN';

  const team_type =
    input.team_type ?? (team_code === 'UN' ? 'UNATTACHED' : 'CLUB');

  return {
    team_code,
    name,
    short_name,
    lsc_code,
    country_code,
    team_type,
    head_coach: input.head_coach ? input.head_coach.replace(/\s+/g, ' ').trim() : null,
    email: input.email ? input.email.trim() : null,
    phone: input.phone ? input.phone.trim() : null,
    is_active: input.is_active ?? true,
  };
}

/** Normaliza los campos de un atleta para plantilla HY3 (nombres <= 20 chars sin espacios dobles). */
export function normalizeAthleteInput(
  input: CreateRosterAthleteInput
): Omit<RosterAthlete, 'id' | 'created_at' | 'updated_at'> {
  const first_name = normalizeHy3Text(input.first_name, HYTEK_ROSTER_LIMITS.FIRST_NAME_MAX, {
    stripCommas: true,
  });
  const last_name = normalizeHy3Text(input.last_name, HYTEK_ROSTER_LIMITS.LAST_NAME_MAX, {
    stripCommas: true,
  });
  if (!first_name || !last_name) {
    throw new Error('Nombre y apellido del atleta son obligatorios para Hy-Tek.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test((input.birth_date ?? '').trim())) {
    throw new Error('La fecha de nacimiento debe estar en formato YYYY-MM-DD.');
  }

  const middle_initial = input.middle_initial
    ? normalizeHy3Text(input.middle_initial, 1, { uppercase: true }).replace(/[^A-Z0-9]/g, '') || null
    : null;
  const preferred_name = input.preferred_name
    ? normalizeHy3Text(input.preferred_name, HYTEK_ROSTER_LIMITS.PREFERRED_NAME_MAX, {
        stripCommas: true,
      }) || null
    : null;

  const country_code =
    normalizeHy3Text(input.country_code || 'VEN', HYTEK_ROSTER_LIMITS.COUNTRY_CODE_LEN, {
      uppercase: true,
    })
      .replace(/[^A-Z]/g, '')
      .padEnd(3, 'X')
      .slice(0, 3) || 'VEN';

  const team_id = input.team_id ?? null;
  const is_unattached = Boolean(input.is_unattached || team_id === null);

  return {
    team_id,
    first_name,
    last_name,
    middle_initial,
    preferred_name,
    gender: input.gender === 'F' ? 'F' : 'M',
    birth_date: input.birth_date.trim(),
    federation_id: normalizeFederationIdHy3(input.federation_id),
    country_code,
    is_unattached,
    status: input.status ?? 'ACTIVE',
  };
}

/** Estandariza un atleta para guardar/mostrar en roster (Title Case UTF-8 + cédula punteada 33.440.206). */
export function formatRosterAthleteForDisplayOrSave(input: {
  first_name?: string | null;
  last_name?: string | null;
  middle_initial?: string | null;
  preferred_name?: string | null;
  federation_id?: string | null;
  gender?: string | null;
}) {
  return normalizeRosterPersonData(input);
}

/** Tokeniza nombre completo sin tildes, comas ni mayúsculas, ordenado alfabéticamente para comparación robusta. */
function canonicalComparableName(firstName: string, lastName: string): string {
  const combined = normalizeHy3Text(`${lastName} ${firstName}`, undefined, {
    stripCommas: true,
    uppercase: false,
  }).toLowerCase();
  return combined.split(' ').filter(Boolean).sort().join(' ');
}

/** Similitud de Dice por bigramas (0..1) sin dependencias externas */
function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

/**
 * 2. Detector de Duplicados (`checkDuplicateAthlete`):
 * Busca coincidencias exactas por `federation_id` O coincidencias exactas/difusas por
 * `(last_name + first_name + birth_date)` ignorando acentos y mayúsculas.
 */
export function checkDuplicateAthlete(
  candidate: Pick<CreateRosterAthleteInput, 'first_name' | 'last_name' | 'birth_date' | 'federation_id'>,
  existingRoster: readonly RosterAthlete[],
  options: { excludeAthleteId?: string; fuzzyThreshold?: number } = {}
): DuplicateAthleteCheckResult {
  const threshold = options.fuzzyThreshold ?? 0.85;
  const candFedId = normalizeFederationIdHy3(candidate.federation_id);

  // Nivel 1: Coincidencia exacta por ID Federado / Cédula
  if (candFedId) {
    const exactFed = existingRoster.find(
      (a) =>
        a.id !== options.excludeAthleteId &&
        normalizeFederationIdHy3(a.federation_id) === candFedId
    );
    if (exactFed) {
      return {
        isDuplicate: true,
        matchType: 'exact_federation_id',
        similarity: 1,
        existingAthlete: exactFed,
        suggestedActions: ['update', 'transfer', 'cancel'],
        reason: `ID Federado ${candFedId} ya pertenece a ${exactFed.last_name}, ${exactFed.first_name}.`,
      };
    }
  }

  // Nivel 2 & 3: Nombre + Apellido + Fecha de nacimiento (mismo DOB obligatorio para evitar falsos positivos)
  const candDob = (candidate.birth_date ?? '').trim();
  const candCanon = canonicalComparableName(candidate.first_name, candidate.last_name);
  let bestFuzzy: { athlete: RosterAthlete; score: number } | null = null;

  for (const existing of existingRoster) {
    if (existing.id === options.excludeAthleteId) continue;
    if (!candDob || existing.birth_date !== candDob) continue;

    const existingCanon = canonicalComparableName(existing.first_name, existing.last_name);
    if (candCanon && candCanon === existingCanon) {
      return {
        isDuplicate: true,
        matchType: 'exact_name_dob',
        similarity: 1,
        existingAthlete: existing,
        suggestedActions: ['update', 'transfer', 'cancel'],
        reason: `Coincidencia exacta de nombre y fecha de nacimiento (${candDob}) con ${existing.last_name}, ${existing.first_name}.`,
      };
    }

    const score = diceSimilarity(candCanon, existingCanon);
    if (score >= threshold && (!bestFuzzy || score > bestFuzzy.score)) {
      bestFuzzy = { athlete: existing, score };
    }
  }

  if (bestFuzzy) {
    return {
      isDuplicate: true,
      matchType: 'fuzzy_name_dob',
      similarity: Number(bestFuzzy.score.toFixed(3)),
      existingAthlete: bestFuzzy.athlete,
      suggestedActions: ['update', 'transfer', 'cancel'],
      reason: `Posible duplicado (${Math.round(bestFuzzy.score * 100)}% similitud) con ${bestFuzzy.athlete.last_name}, ${bestFuzzy.athlete.first_name} (${candDob}).`,
    };
  }

  return {
    isDuplicate: false,
    matchType: 'none',
    similarity: 0,
    existingAthlete: null,
    suggestedActions: [],
  };
}

/**
 * 3. Transferencia de Equipo (`transferAthlete`):
 * Cambia `team_id` / `is_unattached` preservando intactos el `id` y todos los registros históricos.
 */
export function transferAthlete(
  athlete: RosterAthlete,
  params: Omit<RosterTransferInput, 'athleteId'>
): RosterAthlete {
  const targetCode = normalizeTeamCodeHy3(params.targetTeamCode);
  const nextUnattached = Boolean(
    params.markUnattached || params.targetTeamId === null || targetCode === 'UN'
  );

  return {
    ...athlete,
    team_id: params.markUnattached ? null : params.targetTeamId,
    is_unattached: nextUnattached,
    updated_at: new Date().toISOString(),
  };
}

/** Variante persistente contra Supabase (`hytek.athletes`) conservando intacto el `id` del atleta. */
export async function transferAthleteInDb(
  supabaseClient: {
    schema: (name: string) => {
      from: (table: string) => {
        update: (vals: Record<string, unknown>) => {
          eq: (col: string, val: string) => {
            select: () => {
              single: () => Promise<{ data: RosterAthlete | null; error: { message: string } | null }>;
            };
          };
        };
      };
    };
  },
  params: RosterTransferInput
): Promise<RosterAthlete> {
  const targetCode = normalizeTeamCodeHy3(params.targetTeamCode);
  const isUnattached = Boolean(
    params.markUnattached || params.targetTeamId === null || targetCode === 'UN'
  );
  const { data, error } = await supabaseClient
    .schema('hytek')
    .from('athletes')
    .update({
      team_id: params.markUnattached ? null : params.targetTeamId,
      is_unattached: isUnattached,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.athleteId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'No se pudo transferir el atleta de equipo.');
  }
  return data;
}

/**
 * 4. Cálculo de Categoría:
 * Calcula la edad actual exacta y la edad al 31 de diciembre del año en curso para clasificar en plantilla.
 */
export function calculateRosterCategory(
  birthDate: string | null | undefined,
  referenceDate: Date = new Date(),
  seasonYear: number = referenceDate.getUTCFullYear()
): RosterCategoryInfo {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((birthDate ?? '').trim());
  if (!m) {
    return {
      currentAge: null,
      ageAtDec31: null,
      seasonYear,
      categoryLabel: 'Sin fecha',
      ageGroupCode: '—',
    };
  }

  const by = Number(m[1]);
  const bm = Number(m[2]);
  const bd = Number(m[3]);

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();

  let currentAge = refYear - by;
  if (refMonth < bm || (refMonth === bm && refDay < bd)) {
    currentAge -= 1;
  }

  const ageAtDec31 = seasonYear - by;

  let categoryLabel = 'Mayores / Abierto';
  let ageGroupCode = '18+';
  if (ageAtDec31 < 9) {
    categoryLabel = 'Pre-Infantil (<9)';
    ageGroupCode = '<9';
  } else if (ageAtDec31 <= 10) {
    categoryLabel = 'Infantil A (9-10)';
    ageGroupCode = '9-10';
  } else if (ageAtDec31 <= 12) {
    categoryLabel = 'Infantil B (11-12)';
    ageGroupCode = '11-12';
  } else if (ageAtDec31 <= 14) {
    categoryLabel = 'Juvenil A (13-14)';
    ageGroupCode = '13-14';
  } else if (ageAtDec31 <= 17) {
    categoryLabel = 'Juvenil B (15-17)';
    ageGroupCode = '15-17';
  }

  return {
    currentAge: currentAge >= 0 ? currentAge : null,
    ageAtDec31: ageAtDec31 >= 0 ? ageAtDec31 : null,
    seasonYear,
    categoryLabel,
    ageGroupCode,
  };
}

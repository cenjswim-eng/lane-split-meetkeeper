/**
 * Esquema, sanitización ASCII y auditoría Pre-Flight para compatibilidad 100%
 * con Hy-Tek Meet Manager (MM) y Team Manager (TM).
 *
 * Mantiene los datos originales en UTF-8 en base de datos/PDF y aplica las
 * reglas estrictas únicamente en los exportadores .hy3 / .sd3 / .cl2.
 */

export const HYTEK_FIELD_LIMITS = {
  LAST_NAME_MAX: 20,
  FIRST_NAME_MAX: 20,
  MIDDLE_INITIAL_MAX: 1,
  PREFERRED_NAME_MAX: 20,
  FEDERATION_ID_MAX: 14,
  SDIF_FEDERATION_ID_MAX: 12,
  TEAM_CODE_MAX: 5,
  LSC_CODE_MAX: 2,
  COUNTRY_CODE_LENGTH: 3,
} as const;

export type HyTekGender = 'M' | 'F';
export type HyTekAttachedStatus = 'A' | 'U';
export type HyTekCompatibilityBadge = 'Compatible Hy-Tek' | 'Datos Incompletos';

export interface SanitizeForHyTekOptions {
  stripCommas?: boolean;
  maxLength?: number;
  uppercase?: boolean;
}

const SPECIAL_ASCII_MAP: Record<string, string> = {
  ß: 'ss',
  ẞ: 'SS',
  æ: 'ae',
  Æ: 'AE',
  ø: 'o',
  Ø: 'O',
  đ: 'd',
  Đ: 'D',
  ł: 'l',
  Ł: 'L',
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2212': '-',
  '\u00A0': ' ',
};

/**
 * Translitera caracteres latinos a ASCII plano (ej. á->a, Á->A, ñ->n, Ñ->N, ü->u),
 * elimina emojis, tabulaciones, saltos de línea y caracteres fuera de ASCII imprimible.
 */
export function sanitizeForHyTek(
  text: string | null | undefined,
  options: SanitizeForHyTekOptions = {}
): string {
  if (!text) return '';

  const mapped = Array.from(text)
    .map((ch) => SPECIAL_ASCII_MAP[ch] ?? ch)
    .join('');

  // Descomponer tildes/diacríticos (NFD) y eliminar marcas combinadas (á->a, ñ->n, ü->u)
  let clean = mapped
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    // Convertir saltos de línea y tabs a espacios
    .replace(/[\r\n\t]+/g, ' ')
    // Eliminar cualquier símbolo no ASCII imprimible (incluye emojis y Unicode exótico)
    .replace(/[^\x20-\x7e]/g, '');

  if (options.stripCommas) {
    clean = clean.replace(/,/g, ' ');
  }

  clean = clean.replace(/\s+/g, ' ').trim();

  if (options.uppercase) {
    clean = clean.toUpperCase();
  }

  if (typeof options.maxLength === 'number' && options.maxLength >= 0) {
    clean = clean.slice(0, options.maxLength).trimEnd();
  }

  return clean;
}

export function formatBirthDateMmDdYyyy(birthDate: string | null | undefined): string {
  if (!birthDate) return '';
  const trimmed = birthDate.trim();

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      return `${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}${String(year).padStart(4, '0')}`;
    }
    return '';
  }

  const mdyMatch = /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  if (mdyMatch) {
    const month = Number(mdyMatch[1]);
    const day = Number(mdyMatch[2]);
    const year = Number(mdyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      return trimmed;
    }
  }

  return '';
}

export function isValidBirthDate(birthDate: string | null | undefined): boolean {
  return formatBirthDateMmDdYyyy(birthDate).length === 8;
}

export function sanitizeFederationId(
  federationId: string | null | undefined,
  maxLength: number = HYTEK_FIELD_LIMITS.FEDERATION_ID_MAX
): string {
  if (!federationId) return '';
  const ascii = sanitizeForHyTek(federationId, { uppercase: true });
  return ascii.replace(/[^A-Z0-9]/g, '').slice(0, maxLength);
}

export function sanitizeTeamCode(
  teamCode: string | null | undefined,
  fallback?: string | null
): string {
  const raw = (teamCode ?? '').trim() || (fallback ?? '').trim();
  if (!raw) return '';
  return sanitizeForHyTek(raw, { uppercase: true })
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, HYTEK_FIELD_LIMITS.TEAM_CODE_MAX);
}

export function sanitizeLscCode(
  lscCode: string | null | undefined,
  fallback = 'LA'
): string {
  const raw = sanitizeForHyTek(lscCode, { uppercase: true }).replace(/[^A-Z0-9]/g, '');
  if (raw.length > 0) return raw.slice(0, HYTEK_FIELD_LIMITS.LSC_CODE_MAX);
  return sanitizeForHyTek(fallback, { uppercase: true })
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, HYTEK_FIELD_LIMITS.LSC_CODE_MAX);
}

export function sanitizeCountryCode(
  countryCode: string | null | undefined,
  fallback = 'VEN'
): string {
  const raw = sanitizeForHyTek(countryCode, { uppercase: true }).replace(/[^A-Z]/g, '');
  if (raw.length === 3) return raw;
  const fb = sanitizeForHyTek(fallback, { uppercase: true }).replace(/[^A-Z]/g, '');
  return (fb || 'VEN').slice(0, HYTEK_FIELD_LIMITS.COUNTRY_CODE_LENGTH).padEnd(3, 'X');
}

export function normalizeHyTekGender(gender: string | null | undefined): HyTekGender | '' {
  const g = sanitizeForHyTek(gender, { uppercase: true }).slice(0, 1);
  if (g === 'M' || g === 'F') return g;
  return '';
}

export function normalizeAttachedStatus(
  attachedStatus: string | null | undefined,
  teamCode?: string | null
): HyTekAttachedStatus {
  const normalizedCode = sanitizeTeamCode(teamCode);
  if (normalizedCode === 'UN' || normalizedCode === 'UNAT') return 'U';
  const raw = sanitizeForHyTek(attachedStatus, { uppercase: true }).slice(0, 1);
  if (raw === 'U') return 'U';
  return 'A';
}

export function calculateDynamicAge(
  birthDate: string | null | undefined,
  ageUpDate?: string | null
): number | null {
  const mdy = formatBirthDateMmDdYyyy(birthDate);
  if (!mdy) return null;

  const birthMonth = Number(mdy.slice(0, 2));
  const birthDay = Number(mdy.slice(2, 4));
  const birthYear = Number(mdy.slice(4, 8));

  let refYear: number;
  let refMonth: number;
  let refDay: number;

  if (ageUpDate) {
    const refMdy = formatBirthDateMmDdYyyy(ageUpDate);
    if (refMdy) {
      refMonth = Number(refMdy.slice(0, 2));
      refDay = Number(refMdy.slice(2, 4));
      refYear = Number(refMdy.slice(4, 8));
    } else {
      const now = new Date();
      refYear = now.getUTCFullYear();
      refMonth = now.getUTCMonth() + 1;
      refDay = now.getUTCDate();
    }
  } else {
    const now = new Date();
    refYear = now.getUTCFullYear();
    refMonth = now.getUTCMonth() + 1;
    refDay = now.getUTCDate();
  }

  let age = refYear - birthYear;
  if (refMonth < birthMonth || (refMonth === birthMonth && refDay < birthDay)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

/**
 * Construye nombres cortos ASCII sin espacios para archivos Hy-Tek / ZIP
 * (ej. "Entries_JSWIM_2026.zip").
 */
export function buildHyTekShortFilename(
  prefix: string,
  clubCode: string | null | undefined,
  year: string | number | null | undefined,
  extension: string
): string {
  const cleanPrefix = sanitizeForHyTek(prefix).replace(/[^A-Za-z0-9_-]/g, '') || 'Entries';
  const cleanClub = sanitizeTeamCode(clubCode) || 'CLUB';
  const cleanYear = String(year ?? new Date().getFullYear()).replace(/[^0-9]/g, '').slice(0, 4) || String(new Date().getFullYear());
  const cleanExt = extension.replace(/^\./, '').toLowerCase() || 'hy3';
  return `${cleanPrefix}_${cleanClub}_${cleanYear}.${cleanExt}`;
}

export interface HyTekAthleteSheetInput {
  id?: string | null;
  firstName?: string | null;
  first_name?: string | null;
  lastName?: string | null;
  last_name?: string | null;
  middleInitial?: string | null;
  middle_initial?: string | null;
  preferredName?: string | null;
  preferred_name?: string | null;
  gender?: string | null;
  birthDate?: string | null;
  birth_date?: string | null;
  federationId?: string | null;
  federation_id?: string | null;
  teamCode?: string | null;
  team_code?: string | null;
  clubCode?: string | null;
  lscCode?: string | null;
  lsc_code?: string | null;
  countryCode?: string | null;
  country_code?: string | null;
  attachedStatus?: string | null;
  attached_status?: string | null;
}

export interface NormalizedHyTekAthleteSheet {
  lastName: string;
  firstName: string;
  middleInitial: string;
  preferredName: string;
  gender: HyTekGender | '';
  birthDateIso: string;
  birthDateMmDdYyyy: string;
  federationId: string;
  teamCode: string;
  lscCode: string;
  countryCode: string;
  attachedStatus: HyTekAttachedStatus;
}

export function normalizeHyTekAthleteSheet(
  input: HyTekAthleteSheetInput,
  fallbackClubCode?: string | null
): NormalizedHyTekAthleteSheet {
  const rawLastName = input.lastName ?? input.last_name ?? '';
  const rawFirstName = input.firstName ?? input.first_name ?? '';
  const rawMiddle = input.middleInitial ?? input.middle_initial ?? '';
  const rawPreferred = input.preferredName ?? input.preferred_name ?? '';
  const rawBirth = input.birthDate ?? input.birth_date ?? '';
  const rawFedId = input.federationId ?? input.federation_id ?? '';
  const rawTeamCode = input.teamCode ?? input.team_code ?? input.clubCode ?? fallbackClubCode ?? '';
  const rawLsc = input.lscCode ?? input.lsc_code ?? 'LA';
  const rawCountry = input.countryCode ?? input.country_code ?? 'VEN';
  const rawAttached = input.attachedStatus ?? input.attached_status ?? '';

  const teamCode = sanitizeTeamCode(rawTeamCode, fallbackClubCode);

  return {
    lastName: sanitizeForHyTek(rawLastName, {
      stripCommas: true,
      maxLength: HYTEK_FIELD_LIMITS.LAST_NAME_MAX,
    }),
    firstName: sanitizeForHyTek(rawFirstName, {
      stripCommas: true,
      maxLength: HYTEK_FIELD_LIMITS.FIRST_NAME_MAX,
    }),
    middleInitial: sanitizeForHyTek(rawMiddle, {
      stripCommas: true,
      uppercase: true,
      maxLength: HYTEK_FIELD_LIMITS.MIDDLE_INITIAL_MAX,
    }).replace(/[^A-Z0-9]/g, ''),
    preferredName: sanitizeForHyTek(rawPreferred, {
      stripCommas: true,
      maxLength: HYTEK_FIELD_LIMITS.PREFERRED_NAME_MAX,
    }),
    gender: normalizeHyTekGender(input.gender),
    birthDateIso: rawBirth ? rawBirth.trim().slice(0, 10) : '',
    birthDateMmDdYyyy: formatBirthDateMmDdYyyy(rawBirth),
    federationId: sanitizeFederationId(rawFedId, HYTEK_FIELD_LIMITS.FEDERATION_ID_MAX),
    teamCode,
    lscCode: sanitizeLscCode(rawLsc, 'LA'),
    countryCode: sanitizeCountryCode(rawCountry, 'VEN'),
    attachedStatus: normalizeAttachedStatus(rawAttached, teamCode),
  };
}

export interface AthleteHyTekAudit {
  athleteId: string;
  fullName: string;
  status: HyTekCompatibilityBadge;
  canExportToMeetManager: boolean;
  missingFields: string[];
  invalidFields: string[];
  warnings: string[];
  profilePath: string;
}

export function auditAthleteHyTekCompatibility(
  athlete: HyTekAthleteSheetInput,
  fallbackClubCode?: string | null
): AthleteHyTekAudit {
  const athleteId = String(athlete.id ?? '').trim();
  const rawFirst = (athlete.firstName ?? athlete.first_name ?? '').trim();
  const rawLast = (athlete.lastName ?? athlete.last_name ?? '').trim();
  const rawTeam = (athlete.teamCode ?? athlete.team_code ?? athlete.clubCode ?? fallbackClubCode ?? '').trim();
  const rawBirth = (athlete.birthDate ?? athlete.birth_date ?? '').trim();
  const rawGender = (athlete.gender ?? '').trim();
  const rawFedId = (athlete.federationId ?? athlete.federation_id ?? '').trim();

  const normalized = normalizeHyTekAthleteSheet(athlete, fallbackClubCode);
  const fullName =
    rawLast && rawFirst
      ? `${rawLast}, ${rawFirst}`
      : rawFirst || rawLast || 'Atleta sin nombre';

  const missingFields: string[] = [];
  const invalidFields: string[] = [];
  const warnings: string[] = [];

  if (!normalized.firstName) missingFields.push('Nombre');
  if (!normalized.lastName) missingFields.push('Apellido');

  if (!rawGender) {
    missingFields.push('Género (M/F)');
  } else if (!normalized.gender) {
    invalidFields.push('Género inválido (debe ser M o F)');
  }

  if (!rawBirth) {
    missingFields.push('Fecha de nacimiento');
  } else if (!normalized.birthDateMmDdYyyy) {
    invalidFields.push('Fecha de nacimiento inválida (YYYY-MM-DD)');
  }

  const rawTeamClean = sanitizeForHyTek(rawTeam, { uppercase: true }).replace(/[^A-Z0-9]/g, '');
  if (!rawTeamClean) {
    missingFields.push('Código de club (team_code)');
  } else if (rawTeamClean.length > HYTEK_FIELD_LIMITS.TEAM_CODE_MAX) {
    invalidFields.push(
      `team_code "${rawTeamClean}" supera ${HYTEK_FIELD_LIMITS.TEAM_CODE_MAX} caracteres`
    );
  }

  if (!rawFedId) {
    warnings.push('Sin ID Federado / Cédula');
  } else if (rawFedId.replace(/[^A-Za-z0-9]/g, '').length > HYTEK_FIELD_LIMITS.FEDERATION_ID_MAX) {
    warnings.push('ID Federado se truncará a 14 caracteres al exportar');
  }

  if (sanitizeForHyTek(rawLast, { stripCommas: true }).length > HYTEK_FIELD_LIMITS.LAST_NAME_MAX) {
    warnings.push('Apellido supera 20 caracteres y se truncará en Hy-Tek');
  }
  if (sanitizeForHyTek(rawFirst, { stripCommas: true }).length > HYTEK_FIELD_LIMITS.FIRST_NAME_MAX) {
    warnings.push('Nombre supera 20 caracteres y se truncará en Hy-Tek');
  }

  const hasBlockers = missingFields.length > 0 || invalidFields.length > 0;

  return {
    athleteId,
    fullName,
    status: hasBlockers ? 'Datos Incompletos' : 'Compatible Hy-Tek',
    canExportToMeetManager: !hasBlockers,
    missingFields,
    invalidFields,
    warnings,
    profilePath: athleteId ? `/athletes/${athleteId}` : '/athletes',
  };
}

export interface MeetManagerPreFlightSummary {
  ready: boolean;
  totalAthletes: number;
  compatibleCount: number;
  incompleteCount: number;
  blockers: AthleteHyTekAudit[];
  warnings: AthleteHyTekAudit[];
  summaryMessage: string;
}

export function auditAthletesForMeetManagerExport(
  athletes: HyTekAthleteSheetInput[],
  fallbackClubCode?: string | null
): MeetManagerPreFlightSummary {
  const seen = new Set<string>();
  const audits: AthleteHyTekAudit[] = [];

  for (const athlete of athletes) {
    const dedupKey =
      (athlete.id ? String(athlete.id) : '') ||
      `${athlete.lastName ?? athlete.last_name ?? ''}|${athlete.firstName ?? athlete.first_name ?? ''}|${athlete.birthDate ?? athlete.birth_date ?? ''}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    audits.push(auditAthleteHyTekCompatibility(athlete, fallbackClubCode));
  }

  const blockers = audits.filter((a) => !a.canExportToMeetManager);
  const warnings = audits.filter((a) => a.canExportToMeetManager && a.warnings.length > 0);
  const compatibleCount = audits.length - blockers.length;

  return {
    ready: blockers.length === 0,
    totalAthletes: audits.length,
    compatibleCount,
    incompleteCount: blockers.length,
    blockers,
    warnings,
    summaryMessage:
      blockers.length === 0
        ? `Pre-Flight Hy-Tek OK: ${audits.length} atletas compatibles para Meet Manager.`
        : `Exportación bloqueada: ${blockers.length} atleta(s) con datos obligatorios incompletos o inválidos para Hy-Tek.`,
  };
}

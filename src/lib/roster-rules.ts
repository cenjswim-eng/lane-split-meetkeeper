import { z } from "zod";
import { ageAtDec31 } from "./swim";
import { SWIM_CATEGORIES, type SwimCategory } from "./standard-rules";
import {
  formatRosterCedula,
  formatRosterTitleCase,
  normalizeRosterPersonData,
  findAthletesNeedingRosterNormalization,
  type RosterNormalizationInput,
} from "./hytek/teamManagerRosterFormat";

export {
  formatRosterCedula,
  formatRosterTitleCase,
  normalizeRosterPersonData,
  findAthletesNeedingRosterNormalization,
  type RosterNormalizationInput,
};

export type { RosterNormalizationInput } from "./hytek/teamManagerRosterFormat";

export const formatTeamCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
export const clubSchema = z.object({
  team_code: z.string().regex(/^[A-Z0-9]{2,5}$/, "Código: 2–5 letras o números."),
  full_name: z.string().trim().min(1, "Indica el nombre.").max(30, "Máximo 30 caracteres."),
  short_name: z.string().trim().min(1, "Indica el nombre corto.").max(16, "Máximo 16 caracteres."),
  region_lsc: z.string().max(40), country_code: z.string().regex(/^[A-Z]{3}$/, "Usa tres letras."),
  head_coach: z.string().max(100), contact_email: z.union([z.literal(""), z.email("Correo inválido.")]),
  contact_phone: z.string().max(40), team_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color hexadecimal inválido."),
  is_unattached: z.boolean(),
  team_type: z.enum(['AGE_GROUP','MASTERS','HIGH_SCHOOL','COLLEGE','OPEN']), division: z.string().max(10).regex(/^[A-Z0-9 ]*$/, "Usa mayúsculas."), region: z.string().max(10).regex(/^[A-Z0-9 ]*$/, "Usa mayúsculas."),
});
export const PARENTAL_CONSENT_DECLARATION =
  "Declaro que cuento con la autorización expresa del padre, madre o representante legal para registrar los datos de este menor en la plataforma (incluyendo datos de clasificación deportiva, si aplican).";

export const ATTENDANCE_NOTES_PLACEHOLDER =
  "Solo notas administrativas breves (ej. Ausencia justificada). No ingreses diagnósticos médicos ni datos clínicos sensibles.";

/** Determina por fecha calendario exacta si la persona es menor de 18 años a la fecha dada. */
export function isMinorBirthDate(
  birthDate: string | null | undefined,
  at: Date = new Date()
): boolean {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  const [byStr, bmStr, bdStr] = birthDate.split("-");
  const by = Number(byStr);
  const bm = Number(bmStr);
  const bd = Number(bdStr);
  const parsed = new Date(Date.UTC(by, bm - 1, bd));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== by ||
    parsed.getUTCMonth() !== bm - 1 ||
    parsed.getUTCDate() !== bd
  ) {
    return false;
  }

  const ay = at.getFullYear();
  const am = at.getMonth() + 1;
  const ad = at.getDate();
  let age = ay - by;
  if (am < bm || (am === bm && ad < bd)) {
    age--;
  }
  return age >= 0 && age < 18;
}

export const athleteSchema = z.object({
  last_name: z.string().trim().min(1, "Indica el apellido.").max(20, "Máximo 20 caracteres (límite de Hy-Tek)."), first_name: z.string().trim().min(1, "Indica el nombre.").max(20, "Máximo 20 caracteres (límite de Hy-Tek)."),
  middle_initial: z.string().max(1), preferred_name: z.string().max(40), gender: z.enum(["M", "F"], "Indica el sexo: M o F."),
  birth_date: z.string().refine(s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s && s <= new Date().toISOString().slice(0,10), "Fecha de nacimiento inválida."),
  federation_id: z.string().max(14, "Máximo 14 caracteres.").regex(/^[A-Za-z0-9.]*$/, "Solo letras, números o puntos, sin espacios."), para_classification: z.string().max(40), is_active: z.boolean(), club_id: z.string(),
  parental_consent_confirmed: z.boolean().optional(),
});
export const athleteFormWithConsentSchema = athleteSchema.superRefine((data, ctx) => {
  if (isMinorBirthDate(data.birth_date) && !data.parental_consent_confirmed) {
    ctx.addIssue({
      code: "custom",
      path: ["parental_consent_confirmed"],
      message: "Debes confirmar la autorización expresa del padre, madre o representante legal para menores de 18 años.",
    });
  }
});
export type ClubFormValues = z.infer<typeof clubSchema>;
export type AthleteFormValues = z.infer<typeof athleteSchema>;
export function generateFederationId(first: string, last: string, birth: string, gender: 'M'|'F') {
  const letters = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z]/g, "");
  if (!letters(first) || letters(last).length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) throw new Error("Completa nombre, apellido y nacimiento para generar el ID.");
  if (!['M','F'].includes(gender)) throw new Error('Completa el sexo para generar el ID.');
  return `${letters(first).slice(0,1)}${letters(last).slice(0,2)}${birth.slice(8,10)}${birth.slice(5,7)}${birth.slice(2,4)}${gender}`;
}
export function rosterCategory(birth: string | null, year: number, categories: readonly SwimCategory[] = SWIM_CATEGORIES) {
  const age = ageAtDec31(birth,year);
  if (age == null || age < 0) return "—";
  const category = categories.find(c => (c.age_min == null || age >= c.age_min) && (c.age_max == null || age <= c.age_max));
  return category?.name ?? (age <= 9 ? "Pre-Infantil" : "Sin categoría");
}

/** Límites de ancho fijo de Hy-Tek (registros C1 y D1). */
export const HYTEK_LIMITS = { teamCode: 5, teamName: 30, teamShortName: 16, athleteName: 20, middleInitial: 1, federationId: 14 } as const;

/** ID de federación tal como cabe en D1: mayúsculas, sin espacios ni símbolos, 14 caracteres. */
export const cleanFederationId = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, HYTEK_LIMITS.federationId);

/** Nombre comparable: sin tildes, sin mayúsculas y sin espacios o signos sobrantes. */
export const rosterNameKey = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ");

export type RosterIdentity = { id?: string | null; first_name: string; last_name: string; birth_date: string | null; federation_id?: string | null };
export type RosterDuplicate<T> = { athlete: T; reason: "federation_id" | "identity" };

/** Busca otra ficha con el mismo ID de federación o con el mismo apellido + nombre + nacimiento. */
export function findRosterDuplicate<T extends RosterIdentity>(candidate: RosterIdentity, roster: readonly T[]): RosterDuplicate<T> | null {
  const others = roster.filter(a => !candidate.id || a.id !== candidate.id);
  const fed = cleanFederationId(candidate.federation_id);
  if (fed) {
    const match = others.find(a => cleanFederationId(a.federation_id) === fed);
    if (match) return { athlete: match, reason: "federation_id" };
  }
  const last = rosterNameKey(candidate.last_name), first = rosterNameKey(candidate.first_name);
  if (last && first && candidate.birth_date) {
    const match = others.find(a => a.birth_date === candidate.birth_date && rosterNameKey(a.last_name) === last && rosterNameKey(a.first_name) === first);
    if (match) return { athlete: match, reason: "identity" };
  }
  return null;
}

export function describeRosterDuplicate(d: RosterDuplicate<RosterIdentity>) {
  const who = `${d.athlete.last_name}, ${d.athlete.first_name}`;
  return d.reason === "federation_id"
    ? `Ese ID de federación ya pertenece a ${who}.`
    : `Ya existe una ficha de ${who} con la misma fecha de nacimiento.`;
}

/** Primer problema de identidad (nombres, sexo, nacimiento, ID) o null si la ficha cumple con Hy-Tek. */
export function athleteIdentityError(v: { first_name: string; last_name: string; gender: string | null; birth_date: string | null; federation_id?: string | null }) {
  const r = athleteSchema.pick({ last_name: true, first_name: true, gender: true, birth_date: true, federation_id: true })
    .safeParse({ last_name: v.last_name, first_name: v.first_name, gender: v.gender ?? "", birth_date: v.birth_date ?? "", federation_id: v.federation_id ?? "" });
  return r.success ? null : (r.error.issues[0]?.message ?? "Revisa los datos del atleta.");
}

/** Datos que se copian a la ficha existente; los opcionales vacíos no borran lo que ya tenía. */
export function duplicateUpdatePayload(v: {
  first_name: string;
  last_name: string;
  gender: "M" | "F";
  birth_date: string;
  middle_initial?: string | null;
  preferred_name?: string | null;
  federation_id?: string | null;
  parental_consent_confirmed?: boolean;
  parental_consent_at?: string | null;
}) {
  const norm = normalizeRosterPersonData({
    first_name: v.first_name,
    last_name: v.last_name,
    middle_initial: v.middle_initial,
    preferred_name: v.preferred_name,
    federation_id: v.federation_id,
    gender: v.gender,
  });
  return {
    first_name: norm.first_name,
    last_name: norm.last_name,
    gender: v.gender,
    birth_date: v.birth_date,
    ...(norm.middle_initial ? { middle_initial: norm.middle_initial } : {}),
    ...(norm.preferred_name ? { preferred_name: norm.preferred_name } : {}),
    ...(norm.federation_id ? { federation_id: norm.federation_id } : {}),
    ...(v.parental_consent_confirmed
      ? {
          parental_consent_confirmed: true,
          parental_consent_at: v.parental_consent_at ?? new Date().toISOString(),
        }
      : {}),
  };
}

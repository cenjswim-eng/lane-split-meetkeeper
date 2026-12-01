/**
 * MÓDULO 2 & 3 Engine: Constructor de Plantillas (Meet Manager),
 * Cálculo de Timeline de Sesiones, Estándares, Elegibilidad por Age-Up Date
 * y Siembra en Pirámide / Circular (Team Manager).
 */

import type { HyTekCourse, ParsedSetupEventItem, ParsedTimeStandardItem } from "../hytek-bridge/hytek-core.ts";

export interface ScoringRulesConfig {
  individual: number[];
  relay: number[];
}

export interface MeetSetupConfig {
  name: string;
  location: string;
  city: string;
  startDate: string;
  endDate: string;
  ageUpDate: string;
  course: HyTekCourse;
  lanesCount: 6 | 8 | 10;
  scoringRules: ScoringRulesConfig;
}

export interface SessionConfig {
  sessionNumber: number;
  title: string;
  sessionDate: string;
  startTime: string; // HH:mm
  intervalSeconds: number; // ej. 10-15 segundos entre series
}

export interface TemplateEventDraft {
  id: string;
  eventNumber: string;
  distance: number;
  stroke: number; // 1=Libre, 2=Espalda, 3=Pecho, 4=Mariposa, 5=CI, 6=Relevo Libre, 7=Relevo Comb
  isRelay: boolean;
  gender: "F" | "M" | "X";
  minAge: number | null;
  maxAge: number | null;
  categoryLabel: string;
  roundType: "TIMED_FINALS" | "PRELIMS_FINALS";
  sessionNumber: number;
  minTimeMs: number | null;
  maxTimeMs: number | null;
  course: HyTekCourse;
}

export interface MeetTemplateModel {
  id: string;
  name: string;
  description: string;
  categoryLabel: string;
  course: HyTekCourse;
  lanesCount: 6 | 8 | 10;
  scoringRules: ScoringRulesConfig;
  sessions: SessionConfig[];
  events: TemplateEventDraft[];
  timeStandards: ParsedTimeStandardItem[];
  isPreset: boolean;
}

export const DEFAULT_SCORING_RULES: ScoringRulesConfig = {
  individual: [9, 7, 6, 5, 4, 3, 2, 1],
  relay: [18, 14, 12, 10, 8, 6, 4, 2],
};

export const DISTANCES_HYTEK = [25, 50, 100, 200, 400, 800, 1500] as const;

export const STROKES_HYTEK: { code: number; label: string; isRelay: boolean }[] = [
  { code: 1, label: "Libre", isRelay: false },
  { code: 2, label: "Espalda", isRelay: false },
  { code: 3, label: "Pecho", isRelay: false },
  { code: 4, label: "Mariposa", isRelay: false },
  { code: 5, label: "Combinado Individual (CI)", isRelay: false },
  { code: 6, label: "Relevo Libre (4x)", isRelay: true },
  { code: 7, label: "Relevo Combinado (4x)", isRelay: true },
];

export const CATEGORY_PRESETS: { label: string; minAge: number | null; maxAge: number | null }[] = [
  { label: "9-10 años (Infantil A)", minAge: 9, maxAge: 10 },
  { label: "10-11 años", minAge: 10, maxAge: 11 },
  { label: "11-12 años (Infantil B)", minAge: 11, maxAge: 12 },
  { label: "12-13 años", minAge: 12, maxAge: 13 },
  { label: "13-14 años (Juvenil A)", minAge: 13, maxAge: 14 },
  { label: "14-15 años", minAge: 14, maxAge: 15 },
  { label: "15-17 años (Juvenil B)", minAge: 15, maxAge: 17 },
  { label: "18+ / Abierto", minAge: null, maxAge: null },
];

export function nextNumericEventNumber(events: readonly { eventNumber: string }[]): number {
  let max = 0;
  for (const e of events) {
    const num = Number.parseInt(e.eventNumber, 10);
    if (Number.isFinite(num) && num > max) max = num;
  }
  return max + 1;
}

export function formatCategoryLabel(minAge: number | null, maxAge: number | null): string {
  if (minAge == null && maxAge == null) return "Abierto";
  if (minAge != null && maxAge == null) return `${minAge}+`;
  if (minAge == null && maxAge != null) return `≤${maxAge}`;
  return `${minAge}-${maxAge}`;
}

export interface EventBatchInput {
  startNumber: number;
  distance: number;
  stroke: number;
  minAge: number | null;
  maxAge: number | null;
  genderMode: "alternate_FM" | "F" | "M" | "X";
  roundType: "TIMED_FINALS" | "PRELIMS_FINALS";
  sessionNumber: number;
  course: HyTekCourse;
  minTimeMs?: number | null;
  maxTimeMs?: number | null;
}

/**
 * Constructor rápido de pruebas con numeración automática y alternancia de género (F -> M).
 */
export function buildEventBatch(input: EventBatchInput): TemplateEventDraft[] {
  const isRelay = input.stroke === 6 || input.stroke === 7;
  const genders: ("F" | "M" | "X")[] =
    input.genderMode === "alternate_FM" ? ["F", "M"] : [input.genderMode];
  const categoryLabel = formatCategoryLabel(input.minAge, input.maxAge);

  return genders.map((gender, idx) => {
    const evNum = String(input.startNumber + idx);
    return {
      id: `ev-${evNum}-${gender}-${input.distance}-${input.stroke}`,
      eventNumber: evNum,
      distance: input.distance,
      stroke: input.stroke,
      isRelay,
      gender,
      minAge: input.minAge,
      maxAge: input.maxAge,
      categoryLabel,
      roundType: input.roundType,
      sessionNumber: input.sessionNumber,
      minTimeMs: input.minTimeMs ?? null,
      maxTimeMs: input.maxTimeMs ?? null,
      course: input.course,
    };
  });
}

function estimateSingleHeatSwimSeconds(distance: number, stroke: number): number {
  // Tiempo base aproximado por cada 25m según estilo para estimación de Timeline MM
  const secPer25 =
    stroke === 3 || stroke === 7 ? 24 : stroke === 4 || stroke === 5 ? 21 : stroke === 2 ? 20 : 18;
  return Math.max(20, Math.round((distance / 25) * secPer25));
}

function parseClockMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return 9 * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatClockFromSeconds(totalSeconds: number): string {
  const wrapped = ((Math.round(totalSeconds) % 86400) + 86400) % 86400;
  const hrs = Math.floor(wrapped / 3600);
  const mins = Math.floor((wrapped % 3600) / 60);
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export interface TimelineEventSlot {
  eventNumber: string;
  label: string;
  estimatedHeats: number;
  durationSeconds: number;
  startClock: string;
  endClock: string;
}

export interface SessionTimelineSummary {
  sessionNumber: number;
  title: string;
  startClock: string;
  endClock: string;
  totalDurationSeconds: number;
  totalHeats: number;
  slots: TimelineEventSlot[];
}

export function eventHumanLabel(e: Pick<TemplateEventDraft, "distance" | "stroke" | "gender" | "categoryLabel">): string {
  const strokeName = STROKES_HYTEK.find((s) => s.code === e.stroke)?.label ?? "Libre";
  const g = e.gender === "F" ? "Fem." : e.gender === "M" ? "Masc." : "Mixto";
  return `${e.distance}m ${strokeName} · ${g} · ${e.categoryLabel}`;
}

/**
 * Calcula la línea de tiempo (Timeline) de una sesión según hora inicio,
 * cantidad de carriles, inscritos estimados e intervalo entre series.
 */
export function calculateSessionTimeline(
  session: SessionConfig,
  sessionEvents: readonly TemplateEventDraft[],
  lanesCount: 6 | 8 | 10,
  entriesByEventNumber: Record<string, number> = {}
): SessionTimelineSummary {
  let cursorSeconds = parseClockMinutes(session.startTime) * 60;
  const initialSeconds = cursorSeconds;
  let totalHeats = 0;
  const slots: TimelineEventSlot[] = [];
  const interval = Math.max(5, session.intervalSeconds || 15);

  for (const ev of sessionEvents) {
    const swimmers = entriesByEventNumber[ev.eventNumber] ?? lanesCount;
    const heats = Math.max(1, Math.ceil(swimmers / lanesCount));
    const roundMultiplier = ev.roundType === "PRELIMS_FINALS" ? 2 : 1;
    const swimSecPerHeat = estimateSingleHeatSwimSeconds(ev.distance, ev.stroke);
    const eventSeconds = heats * roundMultiplier * (swimSecPerHeat + interval);

    const startClock = formatClockFromSeconds(cursorSeconds);
    cursorSeconds += eventSeconds;
    const endClock = formatClockFromSeconds(cursorSeconds);
    totalHeats += heats * roundMultiplier;

    slots.push({
      eventNumber: ev.eventNumber,
      label: eventHumanLabel(ev),
      estimatedHeats: heats * roundMultiplier,
      durationSeconds: eventSeconds,
      startClock,
      endClock,
    });
  }

  return {
    sessionNumber: session.sessionNumber,
    title: session.title,
    startClock: formatClockFromSeconds(initialSeconds),
    endClock: formatClockFromSeconds(cursorSeconds),
    totalDurationSeconds: cursorSeconds - initialSeconds,
    totalHeats,
    slots,
  };
}

/**
 * Calcula la edad de un atleta exactamente a la Fecha de Corte (Age-Up Date).
 */
export function ageAtReferenceDate(birthDateIso: string | null | undefined, ageUpDateIso: string | null | undefined): number | null {
  if (!birthDateIso) return null;
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDateIso.trim());
  if (!b) return null;
  const refStr = ageUpDateIso || `${new Date().getUTCFullYear()}-12-31`;
  const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(refStr.trim());
  if (!r) return null;
  let age = Number(r[1]) - Number(b[1]);
  if (Number(r[2]) < Number(b[2]) || (Number(r[2]) === Number(b[2]) && Number(r[3]) < Number(b[3]))) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

export function isSwimmerEligibleForTemplateEvent(
  athlete: { birthDate?: string | null; gender?: string | null },
  event: Pick<TemplateEventDraft, "gender" | "minAge" | "maxAge">,
  ageUpDateIso: string
): boolean {
  const g = (athlete.gender ?? "").toUpperCase();
  if (event.gender !== "X" && g && g !== event.gender) return false;
  if (event.minAge == null && event.maxAge == null) return true;
  const age = ageAtReferenceDate(athlete.birthDate, ageUpDateIso);
  if (age == null) return false;
  if (event.minAge != null && age < event.minAge) return false;
  if (event.maxAge != null && age > event.maxAge) return false;
  return true;
}

export function validateSeedAgainstStandards(
  seedTimeMs: number | null,
  event: Pick<TemplateEventDraft, "minTimeMs" | "maxTimeMs">
): "NO_TIME" | "TOO_SLOW" | "TOO_FAST" | "QUALIFIED" | "NO_STANDARD" {
  if (event.minTimeMs == null && event.maxTimeMs == null) return "NO_STANDARD";
  if (seedTimeMs == null) return "NO_TIME";
  if (event.minTimeMs != null && seedTimeMs > event.minTimeMs) return "TOO_SLOW";
  if (event.maxTimeMs != null && seedTimeMs < event.maxTimeMs) return "TOO_FAST";
  return "QUALIFIED";
}

/**
 * Siembra pura en pirámide (de más lento a más rápido) y circular para eliminatorias.
 * Piscina de 8 carriles -> [4, 5, 3, 6, 2, 7, 1, 8].
 */
export function getPyramidLaneOrder(lanes: 6 | 8 | 10): number[] {
  if (lanes === 8) return [4, 5, 3, 6, 2, 7, 1, 8];
  if (lanes === 10) return [5, 6, 4, 7, 3, 8, 2, 9, 1, 10];
  return [3, 4, 2, 5, 1, 6];
}

export interface SimpleSeedInput {
  id: string;
  name: string;
  clubCode: string;
  seedTimeMs: number | null;
}

export interface SimpleSeededLane extends SimpleSeedInput {
  heat: number;
  lane: number;
}

export function seedTemplateEvent(
  entries: readonly SimpleSeedInput[],
  lanesCount: 6 | 8 | 10,
  mode: "timed" | "circle" = "timed"
): SimpleSeededLane[] {
  if (entries.length === 0) return [];
  const priority = getPyramidLaneOrder(lanesCount);
  const sorted = [...entries].sort((a, b) => {
    const at = a.seedTimeMs ?? Infinity;
    const bt = b.seedTimeMs ?? Infinity;
    if (at !== bt) return at - bt;
    return a.name.localeCompare(b.name);
  });

  const n = sorted.length;
  const heatCount = Math.ceil(n / lanesCount);
  const heatSizes = Array<number>(heatCount).fill(lanesCount);
  heatSizes[0] = n - (heatCount - 1) * lanesCount;
  if (heatCount > 1 && heatSizes[0]! < 3) {
    const need = 3 - heatSizes[0]!;
    heatSizes[0] = 3;
    heatSizes[1] = Math.max(3, (heatSizes[1] ?? lanesCount) - need);
  }

  const heats: SimpleSeedInput[][] = Array.from({ length: heatCount }, () => []);
  let cursor = 0;

  if (mode === "circle" && heatCount >= 2) {
    const circleHeats = Math.min(3, heatCount);
    const startHeat = heatCount - circleHeats;
    while (heats.slice(startHeat).some((h, idx) => h.length < (heatSizes[startHeat + idx] ?? 0))) {
      for (let h = heatCount - 1; h >= startHeat; h--) {
        if ((heats[h]?.length ?? 0) >= (heatSizes[h] ?? 0)) continue;
        const item = sorted[cursor++];
        if (item) heats[h]!.push(item);
      }
    }
    for (let h = startHeat - 1; h >= 0; h--) {
      const sz = heatSizes[h] ?? lanesCount;
      heats[h] = sorted.slice(cursor, cursor + sz);
      cursor += sz;
    }
  } else {
    // Última serie (heatCount - 1) lleva los tiempos más rápidos; series iniciales los más lentos/NT
    for (let h = heatCount - 1; h >= 0; h--) {
      const sz = heatSizes[h] ?? lanesCount;
      heats[h] = sorted.slice(cursor, cursor + sz);
      cursor += sz;
    }
  }

  return heats.flatMap((heatRows, hIdx) =>
    heatRows.map((row, lIdx) => ({
      ...row,
      heat: hIdx + 1,
      lane: priority[lIdx] ?? 1,
    }))
  );
}

/**
 * 3 Plantillas Maestras predefinidas listas para clonar en nuevos torneos.
 */
export const PRESET_MEET_TEMPLATES: MeetTemplateModel[] = [
  {
    id: "preset-estadal-scm",
    name: "Estadal Piscina Corta (25m)",
    description: "Programa completo en 2 sesiones para campeonatos estadales SCM.",
    categoryLabel: "Estadal SCM",
    course: "SCM",
    lanesCount: 8,
    scoringRules: DEFAULT_SCORING_RULES,
    sessions: [
      { sessionNumber: 1, title: "Sesión 1: Viernes Tarde", sessionDate: "", startTime: "16:30", intervalSeconds: 15 },
      { sessionNumber: 2, title: "Sesión 2: Sábado Mañana", sessionDate: "", startTime: "09:00", intervalSeconds: 15 },
    ],
    events: [
      ...buildEventBatch({ startNumber: 1, distance: 100, stroke: 1, minAge: 10, maxAge: 11, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 3, distance: 50, stroke: 4, minAge: 12, maxAge: 13, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 5, distance: 200, stroke: 5, minAge: 14, maxAge: 15, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 7, distance: 200, stroke: 6, minAge: null, maxAge: null, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 9, distance: 100, stroke: 2, minAge: 12, maxAge: 13, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 2, course: "SCM" }),
      ...buildEventBatch({ startNumber: 11, distance: 100, stroke: 3, minAge: 14, maxAge: 15, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 2, course: "SCM" }),
      ...buildEventBatch({ startNumber: 13, distance: 50, stroke: 1, minAge: null, maxAge: null, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 2, course: "SCM" }),
      ...buildEventBatch({ startNumber: 15, distance: 400, stroke: 7, minAge: null, maxAge: null, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 2, course: "SCM" }),
    ],
    timeStandards: [],
    isPreset: true,
  },
  {
    id: "preset-nacional-lcm",
    name: "Nacional por Categorías (50m)",
    description: "Eliminatorias y Finales en piscina olímpica con 400m/800m y relevos 4x100.",
    categoryLabel: "Nacional LCM",
    course: "LCM",
    lanesCount: 8,
    scoringRules: DEFAULT_SCORING_RULES,
    sessions: [
      { sessionNumber: 1, title: "Sesión 1: Eliminatorias Mañana", sessionDate: "", startTime: "08:30", intervalSeconds: 15 },
      { sessionNumber: 2, title: "Sesión 2: Finales Tarde", sessionDate: "", startTime: "17:00", intervalSeconds: 20 },
    ],
    events: [
      ...buildEventBatch({ startNumber: 1, distance: 400, stroke: 1, minAge: 13, maxAge: 14, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "LCM", minTimeMs: 315000 }),
      ...buildEventBatch({ startNumber: 3, distance: 100, stroke: 4, minAge: 15, maxAge: 17, genderMode: "alternate_FM", roundType: "PRELIMS_FINALS", sessionNumber: 1, course: "LCM", minTimeMs: 68500 }),
      ...buildEventBatch({ startNumber: 5, distance: 200, stroke: 3, minAge: 15, maxAge: 17, genderMode: "alternate_FM", roundType: "PRELIMS_FINALS", sessionNumber: 2, course: "LCM", minTimeMs: 175000 }),
      ...buildEventBatch({ startNumber: 7, distance: 400, stroke: 6, minAge: null, maxAge: null, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 2, course: "LCM" }),
    ],
    timeStandards: [],
    isPreset: true,
  },
  {
    id: "preset-festival-infantil",
    name: "Festival Infantil (25m · 6 carriles)",
    description: "Pruebas formativas 25m y 50m para categorías 9-10 y 11-12.",
    categoryLabel: "Infantil",
    course: "SCM",
    lanesCount: 6,
    scoringRules: { individual: [7, 5, 4, 3, 2, 1], relay: [14, 10, 8, 6, 4, 2] },
    sessions: [
      { sessionNumber: 1, title: "Sesión Única: Sábado Mañana", sessionDate: "", startTime: "09:00", intervalSeconds: 12 },
    ],
    events: [
      ...buildEventBatch({ startNumber: 1, distance: 25, stroke: 1, minAge: 9, maxAge: 10, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 3, distance: 50, stroke: 2, minAge: 9, maxAge: 10, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 5, distance: 50, stroke: 3, minAge: 11, maxAge: 12, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
      ...buildEventBatch({ startNumber: 7, distance: 100, stroke: 6, minAge: 9, maxAge: 12, genderMode: "alternate_FM", roundType: "TIMED_FINALS", sessionNumber: 1, course: "SCM" }),
    ],
    timeStandards: [],
    isPreset: true,
  },
];

export function cloneTemplateToMeetConfig(
  template: MeetTemplateModel,
  overrides: { name: string; startDate: string; endDate?: string; ageUpDate?: string; location?: string; city?: string }
): { setup: MeetSetupConfig; sessions: SessionConfig[]; events: TemplateEventDraft[] } {
  const startDate = overrides.startDate;
  const endDate = overrides.endDate || startDate;
  const ageUpDate = overrides.ageUpDate || `${startDate.slice(0, 4)}-12-31`;
  return {
    setup: {
      name: overrides.name,
      location: overrides.location ?? "",
      city: overrides.city ?? "",
      startDate,
      endDate,
      ageUpDate,
      course: template.course,
      lanesCount: template.lanesCount,
      scoringRules: template.scoringRules,
    },
    sessions: template.sessions.map((s) => ({ ...s, sessionDate: s.sessionDate || startDate })),
    events: template.events.map((e) => ({ ...e })),
  };
}

export function templateEventsToEv3Items(events: readonly TemplateEventDraft[]): ParsedSetupEventItem[] {
  return events.map((e) => ({
    eventNumber: e.eventNumber,
    distance: e.distance,
    stroke: e.stroke,
    gender: e.gender,
    isRelay: e.isRelay,
    roundType: e.roundType,
    minAge: e.minAge,
    maxAge: e.maxAge,
    course: e.course,
    sessionNumber: e.sessionNumber,
    entryFee: null,
    qualifyingTimesMs: e.minTimeMs != null ? { [e.course]: e.minTimeMs } : {},
    minTimeMs: e.minTimeMs,
    maxTimeMs: e.maxTimeMs,
  }));
}

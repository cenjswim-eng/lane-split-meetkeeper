import { ageAtDec31, ageGroup, aquaPoints, eventLabel, formatTime, STROKES } from "../swim.ts";
import type { ParsedFile } from "./types.ts";
import {
  getResultEffectiveRepresentation,
  normalizeEntityKey,
  resolveAthleteMasterHierarchy,
  resolveResultRepresentation,
  type EntityMappingRule,
  type RepresentationAthleteLike,
  type RepresentationClubLike,
  type RepresentationResultLike,
  type RepresentationType,
} from "./representationFilter.ts";

export interface ClubCategoryBreakdown {
  category: string;
  athletes: number;
  swims: number;
  validSwims: number;
  gold: number;
  silver: number;
  bronze: number;
  improvedCount: number;
  avgAqua: number;
}

export interface ClubStrokeBreakdown {
  strokeCode: number;
  strokeName: string;
  swims: number;
  validSwims: number;
  improvedCount: number;
  avgAqua: number;
  fastestAthlete: string | null;
  fastestEvent: string | null;
  fastestTime: string | null;
  fastestCourse: string | null;
}

export interface ClubAthleteSummaryRow {
  athleteKey: string;
  athleteName: string;
  gender: string;
  category: string;
  birthDate: string | null;
  federationId: string | null;
  swims: number;
  validSwims: number;
  dqCount: number;
  improvedCount: number;
  totalSavedMs: number;
  gold: number;
  silver: number;
  bronze: number;
  bestAqua: number;
  bestEvent: string | null;
  bestTime: string | null;
  bestCourse: string | null;
  representedEntities: string[];
  splitsCount: number;
  missingDob: boolean;
  missingFedId: boolean;
}

export interface ClubGeneralSummary {
  scopeLabel: string;
  clubCode: string;
  clubName: string;
  associationName: string | null;
  stateName: string | null;
  meetNames: string[];
  courses: string[];
  dateRange: { start: string | null; end: string | null };
  totals: {
    athletes: number;
    maleAthletes: number;
    femaleAthletes: number;
    unknownGenderAthletes: number;
    results: number;
    individualResults: number;
    relayResults: number;
    validResults: number;
    dqResults: number;
    nsResults: number;
    ntResults: number;
    resultsWithSplits: number;
    totalSplits: number;
  };
  improvements: {
    comparableWithSeed: number;
    improvedCount: number;
    worsenedCount: number;
    unchangedCount: number;
    improvementRatePct: number;
    totalSavedMs: number;
    bestImprovement: {
      athleteName: string;
      eventLabel: string;
      seedFormatted: string;
      finalFormatted: string;
      savedMs: number;
    } | null;
  };
  medalsAndPoints: {
    gold: number;
    silver: number;
    bronze: number;
    top8: number;
    totalAquaPoints: number;
    avgAquaPoints: number;
    peakAqua: {
      athleteName: string;
      points: number;
      eventLabel: string;
      timeFormatted: string;
      course: string;
    } | null;
  };
  representationCounts: Record<RepresentationType, number>;
  dataQuality: {
    missingDobAthletes: number;
    missingFedIdAthletes: number;
    dqEvents: Array<{ athleteName: string; eventLabel: string; meetName: string }>;
  };
  byCategory: ClubCategoryBreakdown[];
  byStroke: ClubStrokeBreakdown[];
  athletes: ClubAthleteSummaryRow[];
}

interface NormalizedSummaryRecord {
  athleteKey: string;
  athleteName: string;
  gender: string;
  birthDate: string | null;
  federationId: string | null;
  category: string;
  meetName: string;
  meetDate: string | null;
  distance: number;
  stroke: number;
  isRelay: boolean;
  course: string;
  seedMs: number | null;
  finalMs: number | null;
  status: string;
  isDq: boolean;
  place: number | null;
  aqua: number | null;
  splitsCount: number;
  repType: RepresentationType;
  repLabel: string;
}

function finalizeClubGeneralSummary(params: {
  scopeLabel: string;
  clubCode: string;
  clubName: string;
  associationName: string | null;
  stateName: string | null;
  records: NormalizedSummaryRecord[];
  extraAthletes?: Array<{
    athleteKey: string;
    athleteName: string;
    gender: string;
    birthDate: string | null;
    federationId: string | null;
    category: string;
  }>;
}): ClubGeneralSummary {
  const { scopeLabel, clubCode, clubName, associationName, stateName, records, extraAthletes = [] } = params;

  const meetNamesSet = new Set<string>();
  const coursesSet = new Set<string>();
  const dates: string[] = [];

  const repCounts: Record<RepresentationType, number> = { club: 0, asociacion: 0, estado: 0 };

  let individualResults = 0;
  let relayResults = 0;
  let validResults = 0;
  let dqResults = 0;
  let nsResults = 0;
  let ntResults = 0;
  let resultsWithSplits = 0;
  let totalSplits = 0;

  let comparableWithSeed = 0;
  let improvedCount = 0;
  let worsenedCount = 0;
  let unchangedCount = 0;
  let totalSavedMs = 0;
  let bestImprovement: ClubGeneralSummary["improvements"]["bestImprovement"] = null;

  let gold = 0;
  let silver = 0;
  let bronze = 0;
  let top8 = 0;
  let totalAquaPoints = 0;
  let aquaCount = 0;
  let peakAqua: ClubGeneralSummary["medalsAndPoints"]["peakAqua"] = null;

  const dqEvents: ClubGeneralSummary["dataQuality"]["dqEvents"] = [];

  const athMap = new Map<
    string,
    {
      row: ClubAthleteSummaryRow;
      repSet: Set<string>;
      aquaList: number[];
      bestScoreKey: { aqua: number; timeMs: number };
    }
  >();

  for (const ea of extraAthletes) {
    athMap.set(ea.athleteKey, {
      row: {
        athleteKey: ea.athleteKey,
        athleteName: ea.athleteName,
        gender: ea.gender,
        category: ea.category,
        birthDate: ea.birthDate,
        federationId: ea.federationId,
        swims: 0,
        validSwims: 0,
        dqCount: 0,
        improvedCount: 0,
        totalSavedMs: 0,
        gold: 0,
        silver: 0,
        bronze: 0,
        bestAqua: 0,
        bestEvent: null,
        bestTime: null,
        bestCourse: null,
        representedEntities: [],
        splitsCount: 0,
        missingDob: !ea.birthDate,
        missingFedId: !ea.federationId?.trim(),
      },
      repSet: new Set<string>(),
      aquaList: [],
      bestScoreKey: { aqua: -1, timeMs: Number.MAX_SAFE_INTEGER },
    });
  }

  const catMap = new Map<
    string,
    {
      athletes: Set<string>;
      swims: number;
      validSwims: number;
      gold: number;
      silver: number;
      bronze: number;
      improvedCount: number;
      aquaSum: number;
      aquaCount: number;
    }
  >();

  const strokeMap = new Map<
    number,
    {
      swims: number;
      validSwims: number;
      improvedCount: number;
      aquaSum: number;
      aquaCount: number;
      fastest: { timeMs: number; athlete: string; event: string; formatted: string; course: string } | null;
    }
  >();

  for (const r of records) {
    if (r.meetName) meetNamesSet.add(r.meetName);
    if (r.course) coursesSet.add(r.course);
    if (r.meetDate) dates.push(r.meetDate);

    repCounts[r.repType] = (repCounts[r.repType] || 0) + 1;

    if (r.isRelay) relayResults++;
    else individualResults++;

    const status = (r.status || (r.isDq ? "DQ" : r.finalMs != null ? "OK" : "NT")).toUpperCase();
    const isValid = !r.isDq && status === "OK" && r.finalMs != null && r.finalMs > 0;
    const evName = eventLabel(r.distance, r.stroke);

    if (r.isDq || status === "DQ") {
      dqResults++;
      dqEvents.push({ athleteName: r.athleteName, eventLabel: evName, meetName: r.meetName });
    } else if (status === "NS" || status === "SCR" || status === "DNF") {
      nsResults++;
    } else if (status === "NT" || r.finalMs == null || r.finalMs <= 0) {
      ntResults++;
    } else {
      validResults++;
    }

    if (r.splitsCount > 0) {
      resultsWithSplits++;
      totalSplits += r.splitsCount;
    }

    let isImproved = false;
    let savedMs = 0;
    if (isValid && r.seedMs != null && r.seedMs > 0 && r.finalMs != null) {
      comparableWithSeed++;
      savedMs = r.seedMs - r.finalMs;
      if (savedMs > 0) {
        isImproved = true;
        improvedCount++;
        totalSavedMs += savedMs;
        if (!bestImprovement || savedMs > bestImprovement.savedMs) {
          bestImprovement = {
            athleteName: r.athleteName,
            eventLabel: evName,
            seedFormatted: formatTime(r.seedMs),
            finalFormatted: formatTime(r.finalMs),
            savedMs,
          };
        }
      } else if (savedMs < 0) {
        worsenedCount++;
      } else {
        unchangedCount++;
      }
    }

    if (isValid && r.place != null && r.place > 0) {
      if (r.place === 1) gold++;
      else if (r.place === 2) silver++;
      else if (r.place === 3) bronze++;
      if (r.place <= 8) top8++;
    }

    const pts = isValid && r.aqua != null && r.aqua > 0 ? r.aqua : null;
    if (pts != null) {
      totalAquaPoints += pts;
      aquaCount++;
      if (!peakAqua || pts > peakAqua.points) {
        peakAqua = {
          athleteName: r.athleteName,
          points: pts,
          eventLabel: evName,
          timeFormatted: formatTime(r.finalMs),
          course: r.course,
        };
      }
    }

    // Por Atleta
    let athEntry = athMap.get(r.athleteKey);
    if (!athEntry) {
      athEntry = {
        row: {
          athleteKey: r.athleteKey,
          athleteName: r.athleteName,
          gender: r.gender,
          category: r.category,
          birthDate: r.birthDate,
          federationId: r.federationId,
          swims: 0,
          validSwims: 0,
          dqCount: 0,
          improvedCount: 0,
          totalSavedMs: 0,
          gold: 0,
          silver: 0,
          bronze: 0,
          bestAqua: 0,
          bestEvent: null,
          bestTime: null,
          bestCourse: null,
          representedEntities: [],
          splitsCount: 0,
          missingDob: !r.birthDate,
          missingFedId: !r.federationId?.trim(),
        },
        repSet: new Set<string>(),
        aquaList: [],
        bestScoreKey: { aqua: -1, timeMs: Number.MAX_SAFE_INTEGER },
      };
      athMap.set(r.athleteKey, athEntry);
    }

    athEntry.row.swims++;
    if (isValid) athEntry.row.validSwims++;
    if (r.isDq || status === "DQ") athEntry.row.dqCount++;
    if (isImproved) {
      athEntry.row.improvedCount++;
      athEntry.row.totalSavedMs += savedMs;
    }
    if (isValid && r.place === 1) athEntry.row.gold++;
    if (isValid && r.place === 2) athEntry.row.silver++;
    if (isValid && r.place === 3) athEntry.row.bronze++;
    athEntry.row.splitsCount += r.splitsCount;
    if (r.repLabel) athEntry.repSet.add(r.repLabel);

    if (pts != null) {
      athEntry.aquaList.push(pts);
      if (pts > athEntry.row.bestAqua) {
        athEntry.row.bestAqua = pts;
      }
    }
    if (isValid && r.finalMs != null) {
      const scoreAqua = pts ?? 0;
      if (
        scoreAqua > athEntry.bestScoreKey.aqua ||
        (scoreAqua === athEntry.bestScoreKey.aqua && r.finalMs < athEntry.bestScoreKey.timeMs)
      ) {
        athEntry.bestScoreKey = { aqua: scoreAqua, timeMs: r.finalMs };
        athEntry.row.bestEvent = evName;
        athEntry.row.bestTime = formatTime(r.finalMs);
        athEntry.row.bestCourse = r.course;
      }
    }

    // Por Categoría
    let catEntry = catMap.get(r.category);
    if (!catEntry) {
      catEntry = {
        athletes: new Set<string>(),
        swims: 0,
        validSwims: 0,
        gold: 0,
        silver: 0,
        bronze: 0,
        improvedCount: 0,
        aquaSum: 0,
        aquaCount: 0,
      };
      catMap.set(r.category, catEntry);
    }
    catEntry.athletes.add(r.athleteKey);
    catEntry.swims++;
    if (isValid) catEntry.validSwims++;
    if (isValid && r.place === 1) catEntry.gold++;
    if (isValid && r.place === 2) catEntry.silver++;
    if (isValid && r.place === 3) catEntry.bronze++;
    if (isImproved) catEntry.improvedCount++;
    if (pts != null) {
      catEntry.aquaSum += pts;
      catEntry.aquaCount++;
    }

    // Por Estilo
    let strokeEntry = strokeMap.get(r.stroke);
    if (!strokeEntry) {
      strokeEntry = {
        swims: 0,
        validSwims: 0,
        improvedCount: 0,
        aquaSum: 0,
        aquaCount: 0,
        fastest: null,
      };
      strokeMap.set(r.stroke, strokeEntry);
    }
    strokeEntry.swims++;
    if (isValid) {
      strokeEntry.validSwims++;
      if (r.finalMs != null && (!strokeEntry.fastest || r.finalMs < strokeEntry.fastest.timeMs)) {
        strokeEntry.fastest = {
          timeMs: r.finalMs,
          athlete: r.athleteName,
          event: evName,
          formatted: formatTime(r.finalMs),
          course: r.course,
        };
      }
    }
    if (isImproved) strokeEntry.improvedCount++;
    if (pts != null) {
      strokeEntry.aquaSum += pts;
      strokeEntry.aquaCount++;
    }
  }

  const athleteRows = Array.from(athMap.values())
    .map((entry) => {
      entry.row.representedEntities = Array.from(entry.repSet);
      return entry.row;
    })
    .sort(
      (a, b) =>
        b.bestAqua - a.bestAqua ||
        b.gold - a.gold ||
        b.validSwims - a.validSwims ||
        a.athleteName.localeCompare(b.athleteName, "es")
    );

  let maleAthletes = 0;
  let femaleAthletes = 0;
  let unknownGenderAthletes = 0;
  let missingDobAthletes = 0;
  let missingFedIdAthletes = 0;

  for (const a of athleteRows) {
    const g = a.gender.toUpperCase();
    if (g === "M") maleAthletes++;
    else if (g === "F") femaleAthletes++;
    else unknownGenderAthletes++;
    if (a.missingDob) missingDobAthletes++;
    if (a.missingFedId) missingFedIdAthletes++;
  }

  const byCategory: ClubCategoryBreakdown[] = Array.from(catMap.entries())
    .map(([category, c]) => ({
      category,
      athletes: c.athletes.size,
      swims: c.swims,
      validSwims: c.validSwims,
      gold: c.gold,
      silver: c.silver,
      bronze: c.bronze,
      improvedCount: c.improvedCount,
      avgAqua: c.aquaCount > 0 ? Math.round(c.aquaSum / c.aquaCount) : 0,
    }))
    .sort((a, b) => b.swims - a.swims || a.category.localeCompare(b.category, "es"));

  const byStroke: ClubStrokeBreakdown[] = Array.from(strokeMap.entries())
    .map(([strokeCode, s]) => ({
      strokeCode,
      strokeName: STROKES[strokeCode] || `Estilo ${strokeCode}`,
      swims: s.swims,
      validSwims: s.validSwims,
      improvedCount: s.improvedCount,
      avgAqua: s.aquaCount > 0 ? Math.round(s.aquaSum / s.aquaCount) : 0,
      fastestAthlete: s.fastest?.athlete ?? null,
      fastestEvent: s.fastest?.event ?? null,
      fastestTime: s.fastest?.formatted ?? null,
      fastestCourse: s.fastest?.course ?? null,
    }))
    .sort((a, b) => a.strokeCode - b.strokeCode);

  const sortedDates = [...dates].sort();

  return {
    scopeLabel,
    clubCode,
    clubName,
    associationName,
    stateName,
    meetNames: Array.from(meetNamesSet),
    courses: Array.from(coursesSet),
    dateRange: {
      start: sortedDates[0] ?? null,
      end: sortedDates[sortedDates.length - 1] ?? null,
    },
    totals: {
      athletes: athleteRows.length,
      maleAthletes,
      femaleAthletes,
      unknownGenderAthletes,
      results: records.length,
      individualResults,
      relayResults,
      validResults,
      dqResults,
      nsResults,
      ntResults,
      resultsWithSplits,
      totalSplits,
    },
    improvements: {
      comparableWithSeed,
      improvedCount,
      worsenedCount,
      unchangedCount,
      improvementRatePct: comparableWithSeed > 0 ? Math.round((improvedCount / comparableWithSeed) * 100) : 0,
      totalSavedMs,
      bestImprovement,
    },
    medalsAndPoints: {
      gold,
      silver,
      bronze,
      top8,
      totalAquaPoints,
      avgAquaPoints: aquaCount > 0 ? Math.round(totalAquaPoints / aquaCount) : 0,
      peakAqua,
    },
    representationCounts: repCounts,
    dataQuality: {
      missingDobAthletes,
      missingFedIdAthletes,
      dqEvents,
    },
    byCategory,
    byStroke,
    athletes: athleteRows,
  };
}

/**
 * Extrae un resumen general completo del club directamente desde un archivo recién parseado
 * (`ParsedFile`), antes o inmediatamente después de importar resultados (.hy3, .sd3, .cl2, .zip, PDF, Web).
 */
export function buildClubGeneralSummaryFromParsed(
  parsed: ParsedFile,
  options?: {
    targetClubCode?: string;
    targetClubName?: string;
    representationType?: RepresentationType;
    mappings?: readonly EntityMappingRule[];
    scopeLabel?: string;
  }
): ClubGeneralSummary {
  const repType = options?.representationType ?? "club";
  const mappings = options?.mappings ?? [];
  const filterKey = options?.targetClubCode ? normalizeEntityKey(options.targetClubCode) : null;
  const teamMap = new Map(parsed.teams.map((t) => [t.code.toUpperCase(), t]));
  const athMap = new Map(parsed.athletes.map((a) => [a.key, a]));

  const refYear = Number(parsed.meet.startDate?.slice(0, 4) || new Date().getFullYear());
  const defaultCourse = parsed.meet.course || "LCM";

  const filteredAthletes = parsed.athletes.filter((a) => {
    if (!filterKey || filterKey === "ALL") return true;
    const rawCode = (a.teamCode || "").toUpperCase();
    const resolved = resolveResultRepresentation(rawCode, teamMap.get(rawCode)?.name, repType, mappings);
    return (
      normalizeEntityKey(rawCode) === filterKey ||
      normalizeEntityKey(resolved.representation_code) === filterKey
    );
  });

  const targetAthletes = filteredAthletes.length > 0 ? filteredAthletes : parsed.athletes;
  const allowedKeys = new Set(targetAthletes.map((a) => a.key));

  const firstTeamCode =
    (options?.targetClubCode || targetAthletes[0]?.teamCode || parsed.teams[0]?.code || "CLUB")
      .toUpperCase()
      .trim();
  const firstTeamObj = teamMap.get(firstTeamCode);
  const firstResolved = resolveResultRepresentation(
    firstTeamCode,
    options?.targetClubName || firstTeamObj?.name,
    repType,
    mappings
  );

  const records: NormalizedSummaryRecord[] = [];
  for (const r of parsed.results) {
    if (!allowedKeys.has(r.athleteKey)) continue;
    const ath = athMap.get(r.athleteKey);
    const course = r.course || defaultCourse;
    const gender = (ath?.gender || r.gender || "—").toUpperCase();
    const age = ageAtDec31(ath?.birthDate ?? null, refYear);
    const category = age != null ? ageGroup(age) : "Sin categoría";
    const athleteName = ath
      ? `${ath.lastName}, ${ath.firstName}`.trim()
      : "Atleta";
    const teamCode = (ath?.teamCode || firstTeamCode).toUpperCase();
    const teamName = teamMap.get(teamCode)?.name || null;
    const resolved = resolveResultRepresentation(teamCode, teamName, repType, mappings);
    const pts = !r.isDq && r.finalMs && r.finalMs > 0
      ? aquaPoints(r.finalMs, course, gender === "F" || gender === "M" ? gender : null, r.distance, r.stroke)
      : null;

    records.push({
      athleteKey: r.athleteKey,
      athleteName,
      gender,
      birthDate: ath?.birthDate ?? null,
      federationId: ath?.federationId ?? null,
      category,
      meetName: parsed.meet.name || "Competencia importada",
      meetDate: parsed.meet.startDate ?? null,
      distance: r.distance,
      stroke: r.stroke,
      isRelay: r.stroke >= 6,
      course,
      seedMs: r.seedMs,
      finalMs: r.finalMs,
      status: r.status ?? (r.isDq ? "DQ" : r.finalMs == null ? "NT" : "OK"),
      isDq: r.isDq,
      place: r.place,
      aqua: pts,
      splitsCount: r.splits?.length ?? 0,
      repType: resolved.representation_type,
      repLabel: resolved.representation_name || resolved.representation_code,
    });
  }

  const extraAthletes = targetAthletes.map((ath) => {
    const age = ageAtDec31(ath.birthDate ?? null, refYear);
    return {
      athleteKey: ath.key,
      athleteName: `${ath.lastName}, ${ath.firstName}`.trim(),
      gender: (ath.gender || "—").toUpperCase(),
      birthDate: ath.birthDate ?? null,
      federationId: ath.federationId ?? null,
      category: age != null ? ageGroup(age) : "Sin categoría",
    };
  });

  return finalizeClubGeneralSummary({
    scopeLabel: options?.scopeLabel || `Resumen de Importación · ${parsed.meet.name || "Torneo"}`,
    clubCode: firstTeamCode,
    clubName: options?.targetClubName || firstTeamObj?.name || firstResolved.resolved_club_name || firstTeamCode,
    associationName: firstResolved.resolved_asociacion_name,
    stateName: firstResolved.resolved_estado_name,
    records,
    extraAthletes,
  });
}

/**
 * Extrae el resumen general del club desde resultados ya persistidos en base de datos.
 */
export function buildClubGeneralSummaryFromResults(
  results: readonly (RepresentationResultLike & {
    splits?: Array<{ split_distance?: number }> | null;
    events?: { distance: number; stroke: number; is_relay?: boolean | null } | null;
    meets?: { id?: string; name?: string | null; start_date?: string | null } | null;
  })[],
  athletes: readonly (RepresentationAthleteLike & { federation_id?: string | null })[],
  options?: {
    clubId?: string | null;
    clubCode?: string | null;
    clubName?: string | null;
    clubs?: readonly RepresentationClubLike[];
    mappings?: readonly EntityMappingRule[];
    scopeLabel?: string;
  }
): ClubGeneralSummary {
  const clubs = options?.clubs ?? [];
  const mappings = options?.mappings ?? [];
  const targetClubKey = options?.clubCode ? normalizeEntityKey(options.clubCode) : null;
  const athMap = new Map(athletes.map((a) => [a.id, a]));
  const currentYear = new Date().getFullYear();

  const matchingAthletes = athletes.filter((a) => {
    if (!options?.clubId && (!targetClubKey || targetClubKey === "ALL")) return true;
    if (options?.clubId && a.club_id === options.clubId) return true;
    const master = resolveAthleteMasterHierarchy(a, clubs, mappings);
    if (targetClubKey && master.clubCode && normalizeEntityKey(master.clubCode) === targetClubKey) return true;
    return false;
  });

  const allowedAthleteIds = new Set(matchingAthletes.map((a) => a.id));
  const records: NormalizedSummaryRecord[] = [];

  for (const r of results) {
    if (!allowedAthleteIds.has(r.athlete_id)) continue;
    const ath = athMap.get(r.athlete_id) ?? (r.athletes as (RepresentationAthleteLike & { federation_id?: string | null }) | null);
    if (!ath || !r.events) continue;

    const year = Number(r.meets?.start_date?.slice(0, 4) || currentYear);
    const age = ageAtDec31(ath.birth_date ?? null, year);
    const category = age != null ? ageGroup(age) : "Sin categoría";
    const athleteName = `${ath.last_name ?? ""}, ${ath.first_name ?? ""}`.replace(/^,\s*|,\s*$/g, "").trim() || "Atleta";
    const rep = getResultEffectiveRepresentation(r, ath, clubs, mappings);
    const typeTag = rep.type === "estado" ? "Estado" : rep.type === "asociacion" ? "Asociación" : "Club";
    const course = r.course || "LCM";
    const pts =
      r.aqua_points ??
      (!r.is_dq && r.final_time_ms && r.final_time_ms > 0
        ? aquaPoints(
            r.final_time_ms,
            course,
            ath.gender === "M" || ath.gender === "F" ? ath.gender : null,
            r.events.distance,
            r.events.stroke
          )
        : null);

    records.push({
      athleteKey: r.athlete_id,
      athleteName,
      gender: (ath.gender || "—").toUpperCase(),
      birthDate: ath.birth_date ?? null,
      federationId: (ath as any).federation_id ?? null,
      category,
      meetName: r.meets?.name || "Torneo Oficial",
      meetDate: r.meets?.start_date ?? null,
      distance: r.events.distance,
      stroke: r.events.stroke,
      isRelay: Boolean(r.events.is_relay || r.events.stroke >= 6),
      course,
      seedMs: r.seed_time_ms ?? null,
      finalMs: r.final_time_ms ?? null,
      status: r.status ?? (r.is_dq ? "DQ" : r.final_time_ms == null ? "NT" : "OK"),
      isDq: Boolean(r.is_dq),
      place: r.place ?? null,
      aqua: pts,
      splitsCount: r.splits?.length ?? 0,
      repType: rep.type,
      repLabel: `${rep.label} [${typeTag}]`,
    });
  }

  const firstMaster = matchingAthletes[0]
    ? resolveAthleteMasterHierarchy(matchingAthletes[0], clubs, mappings)
    : null;
  const resolvedCode = options?.clubCode || firstMaster?.clubCode || "CLUB";
  const resolvedName = options?.clubName || firstMaster?.clubName || resolvedCode;

  return finalizeClubGeneralSummary({
    scopeLabel: options?.scopeLabel || `Resumen General del Club · ${resolvedName}`,
    clubCode: resolvedCode,
    clubName: resolvedName,
    associationName: firstMaster?.asociacionName ?? null,
    stateName: firstMaster?.estadoName ?? null,
    records,
    extraAthletes: matchingAthletes.map((ath) => {
      const age = ageAtDec31(ath.birth_date ?? null, currentYear);
      return {
        athleteKey: ath.id,
        athleteName: `${ath.last_name ?? ""}, ${ath.first_name ?? ""}`.replace(/^,\s*|,\s*$/g, "").trim() || "Atleta",
        gender: (ath.gender || "—").toUpperCase(),
        birthDate: ath.birth_date ?? null,
        federationId: (ath as any).federation_id ?? null,
        category: age != null ? ageGroup(age) : "Sin categoría",
      };
    }),
  });
}

/**
 * Genera el texto ejecutivo del resumen del club listo para copiar o compartir por WhatsApp.
 */
export function formatClubSummaryText(summary: ClubGeneralSummary): string {
  const lines: string[] = [
    `📊 RESUMEN GENERAL DEL CLUB — ${summary.clubName} (${summary.clubCode})`,
    summary.meetNames.length ? `🏊 Torneos (${summary.meetNames.length}): ${summary.meetNames.slice(0, 4).join(", ")}${summary.meetNames.length > 4 ? "..." : ""}` : "",
    `👥 Atletas: ${summary.totals.athletes} (${summary.totals.femaleAthletes} F / ${summary.totals.maleAthletes} M)`,
    `⏱️ Participaciones: ${summary.totals.results} total · ${summary.totals.validResults} válidas · ${summary.totals.dqResults} DQ · ${summary.totals.resultsWithSplits} con parciales`,
    `📈 Mejoras vs Sembrado: ${summary.improvements.improvedCount}/${summary.improvements.comparableWithSeed} (${summary.improvements.improvementRatePct}%) · Tiempo descontado: ${(summary.improvements.totalSavedMs / 1000).toFixed(2)}s`,
    `🏅 Podios: 🥇 ${summary.medalsAndPoints.gold} · 🥈 ${summary.medalsAndPoints.silver} · 🥉 ${summary.medalsAndPoints.bronze} (Top 8: ${summary.medalsAndPoints.top8})`,
    `⭐ Puntos AQUA: Máximo ${summary.medalsAndPoints.peakAqua?.points ?? 0} (${summary.medalsAndPoints.peakAqua?.athleteName ?? "—"}) · Promedio ${summary.medalsAndPoints.avgAquaPoints}`,
    `🏛️ Representación: Club (${summary.representationCounts.club}) · Asociación (${summary.representationCounts.asociacion}) · Estado (${summary.representationCounts.estado})`,
  ];

  if (summary.improvements.bestImprovement) {
    const bi = summary.improvements.bestImprovement;
    lines.push(
      `🚀 Mayor mejora: ${bi.athleteName} en ${bi.eventLabel} (${bi.seedFormatted} → ${bi.finalFormatted}, -${(bi.savedMs / 1000).toFixed(2)}s)`
    );
  }

  if (summary.athletes.length > 0) {
    lines.push("", "🔝 Top atletas del club:");
    summary.athletes.slice(0, 5).forEach((a, i) => {
      lines.push(
        `${i + 1}. ${a.athleteName} (${a.category}) · ${a.validSwims} marcas · AQUA ${a.bestAqua} · ${a.bestEvent ?? "—"} (${a.bestTime ?? "—"})`
      );
    });
  }

  return lines.filter((l) => l !== "").join("\n");
}

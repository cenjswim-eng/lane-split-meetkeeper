/**
 * Puente de Integración entre el Scraper Web HY-TEK y SwimLaneCoach.app.
 * Convierte el resultado estructurado de HyTekWebCrawlResult en el modelo canónico ParsedFile,
 * garantizando compatibilidad total con `prepareImportPayload`, `importParsed`, y deduplicación idempotente.
 */

import type {
  ParsedFile,
  ParsedAthlete,
  ParsedResult,
  ParsedTeam,
  ParsedSplit,
} from "../hytek/types.ts";
import { normalizeTeamCode } from "../../data/fevedaClubs.ts";
import type { HyTekWebCrawlResult, HyTekWebEvent } from "./types.ts";

export interface WebImportPreview {
  meetName: string;
  startDate: string | null;
  endDate: string | null;
  course: string;
  totalEvents: number;
  totalAthletes: number;
  totalTeams: number;
  individualResultsCount: number;
  relayResultsCount: number;
  splitsCount: number;
  warnings: string[];
  parsedFile: ParsedFile;
}

/**
 * Convierte los resultados web rastreados en un `ParsedFile` estándar de SwimLaneCoach.
 * Mantiene la normalización de clubes oficiales FEVEDA, estimación de fechas de nacimiento
 * a partir de las edades del evento, e inclusión de parciales (splits).
 */
export function crawlResultToParsedFile(crawl: HyTekWebCrawlResult): ParsedFile {
  const meetYear = crawl.meet.startDate
    ? Number(crawl.meet.startDate.slice(0, 4))
    : new Date().getFullYear();

  const teamsMap = new Map<string, ParsedTeam>();
  const athletesMap = new Map<string, ParsedAthlete>();
  const results: ParsedResult[] = [];
  const warnings = [...crawl.warnings];

  // Helper para registrar un atleta
  const registerAthlete = (
    lastName: string,
    firstName: string,
    teamCode: string,
    age: number | null,
    eventGender: "M" | "F" | "X"
  ): string => {
    const normTeam = normalizeTeamCode(teamCode, teamCode);
    const code = normTeam.code;
    if (!teamsMap.has(code)) {
      teamsMap.set(code, { code, name: normTeam.name, lsc: normTeam.lsc });
    }

    const cleanLast = lastName.trim();
    const cleanFirst = firstName.trim();
    const key = `web:${code}|${cleanLast.toLowerCase()}|${cleanFirst.toLowerCase()}`;

    const numAge = age && age > 0 ? age : 14;
    const estimatedBirthDate = `${meetYear - numAge}-01-01`;
    const gender = eventGender === "X" ? null : eventGender;

    if (!athletesMap.has(key)) {
      athletesMap.set(key, {
        key,
        tmId: null,
        federationId: null,
        firstName: cleanFirst,
        lastName: cleanLast,
        birthDate: estimatedBirthDate,
        gender,
        teamCode: code,
      });
    } else {
      const existing = athletesMap.get(key)!;
      if (gender && !existing.gender) existing.gender = gender;
    }

    return key;
  };

  // Procesar cada evento
  for (const ev of crawl.events) {
    if (!ev.isRelay) {
      // ------------------------------------
      // Pruebas Individuales
      // ------------------------------------
      for (const r of ev.results) {
        const athleteKey = registerAthlete(
          r.lastName,
          r.firstName,
          r.teamCode,
          r.age ?? ev.minAge,
          ev.gender
        );

        const splits: ParsedSplit[] = r.splits.map((s) => ({
          distance: s.distance,
          cumulative_ms: s.cumulativeMs,
        }));

        results.push({
          athleteKey,
          eventNumber: ev.eventNumber,
          distance: ev.distance,
          stroke: ev.stroke,
          gender: ev.gender,
          minAge: ev.minAge,
          maxAge: ev.maxAge,
          seedMs: r.seedMs,
          finalMs: r.finalMs,
          course: ev.course,
          place: r.place,
          isDq: r.isDq,
          status: r.status as any,
          round: ev.round,
          splits,
        });
      }
    } else {
      // ------------------------------------
      // Relevos
      // ------------------------------------
      for (const rel of ev.relayResults) {
        // Registrar a los 4 nadadores del equipo
        let leadOffKey: string | null = null;
        for (const sw of rel.swimmers) {
          const key = registerAthlete(
            sw.lastName,
            sw.firstName,
            rel.teamCode,
            sw.age ?? ev.minAge,
            ev.gender
          );
          if (sw.order === 1) {
            leadOffKey = key;
          }
        }

        // Si hay posta inicial con tiempo de posta oficial (Lead-off), se registra como marca individual
        // En 4x100 Libre (distancia 400), el lead-off es 100m Libre
        const leadOffDistance = ev.distance / 4;
        const leadOffSplit = rel.splits.find((s) => s.distance === leadOffDistance);

        if (leadOffKey && leadOffSplit && leadOffSplit.cumulativeMs > 0 && !rel.isDq) {
          const leadOffStroke = ev.stroke === 7 ? 2 : 1; // En estilos el 1er estilo es Espalda (2), en libre es Libre (1)
          results.push({
            athleteKey: leadOffKey,
            eventNumber: `${ev.eventNumber}-L1`,
            distance: leadOffDistance,
            stroke: leadOffStroke,
            gender: ev.gender,
            minAge: ev.minAge,
            maxAge: ev.maxAge,
            seedMs: null,
            finalMs: leadOffSplit.cumulativeMs,
            course: ev.course,
            place: null,
            isDq: false,
            status: "OK",
            round: ev.round,
            splits: [{ distance: leadOffDistance, cumulative_ms: leadOffSplit.cumulativeMs }],
          });
        }
      }
    }
  }

  return {
    format: "PDF", // Compatible con el pipeline estándar de resultados
    meet: {
      name: crawl.meet.name,
      location: crawl.meet.location,
      startDate: crawl.meet.startDate,
      endDate: crawl.meet.endDate,
      course: crawl.meet.course,
    },
    teams: Array.from(teamsMap.values()),
    athletes: Array.from(athletesMap.values()),
    results,
    warnings,
  };
}

/**
 * Genera una vista previa del parseo antes de confirmar la importación a la base de datos.
 */
export function buildWebImportPreview(crawl: HyTekWebCrawlResult): WebImportPreview {
  const parsedFile = crawlResultToParsedFile(crawl);

  let individualResultsCount = 0;
  let relayResultsCount = 0;
  let splitsCount = 0;

  for (const ev of crawl.events) {
    if (ev.isRelay) {
      relayResultsCount += ev.relayResults.length;
      for (const r of ev.relayResults) splitsCount += r.splits.length;
    } else {
      individualResultsCount += ev.results.length;
      for (const r of ev.results) splitsCount += r.splits.length;
    }
  }

  return {
    meetName: crawl.meet.name,
    startDate: crawl.meet.startDate,
    endDate: crawl.meet.endDate,
    course: crawl.meet.course,
    totalEvents: crawl.events.length,
    totalAthletes: parsedFile.athletes.length,
    totalTeams: parsedFile.teams.length,
    individualResultsCount,
    relayResultsCount,
    splitsCount,
    warnings: parsedFile.warnings,
    parsedFile,
  };
}

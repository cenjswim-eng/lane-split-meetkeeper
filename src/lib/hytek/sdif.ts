import { parseTime, parseSwimTime, sdifTime, ageAtDec31 } from "../swim";
import { col, courseFromCode, mdyToIso, type ParsedFile, type ParsedResult } from "./types";
import { normalizeTeamCode } from "@/data/fevedaClubs";
import { buildMeetManagerEntries } from "./meet-manager-entries";
import { sanitizeImportedText } from "./hytekImportShield";

/** Parser for SDIF v3 files (.SD3 / .CL2), the USA Swimming standard exported by Meet Manager. */
export function parseSdif(text: string): ParsedFile {
  const out: ParsedFile = {
    format: "SDIF",
    meet: { name: "Competencia sin nombre", location: null, startDate: null, endDate: null, course: "LCM" },
    teams: [],
    athletes: [],
    results: [],
    warnings: [],
    warningDetails: [],
  };
  let teamCode: string | null = null;
  let fileCode = "";
  const seen = new Set<string>();
  let last: ParsedResult[] = [];

  for (const [index, raw] of text.split(/\r\n|\n|\r/).entries()) {
    if (!raw.trim()) continue;
    const line = raw.padEnd(160, " ");
    const type = line.slice(0, 2);
    const warn = (message: string) => { out.warnings.push(`Línea ${index + 1} (${type}): ${message}`); out.warningDetails?.push({ lineNumber: index + 1, lineCode: type, message, rawLine: raw }); };
    if (type === "A0") {
      fileCode = col(line, 12, 13);
    } else if (type === "B1") {
      out.meet.name = sanitizeImportedText(col(line, 12, 41), 120) || out.meet.name;
      out.meet.location = sanitizeImportedText([col(line, 86, 105), col(line, 106, 107)].filter(Boolean).join(", "), 120) || null;
      out.meet.startDate = mdyToIso(col(line, 122, 129));
      out.meet.endDate = mdyToIso(col(line, 130, 137));
      out.meet.course = courseFromCode(col(line, 150, 150), "LCM");
    } else if (type === "C1") {
      last = [];
      // Legacy CL2 places team code at 18; standard SDIF at 12. Detect the empty reserved field.
      const standard = Boolean(col(line, 12, 17));
      const rawCode = sanitizeImportedText(standard ? col(line, 12, 17) : col(line, 18, 23), 10);
      const rawName = sanitizeImportedText(standard ? col(line, 18, 47) : col(line, 24, 53), 60) || rawCode;
      const normalized = normalizeTeamCode(rawCode, rawName);
      teamCode = normalized.code;
      out.teams.push({ code: normalized.code, name: sanitizeImportedText(normalized.name, 80), lsc: normalized.lsc });
    } else if (type === "D0") {
      const fullName = sanitizeImportedText(col(line, 12, 39), 60);
      const [lastNameRaw = "", firstRestRaw = ""] = fullName.split(",").map((s) => s.trim());
      const lastName = sanitizeImportedText(lastNameRaw, 40);
      const firstName = sanitizeImportedText(firstRestRaw, 40);
      const uss = sanitizeImportedText(col(line, 40, 51), 20) || null;
      const birth = mdyToIso(col(line, 56, 63));
      const gender = col(line, 66, 66).toUpperCase() || null;
      const distRaw = col(line, 68, 71);
      const strokeRaw = col(line, 72, 72);
      const isPureRosterRow = (fileCode === "02" || fileCode === "20") && !distRaw && !strokeRaw;
      last = [];
      if (
        !firstName ||
        !lastName ||
        !["M", "F", "X"].includes(gender ?? "") ||
        (!isPureRosterRow &&
          (!Number.isInteger(Number(distRaw)) || Number(distRaw) <= 0 || ![1, 2, 3, 4, 5, 6, 7].includes(Number(strokeRaw))))
      ) {
        warn("Atleta o prueba con campos no reconocidos; se omite este registro.");
        continue;
      }
      if (col(line,56,63) && !birth) warn("Fecha de nacimiento inválida; requiere revisión.");
      const key = uss ? `SDIF:${uss}` : `SDIF:${lastName}|${firstName}|${birth ?? ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.athletes.push({ key, tmId: null, federationId: uss, firstName, lastName, birthDate: birth, gender, teamCode });
      }
      if (isPureRosterRow) continue;
      const ageCode = col(line, 77, 80);
      const lo = /^\d\d/.test(ageCode) ? Number(ageCode.slice(0, 2)) : null;
      const hiRaw = ageCode.slice(2, 4);
      const hi = /^\d\d$/.test(hiRaw) ? Number(hiRaw) : null;
      const base = {
        athleteKey: key,
        eventNumber: col(line, 73, 76) || null,
        distance: Number(col(line, 68, 71)) || 0,
        stroke: Number(col(line, 72, 72)) || 1,
        gender: col(line, 67, 67).toUpperCase() || gender,
        minAge: lo,
        maxAge: hi,
        seedMs: parseTime(col(line, 89, 96)),
      };
      last = [];
      const prelim = col(line, 98, 105);
      const finals = col(line, 116, 123);
      const seedCourse = courseFromCode(col(line,97,97),out.meet.course);
      const statusOf = (value: string): NonNullable<ParsedResult["status"]> => { const t = parseSwimTime(value); if(t.status === "INVALID") { warn("Tiempo inválido; no reemplazará marcas existentes."); return "NT"; } if (["DQ","NS","SCR","DNF"].includes(t.status)) warn(`Estado ${t.status}: ${firstName} ${lastName}.`); return t.status; };
      if (prelim) {
        const r: ParsedResult = { ...base, finalMs: parseTime(prelim), status: statusOf(prelim), course: courseFromCode(col(line, 106, 106), seedCourse), place: Number(col(line, 133, 135)) || null, isDq: /DQ/i.test(prelim), round: "P", splits: [] };
        out.results.push(r);
        last.push(r);
      }
      if (finals || !prelim) {
        const r: ParsedResult = { ...base, finalMs: parseTime(finals), status: statusOf(finals), course: courseFromCode(col(line, 124, 124), seedCourse), place: Number(col(line, 136, 138)) || null, isDq: /DQ/i.test(finals), round: "F", splits: [] };
        out.results.push(r);
        last.push(r);
      }
    } else if (type === "G0") {
      const splitDist = Number(col(line, 59, 62)) || 50;
      const isCumulative = col(line, 63, 63).toUpperCase() !== "I";
      const seq = Number(col(line, 56, 56)) || 1;
      const round = col(line, 144, 144).toUpperCase() === "P" ? "P" : "F";
      const target = last.find((r) => r.round === round) ?? last[last.length - 1];
      if (!target) { warn("Parciels sans résultat individuel précédent; registre ignoré."); continue; }
      let acc = target.splits.at(-1)?.cumulative_ms ?? 0;
      for (let i = 0; i < 10; i++) {
        const ms = parseTime(line.slice(63 + i * 8, 71 + i * 8));
        if (!ms) continue;
        const n = (seq - 1) * 10 + i + 1;
        acc = isCumulative ? ms : acc + ms;
        if (n * splitDist > target.distance || target.splits.some(s=>s.distance === n*splitDist) || acc <= (target.splits.at(-1)?.cumulative_ms ?? 0)) { warn("Parcial incompatible o no creciente; se omite."); continue; }
        target.splits.push({ distance: n * splitDist, cumulative_ms: acc });
      }
    } else if (!["A0","A1","C2","D3","Z0"].includes(type)) {
      last = [];
      warn("Registro no compatible con pruebas individuales; se omite.");
    }
  }
  return out;
}

/* ---------------- Export ---------------- */
const pad = (s: string | number | null | undefined, n: number) => String(s ?? "").slice(0, n).padEnd(n, " ");
const isoToMdy = (iso: string | null) => (iso ? `${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(0, 4)}` : "");
const COURSE_CODE: Record<string, string> = { LCM: "L", SCM: "S", SCY: "Y" };

export interface ExportRow {
  athlete: { first_name: string; last_name: string; federation_id: string | null; birth_date: string | null; gender: string | null; team_code: string | null };
  event: { event_number: string | null; distance: number; stroke: number; gender: string | null; min_age: number | null; max_age: number | null };
  seed_time_ms: number | null;
  final_time_ms: number | null;
  is_dq: boolean;
  place: number | null;
  aqua_points: number | null;
  course: string | null;
  round: string | null;
  splits: { split_distance: number; cumulative_time_ms: number }[];
}

/** Helper para generar registros SDIF v3 de exactamente 160 caracteres ASCII */
function sdifLine(type: string, fields: [number, number, string | number, boolean?][]): string {
  const line = Array<string>(160).fill(" ");
  const asciiSafe = (val: string | number | null | undefined) =>
    String(val ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x20-\x7e]/g, " ");

  line[0] = type[0] ?? " ";
  line[1] = type[1] ?? " ";
  line[2] = "1"; // Versión 1 del formato de registro

  for (const [start, width, raw, right] of fields) {
    const val = asciiSafe(raw);
    const truncated = val.slice(0, width);
    const padded = right ? truncated.padStart(width, " ") : truncated.padEnd(width, " ");
    for (let i = 0; i < width; i++) {
      line[start - 1 + i] = padded[i] ?? " ";
    }
  }

  return line.join("");
}

export function buildSd3(
  meet: { name: string; location: string | null; start_date: string | null; end_date: string | null; course: string },
  rows: ExportRow[],
  teams: { code: string; name: string }[],
  kind: "results" | "entries" = "results",
  now = new Date()
): string {
  if (kind === "entries") {
    return buildMeetManagerEntries(meet, rows, teams, now);
  }

  const course = COURSE_CODE[meet.course] ?? "L";
  const nowIsoDate = now.toISOString().slice(0, 10);
  const startDateMdy = isoToMdy(meet.start_date);
  const endDateMdy = isoToMdy(meet.end_date ?? meet.start_date);

  const lines: string[] = [];

  // A0: File Description Record (1 por archivo)
  // File Code 02 = Resultados de Competencia
  lines.push(
    sdifLine("A0", [
      [4, 8, "V3.0"],
      [12, 2, "02"],
      [14, 30, `Resultados ${meet.name}`],
      [44, 20, "Swim Lane Coach"],
      [64, 10, "1.0"],
      [106, 8, isoToMdy(nowIsoDate)],
    ])
  );

  // B1: Meet Record (1 por archivo)
  lines.push(
    sdifLine("B1", [
      [12, 30, meet.name],
      [86, 20, meet.location ?? ""],
      [122, 8, startDateMdy],
      [130, 8, endDateMdy],
      [150, 1, course],
    ])
  );

  // Agrupar por equipo
  const byTeam = new Map<string, ExportRow[]>();
  for (const r of rows) {
    const k = (r.athlete.team_code ?? "UNAT").trim().toUpperCase();
    const group = byTeam.get(k) ?? [];
    group.push(r);
    byTeam.set(k, group);
  }

  let totalDRecords = 0;
  let totalGRecords = 0;
  const allSwimmers = new Set<string>();

  for (const [code, group] of byTeam) {
    const teamCodePadded = code.length <= 4 ? code.padStart(6) : code.padEnd(6);
    const teamName = teams.find((t) => t.code === code)?.name ?? code;
    const shortName = teamName.slice(0, 16);

    const teamSwimmers = new Set<string>();
    for (const r of group) {
      teamSwimmers.add(`${r.athlete.last_name}|${r.athlete.first_name}|${r.athlete.birth_date}|${r.athlete.gender}`);
      allSwimmers.add(`${code}|${r.athlete.last_name}|${r.athlete.first_name}|${r.athlete.birth_date}|${r.athlete.gender}`);
    }

    // C1: Team ID Record
    lines.push(
      sdifLine("C1", [
        [12, 6, teamCodePadded],
        [18, 30, teamName],
        [48, 16, shortName],
        [80, 1, "C"],
      ])
    );

    // C2: Team Summary Record
    lines.push(
      sdifLine("C2", [
        [12, 6, teamCodePadded],
        [60, 6, group.length, true],
        [66, 6, teamSwimmers.size, true],
        [72, 5, 0, true],
        [77, 6, 0, true],
        [83, 6, 0, true],
        [89, 16, shortName],
      ])
    );

    for (const r of group) {
      const a = r.athlete;
      const e = r.event;
      const strokeCode = [1, 2, 3, 4, 5].includes(e.stroke) ? e.stroke : 1;
      const ageNum = a.birth_date ? ageAtDec31(a.birth_date, now.getFullYear()) : null;
      const ageStr = ageNum != null ? String(Math.max(0, Math.min(99, ageNum))).padStart(2, "0") : "  ";
      const ageGroupCode = `${e.min_age == null ? "UN" : String(e.min_age).padStart(2, "0")}${e.max_age == null || e.max_age >= 99 ? "OV" : String(e.max_age).padStart(2, "0")}`;
      const rowCourse = COURSE_CODE[r.course ?? meet.course] ?? course;

      const isPrelim = r.round === "P";
      const prelimTime = isPrelim && r.final_time_ms != null ? sdifTime(r.final_time_ms) : "";
      const prelimPlace = isPrelim && r.place != null ? String(r.place).padStart(3) : "";

      let finalsTime = "";
      if (!isPrelim) {
        if (r.is_dq) finalsTime = "      DQ";
        else if (r.final_time_ms != null) finalsTime = sdifTime(r.final_time_ms);
      }
      const finalsPlace = !isPrelim && r.place != null ? String(r.place).padStart(3) : "";
      const seedTime = r.seed_time_ms != null ? sdifTime(r.seed_time_ms) : "";
      const points = r.aqua_points != null ? String(r.aqua_points).padStart(4) : "";

      // D0: Individual Event Record
      lines.push(
        sdifLine("D0", [
          [12, 28, `${a.last_name}, ${a.first_name}`],
          [40, 12, (a.federation_id ?? "").replace(/[^A-Za-z0-9]/g, "")],
          [52, 1, code === "UN" || code === "UNAT" ? "U" : "A"],
          [56, 8, isoToMdy(a.birth_date)],
          [64, 2, ageStr, true],
          [66, 1, a.gender ?? ""],
          [67, 1, e.gender ?? a.gender ?? ""],
          [68, 4, e.distance, true],
          [72, 1, strokeCode],
          [73, 4, e.event_number ?? "", /^\d+$/.test(e.event_number ?? "")],
          [77, 4, ageGroupCode],
          [81, 8, startDateMdy],
          [89, 8, seedTime, true],
          [97, 1, seedTime ? rowCourse : " "],
          [98, 8, prelimTime, true],
          [106, 1, prelimTime ? rowCourse : " "],
          [116, 8, finalsTime, true],
          [124, 1, finalsTime ? rowCourse : " "],
          // SDIF v3: puesto de eliminatoria 133-135, puesto de final 136-138, puntos 139-142.
          [133, 3, prelimPlace, true],
          [136, 3, finalsPlace, true],
          [139, 4, points, true],
        ])
      );
      totalDRecords++;

      // G0: Split records (parciales si existen en resultados)
      const splits = [...(r.splits || [])].sort((s1, s2) => s1.split_distance - s2.split_distance);
      if (splits.length > 0) {
        const totalSplits = splits.length;
        const interval = splits[0]?.split_distance || 50;
        for (let i = 0; i < totalSplits; i += 10) {
          const chunk = splits.slice(i, i + 10).map((s) => sdifTime(s.cumulative_time_ms)).join("");
          const splitNumber = Math.floor(i / 10) + 1;
          lines.push(
            sdifLine("G0", [
              // SDIF v3 G0: nombre 16-43, ID 44-55, secuencia 56, total 57-58,
              // distancia 59-62, código 63, tiempos desde 64 (8 c/u), ronda 144.
              [16, 28, `${a.last_name}, ${a.first_name}`],
              [44, 12, (a.federation_id ?? "").replace(/[^A-Za-z0-9]/g, "")],
              [56, 1, String(splitNumber)],
              [57, 2, String(totalSplits), true],
              [59, 4, String(interval), true],
              [63, 1, "C"],
              [64, chunk.length, chunk],
              [144, 1, isPrelim ? "P" : "F"],
            ])
          );
          totalGRecords++;
        }
      }
    }
  }

  // Z0: File Terminator Record (con conteos exactos de registros)
  const teamCount = byTeam.size;
  lines.push(
    sdifLine("Z0", [
      [12, 2, "02"], // 02: Results file
      [14, 30, `Fin de archivo ${meet.name}`],
      [44, 3, 1, true], // 1 B record
      [47, 3, 1, true], // 1 meet record
      [50, 4, teamCount * 2, true], // C records (C1 + C2)
      [54, 4, teamCount, true], // Teams count
      [58, 6, totalDRecords, true], // D records count
      [64, 6, allSwimmers.size, true], // Swimmers count
      [70, 5, 0, true], // E records (relays)
      [75, 6, 0, true], // F records (relay swimmers)
      [81, 6, totalGRecords, true], // G records (splits)
    ])
  );

  return lines.join("\r\n") + "\r\n";
}

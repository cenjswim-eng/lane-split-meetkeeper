import { ageAtDec31 } from "../swim.ts";

export interface TeamManagerClubInfo {
  code: string;
  name: string;
  short_name?: string | null;
  region_lsc?: string | null;
  head_coach?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  city?: string | null;
  postal_code?: string | null;
  country_code?: string | null;
  licensed_to?: string | null;
}

export interface TeamManagerAthlete {
  id?: string;
  first_name: string;
  last_name: string;
  middle_initial?: string | null;
  preferred_name?: string | null;
  gender: string | null;
  birth_date: string | null;
  federation_id?: string | null;
  team_code?: string | null;
  team2_code?: string | null;
  team3_code?: string | null;
  group?: string | null;
  school_year?: string | null;
  is_active?: boolean;
}

export interface TeamManagerRosterPdfData {
  licensedTo: string;
  softwareLabel: string;
  dateLabel: string;
  title: string;
  clubHeader: string;
  teamCode: string;
  rows: Array<{
    name: string;
    gender: string;
    age: string;
    birthdate: string;
    idNumber: string;
    group: string;
    schoolYr: string;
    team1: string;
    team2: string;
    team3: string;
  }>;
  totalAthletes: number;
}

export interface RosterNormalizationInput {
  id?: string;
  first_name?: string | null;
  last_name?: string | null;
  middle_initial?: string | null;
  preferred_name?: string | null;
  federation_id?: string | null;
  gender?: string | null;
}

export interface NormalizedRosterPerson {
  first_name: string;
  last_name: string;
  middle_initial: string | null;
  preferred_name: string | null;
  federation_id: string | null;
  gender: "M" | "F" | null;
  displayName: string;
  rosterName: string;
}

const SPANISH_LOWER_PARTICLES = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "y",
  "da",
  "do",
  "dos",
  "das",
  "van",
  "von",
]);

function capitalizeSegment(seg: string): string {
  if (!seg) return "";
  return seg[0]!.toLocaleUpperCase("es") + seg.slice(1).toLocaleLowerCase("es");
}

/**
 * Formatea nombres/apellidos en Title Case limpio estilo HY-TEK Team Manager 8.0
 * (ej. "ALVIZU" -> "Alvizu", "CABRÉ" -> "Cabré", "MARIA DE LOS ANGELES" -> "Maria de los Angeles").
 */
export function formatRosterTitleCase(raw: string | null | undefined, maxLength?: number): string {
  const cleaned = String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";

  const words = cleaned.split(" ").filter(Boolean);
  const formatted = words
    .map((word, idx) => {
      const lower = word.toLocaleLowerCase("es");
      if (idx > 0 && SPANISH_LOWER_PARTICLES.has(lower)) {
        return lower;
      }
      // Preserva guiones y apóstrofos compuestos (ej. Jean-Paul, O'Connor)
      return lower
        .split("-")
        .map((hyphenPart) =>
          hyphenPart
            .split("'")
            .map((apoPart) => capitalizeSegment(apoPart))
            .join("'")
        )
        .join("-");
    })
    .join(" ");

  if (typeof maxLength === "number" && maxLength > 0 && formatted.length > maxLength) {
    return formatted.slice(0, maxLength).trimEnd();
  }
  return formatted;
}

/**
 * Formatea cédulas / ID# al estándar visual de Team Manager 8.0:
 * Cédulas venezolanas (V-33440206, V33440206, 33440206, 33 440 206, 33.440.206) -> "33.440.206".
 * Preserva IDs alfanuméricos internacionales/FEVEDA sin espacios en mayúsculas (máx. 14 chars).
 */
export function formatRosterCedula(raw: string | null | undefined): string {
  const rawStr = String(raw ?? "").trim();
  if (!rawStr || rawStr === "—" || rawStr === "-") return "";

  const compact = rawStr.replace(/\s+/g, "").toUpperCase();
  const alnum = compact.replace(/[.\-:]/g, "");
  const digitsMatch = alnum.match(/^(?:[VE])?(\d{6,9})$/);

  if (digitsMatch) {
    const numOnly = digitsMatch[1]!.replace(/^0+(?=\d{6,})/, "") || digitsMatch[1]!;
    return numOnly.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  // Fallback para IDs alfanuméricos (ej. APE200412F o códigos federados con letras)
  return compact
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9.]/g, "")
    .slice(0, 14);
}

/**
 * Estandariza todos los datos de identidad de un atleta del roster según el formato
 * HY-TEK Team Manager 8.0:
 * - Si viene "Apellido, Nombre I" en un campo, separa apellido, nombre e inicial.
 * - Si `first_name` termina en inicial suelta ("Eduardo A") y no hay `middle_initial`, extrae "A".
 * - Title Case en `first_name` / `last_name` (máx. 20 chars), preservando acentos latinos (`Cabré`).
 * - Cédula punteada sin prefijo `V-` (`33.440.206`).
 */
export function normalizeRosterPersonData(input: RosterNormalizationInput): NormalizedRosterPerson {
  let rawFirst = String(input.first_name ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  let rawLast = String(input.last_name ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  let rawMiddle = String(input.middle_initial ?? "")
    .replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, "")
    .toUpperCase()
    .slice(0, 1);

  if (rawLast.includes(",") && (!rawFirst || rawLast.toLowerCase().includes(rawFirst.toLowerCase()))) {
    const parts = rawLast.split(",");
    rawLast = (parts[0] ?? "").trim();
    const rest = parts.slice(1).join(" ").trim();
    if (!rawFirst && rest) rawFirst = rest;
  } else if (rawFirst.includes(",") && !rawLast) {
    const parts = rawFirst.split(",");
    rawLast = (parts[0] ?? "").trim();
    rawFirst = parts.slice(1).join(" ").trim();
  }

  rawLast = rawLast.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  rawFirst = rawFirst.replace(/,/g, " ").replace(/\s+/g, " ").trim();

  // Extraer inicial del segundo nombre si viene al final de `first_name` (ej. "Eduardo A" o "Eduardo A.")
  const trailingInitMatch = rawFirst.match(/^(.+?)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ])\.?$/);
  if (trailingInitMatch && trailingInitMatch[1]!.trim().length >= 2) {
    rawFirst = trailingInitMatch[1]!.trim();
    if (!rawMiddle) {
      rawMiddle = trailingInitMatch[2]!
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .slice(0, 1);
    }
  }

  const first_name = formatRosterTitleCase(rawFirst, 20);
  const last_name = formatRosterTitleCase(rawLast, 20);
  const middle_initial = rawMiddle ? rawMiddle : null;
  const preferredRaw = String(input.preferred_name ?? "").replace(/,/g, " ").trim();
  const preferred_name = preferredRaw ? formatRosterTitleCase(preferredRaw, 40) : null;
  const formattedCedula = formatRosterCedula(input.federation_id);
  const federation_id = formattedCedula ? formattedCedula : null;
  const gRaw = String(input.gender ?? "").trim().toUpperCase();
  const gender: "M" | "F" | null = gRaw === "M" ? "M" : gRaw === "F" ? "F" : null;

  return {
    first_name,
    last_name,
    middle_initial,
    preferred_name,
    federation_id,
    gender,
    displayName: `${first_name} ${last_name}`.trim(),
    rosterName: last_name && first_name ? `${last_name}, ${first_name}` : last_name || first_name,
  };
}

export interface RosterNormalizationDiff<T extends RosterNormalizationInput = RosterNormalizationInput> {
  athlete: T;
  id: string;
  patch: {
    first_name: string;
    last_name: string;
    middle_initial: string | null;
    federation_id?: string | null;
  };
  changedFields: Array<"first_name" | "last_name" | "middle_initial" | "federation_id">;
}

/**
 * Detecta atletas ya inscritos en el roster cuyos nombres o cédulas no cumplen
 * todavía con el formato estándar de HY-TEK Team Manager 8.0.
 */
export function findAthletesNeedingRosterNormalization<T extends RosterNormalizationInput & { id: string }>(
  athletes: readonly T[]
): RosterNormalizationDiff<T>[] {
  const diffs: RosterNormalizationDiff<T>[] = [];
  for (const ath of athletes) {
    const norm = normalizeRosterPersonData(ath);
    const changedFields: RosterNormalizationDiff<T>["changedFields"] = [];

    if ((ath.first_name ?? "") !== norm.first_name && norm.first_name) {
      changedFields.push("first_name");
    }
    if ((ath.last_name ?? "") !== norm.last_name && norm.last_name) {
      changedFields.push("last_name");
    }
    const prevMid = (ath.middle_initial ?? null) || null;
    if (prevMid !== norm.middle_initial && (norm.middle_initial !== null || prevMid !== null)) {
      changedFields.push("middle_initial");
    }
    const prevFed = (ath.federation_id ?? null) || null;
    if (norm.federation_id && prevFed !== norm.federation_id) {
      changedFields.push("federation_id");
    }

    if (changedFields.length > 0) {
      const patch: RosterNormalizationDiff<T>["patch"] = {
        first_name: norm.first_name || ath.first_name || "",
        last_name: norm.last_name || ath.last_name || "",
        middle_initial: norm.middle_initial,
      };
      if (changedFields.includes("federation_id")) {
        patch.federation_id = norm.federation_id;
      }
      diffs.push({ athlete: ath, id: ath.id, patch, changedFields });
    }
  }
  return diffs;
}

const CP1252_DEC = new TextDecoder("windows-1252");
const CP1252_MAP = (() => {
  const m = new Map<string, number>();
  for (let i = 0; i < 256; i++) {
    m.set(CP1252_DEC.decode(new Uint8Array([i])), i);
  }
  return m;
})();

/** Codifica texto en Windows-1252 conservando acentos latinos soportados (á, é, í, ó, ú, ñ) */
export function encodeWin1252Bytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of text) {
    const direct = CP1252_MAP.get(ch);
    if (direct !== undefined) {
      bytes.push(direct);
      continue;
    }
    const stripped = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const fallback = stripped ? CP1252_MAP.get(stripped[0]!) : undefined;
    bytes.push(fallback ?? 0x20);
  }
  return Uint8Array.from(bytes);
}

/** Checksum oficial Hy-Tek de 2 dígitos invertidos sobre los bytes Windows-1252 de 128 caracteres */
export function computeHy3LineChecksum(line128: string): string {
  if (line128.length !== 128) {
    throw new Error(`El registro HY3 debe medir exactamente 128 caracteres antes del checksum (recibidos ${line128.length}).`);
  }
  const bytes = encodeWin1252Bytes(line128);
  let sum = 0;
  for (let i = 0; i < 128; i++) {
    sum += bytes[i]! * (i % 2 === 0 ? 1 : 2);
  }
  const digits = String((Math.floor(sum / 21) + 205) % 100).padStart(2, "0");
  return `${digits[1]}${digits[0]}`;
}

function cleanWin1252Text(value: string | null | undefined, stripCommas = false): string {
  let s = String(value ?? "").replace(/[\r\n\t]+/g, " ");
  if (stripCommas) s = s.replace(/,/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  let out = "";
  for (const ch of s) {
    if (CP1252_MAP.has(ch)) {
      out += ch;
    } else {
      const norm = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      out += norm && CP1252_MAP.has(norm[0]!) ? norm[0]! : " ";
    }
  }
  return out;
}

function dateToMmDdYyyy(isoDate: string | null | undefined): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  return `${isoDate.slice(5, 7)}${isoDate.slice(8, 10)}${isoDate.slice(0, 4)}`;
}

function dateToMmDashDdDashYyyy(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${mm}-${dd}-${yyyy}`;
}

function localIsoDate(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

function formatDayMonthYearNoZero(date: Date): string {
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
}

export function formatBirthdateDmY(isoDate: string | null | undefined): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "—";
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  const d = Number(isoDate.slice(8, 10));
  return `${d}/${m}/${y}`;
}

function formatTimeAmPm8(date: Date): string {
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${hours}:${minutes} ${ampm}`.padStart(8, " ");
}

function computeRosterAge(birthDate: string | null | undefined, refDate: Date): number {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return 0;
  const age = ageAtDec31(birthDate, refDate.getFullYear());
  return age != null ? Math.max(0, Math.min(99, age)) : 0;
}

export function sortAthletesForRoster<T extends Pick<TeamManagerAthlete, "last_name" | "first_name">>(
  athletes: readonly T[]
): T[] {
  return [...athletes].sort((a, b) => {
    const cmpLast = (a.last_name || "").localeCompare(b.last_name || "", "es", { sensitivity: "base" });
    if (cmpLast !== 0) return cmpLast;
    return (a.first_name || "").localeCompare(b.first_name || "", "es", { sensitivity: "base" });
  });
}

function setFixedField(buf: string[], startCol1: number, width: number, raw: string, rightAlign = false) {
  const truncated = raw.slice(0, width);
  const padded = rightAlign ? truncated.padStart(width, " ") : truncated.padEnd(width, " ");
  for (let i = 0; i < width; i++) {
    buf[startCol1 - 1 + i] = padded[i] ?? " ";
  }
}

/**
 * Construye el archivo CFILE01.CL2 exacto estilo HY-TEK Team Manager 8.0
 * (160 caracteres/línea, registros A0, C1, D0+D3 pareados y Z0).
 */
export function buildTeamManager8RosterCl2(
  club: TeamManagerClubInfo,
  athletes: readonly TeamManagerAthlete[],
  options: { fileDate?: Date; year?: number } = {}
): string {
  const now = options.fileDate ?? new Date();
  const refDate = options.year ? new Date(options.year, 11, 31) : now;
  const nowIso = localIsoDate(now);
  const sorted = sortAthletesForRoster(athletes);

  const teamCode4 = cleanWin1252Text(club.code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "CLUB";
  const clubNameUpper = cleanWin1252Text(club.name, true).toUpperCase();
  const cityUpper = cleanWin1252Text(club.city || "", true).toUpperCase();
  const postal = cleanWin1252Text(club.postal_code || "3001", true).toUpperCase();
  const country = cleanWin1252Text(club.country_code || "VEN").toUpperCase().slice(0, 3) || "VEN";

  const cl2Line = (fields: [number, number, string, boolean?][]): string => {
    const buf = Array<string>(160).fill(" ");
    for (const [start, width, value, right] of fields) {
      setFixedField(buf, start, width, cleanWin1252Text(value), right);
    }
    return buf.join("");
  };

  const lines: string[] = [];

  // A0 Header (idéntico a CFILE01.CL2 de TM 8.0: file code 20 = Swimmers Only)
  lines.push(
    cl2Line([
      [1, 2, "A0"],
      [3, 1, "1"],
      [4, 8, "V3"],
      [12, 2, "20"],
      [14, 30, "Swimmers Only"],
      [44, 20, "Hy-Tek, Ltd"],
      [64, 10, "8.0D", true],
      [74, 20, "Hy-Tek, Ltd"],
      [94, 12, "252-633-5177", true],
      [106, 8, dateToMmDdYyyy(nowIso)],
      [151, 4, "TM43"],
    ])
  );

  // C1 Team
  lines.push(
    cl2Line([
      [1, 2, "C1"],
      [3, 1, "1"],
      [12, 6, teamCode4, true],
      [18, 30, clubNameUpper],
      [108, 20, cityUpper],
      [130, 10, postal],
      [140, 3, country],
      [150, 1, "M"],
    ])
  );

  // D0 + D3 pareados por atleta
  for (const ath of sorted) {
    const norm = normalizeRosterPersonData(ath);
    const last = cleanWin1252Text(norm.last_name, true);
    const first = cleanWin1252Text(norm.first_name, true);
    const init = cleanWin1252Text(norm.middle_initial).toUpperCase().slice(0, 1);
    const fullName = `${last}, ${first}${init ? ` ${init}` : ""}`;
    const fedId = cleanWin1252Text(norm.federation_id || "", true).slice(0, 16);
    const birthMdy = dateToMmDdYyyy(ath.birth_date);
    const age = computeRosterAge(ath.birth_date, refDate);
    const ageStr = age > 0 ? String(age).padStart(2, "0") : "  ";
    const gender = (norm.gender || "M") === "F" ? "F" : "M";

    lines.push(
      cl2Line([
        [1, 2, "D0"],
        [3, 1, "1"],
        [12, 28, fullName],
        [40, 16, fedId],
        [56, 8, birthMdy],
        [64, 2, ageStr, true],
        [66, 1, gender],
      ])
    );

    lines.push(
      cl2Line([
        [1, 2, "D3"],
        [3, 29, fedId],
        [32, 1, "X"],
        [34, 13, "FFFFFFFFFFFFF"],
      ])
    );
  }

  // Z0 Terminator (idéntico a CFILE01.CL2 de TM 8.0)
  const countStr = String(sorted.length).padStart(6, " ");
  lines.push(
    cl2Line([
      [1, 2, "Z0"],
      [3, 1, "1"],
      [12, 2, "02"],
      [14, 30, `Successful Build on ${dateToMmDashDdDashYyyy(now)}`],
      [44, 3, "0", true],
      [47, 3, "0", true],
      [50, 4, "1", true],
      [54, 4, "1", true],
      [58, 6, countStr, true],
      [64, 6, countStr, true],
      [70, 6, "0", true],
      [76, 6, "0", true],
      [82, 6, "0", true],
    ])
  );

  return lines.join("\r\n") + "\r\n";
}

/**
 * Construye el archivo HFILE001.HY3 exacto estilo HY-TEK Team Manager 8.0
 * (130 caracteres/línea = 128 datos + 2 de checksum, registros A1, C1, C2, C3 y D1).
 */
export function buildTeamManager8RosterHy3(
  club: TeamManagerClubInfo,
  athletes: readonly TeamManagerAthlete[],
  options: { fileDate?: Date; year?: number } = {}
): string {
  const now = options.fileDate ?? new Date();
  const refDate = options.year ? new Date(options.year, 11, 31) : now;
  const nowIso = localIsoDate(now);
  const sorted = sortAthletesForRoster(athletes);

  const teamCode5 = cleanWin1252Text(club.code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const clubNameUpper = cleanWin1252Text(club.name, true).toUpperCase();
  const licensedTo = cleanWin1252Text(club.licensed_to || club.name, true);
  const cityUpper = cleanWin1252Text(club.city || "", true).toUpperCase();
  const postal = cleanWin1252Text(club.postal_code || "3001", true).toUpperCase();
  const country = cleanWin1252Text(club.country_code || "VEN").toUpperCase().slice(0, 3) || "VEN";

  const hy3Line = (fields: [number, number, string, boolean?][]): string => {
    const buf = Array<string>(128).fill(" ");
    for (const [start, width, value, right] of fields) {
      setFixedField(buf, start, width, cleanWin1252Text(value), right);
    }
    const data128 = buf.join("");
    return data128 + computeHy3LineChecksum(data128);
  };

  const lines: string[] = [];

  // A1 File Header (03 = Rosters Only, Win-TM 8.0Dh)
  lines.push(
    hy3Line([
      [1, 2, "A1"],
      [3, 2, "03"],
      [5, 25, "Rosters Only"],
      [30, 15, "Hy-Tek, Ltd"],
      [45, 14, "Win-TM 8.0Dh"],
      [59, 8, dateToMmDdYyyy(nowIso)],
      [67, 8, formatTimeAmPm8(now), true],
      [75, 54, licensedTo],
    ])
  );

  // C1 Team
  lines.push(
    hy3Line([
      [1, 2, "C1"],
      [3, 5, teamCode5],
      [8, 30, clubNameUpper],
      [120, 3, "AGE"],
    ])
  );

  // C2 Team City / Country
  lines.push(
    hy3Line([
      [1, 2, "C2"],
      [63, 30, cityUpper],
      [93, 10, postal],
      [105, 3, country],
      [109, 3, "OTH"],
    ])
  );

  // C3
  lines.push(hy3Line([[1, 2, "C3"]]));

  // D1 Swimmers
  sorted.forEach((ath, idx) => {
    const norm = normalizeRosterPersonData(ath);
    const gender = (norm.gender || "M") === "F" ? "F" : "M";
    const seq = String(idx + 1).padStart(5, " ");
    const last = cleanWin1252Text(norm.last_name, true);
    const first = cleanWin1252Text(norm.first_name, true);
    const init = cleanWin1252Text(norm.middle_initial).toUpperCase().slice(0, 1);
    const fedId = cleanWin1252Text(norm.federation_id || "", true).slice(0, 14);
    const birthMdy = dateToMmDdYyyy(ath.birth_date);
    const age = computeRosterAge(ath.birth_date, refDate);
    const ageStr = age > 0 ? String(age).padStart(3, " ") : "   ";
    const grp = cleanWin1252Text(ath.group || "DA").replace(/^\//, "").toUpperCase().slice(0, 2) || "DA";

    lines.push(
      hy3Line([
        [1, 2, "D1"],
        [3, 1, gender],
        [4, 5, seq, true],
        [9, 20, last],
        [29, 20, first],
        [69, 1, init],
        [70, 14, fedId],
        [89, 8, birthMdy],
        [97, 3, ageStr, true],
        [109, 2, grp],
      ])
    );
  });

  return lines.join("\r\n") + "\r\n";
}

/**
 * Construye los datos estructurados del PDF "Athlete Roster" estilo HY-TEK TEAM MANAGER 8.0
 * (ordena por Apellido y formatea Birthdate D/M/YYYY, Group /DA, Team 1..3 y conteo final).
 */
export function buildTeamManagerRosterPdfData(
  club: TeamManagerClubInfo,
  athletes: readonly TeamManagerAthlete[],
  options: { fileDate?: Date; year?: number } = {}
): TeamManagerRosterPdfData {
  const now = options.fileDate ?? new Date();
  const refDate = options.year ? new Date(options.year, 11, 31) : now;
  const sorted = sortAthletesForRoster(athletes);
  const teamCode = (club.code || "CLUB").trim().toUpperCase().slice(0, 5) || "CLUB";
  const clubUpper = (club.name || teamCode).trim().toUpperCase();

  return {
    licensedTo: (club.licensed_to || club.name || teamCode).trim(),
    softwareLabel: "HY-TEK's TEAM MANAGER 8.0",
    dateLabel: formatDayMonthYearNoZero(now),
    title: "Athlete Roster",
    clubHeader: `${clubUpper} [${teamCode}]`,
    teamCode,
    rows: sorted.map((ath) => {
      const norm = normalizeRosterPersonData(ath);
      const age = computeRosterAge(ath.birth_date, refDate);
      const rawGroup = (ath.group || "DA").trim().replace(/^\/+/, "").toUpperCase();
      return {
        name: norm.displayName,
        gender: (norm.gender || "M") === "F" ? "F" : "M",
        age: age > 0 ? String(age) : "—",
        birthdate: formatBirthdateDmY(ath.birth_date),
        idNumber: norm.federation_id || "",
        group: rawGroup ? `/${rawGroup}` : "/DA",
        schoolYr: (ath.school_year || "").trim(),
        team1: (ath.team_code || teamCode).trim().toUpperCase().slice(0, 5),
        team2: (ath.team2_code || "").trim().toUpperCase().slice(0, 5),
        team3: (ath.team3_code || "").trim().toUpperCase().slice(0, 5),
      };
    }),
    totalAthletes: sorted.length,
  };
}

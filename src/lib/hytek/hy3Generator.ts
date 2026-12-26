// src/lib/hytek/hy3Generator.ts
import { buildHy3Line, sanitizeHyTekText } from './export-preflight.ts';

export interface Athlete {
  id: string;
  firstName: string;
  lastName: string;
  gender: 'M' | 'F';
  birthDate: string; // YYYY-MM-DD
  federationId?: string; // Código FEVEDA / USA Swimming
}

export interface MeetConfig {
  name: string;
  location: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  ageUpDate: string;
  course: 'L' | 'S' | 'Y';
  teamCode: string; // Máx 5 chars (ej. "JSWIM")
  teamName: string;
  teamShortName?: string; // Máx 16 chars
}

export interface Hy3PreExportIssue {
  athleteId?: string;
  athleteName: string;
  missingFields: string[];
  profilePath: string;
}

export interface Hy3PreExportValidation {
  valid: boolean;
  blockingIssues: Hy3PreExportIssue[];
  summaryMessage: string;
}

export interface EntryRecord {
  eventNumber: number;
  distance: number;
  stroke: 'A' | 'B' | 'C' | 'D' | 'E'; // A=Free, B=Back, C=Breast, D=Fly, E=IM
  gender: 'M' | 'F' | 'X';
  minAge: number;
  maxAge: number;
  seedTimeMs: number | null; // null = NT
  seedCourse: 'L' | 'S' | 'Y';
  athlete: Athlete;
}

/** Tipos compatibles con la migración 0050 (esquema `hytek.*`) */
export interface Hytek0050MeetRow {
  id: string;
  club_id: string;
  name: string;
  location: string | null;
  start_date: string;
  end_date: string;
  age_up_date: string;
  course: 'L' | 'S' | 'Y';
  max_ind_entries?: number | null;
  max_relay_entries?: number | null;
  max_entries_per_session?: number | null;
}

export interface Hytek0050EventRow {
  id: string;
  meet_id: string;
  event_number: number;
  session_number?: number | null;
  gender: 'M' | 'F' | 'X';
  min_age: number | null;
  max_age: number | null;
  distance: number;
  stroke: 'A' | 'B' | 'C' | 'D' | 'E';
  is_relay?: boolean | null;
  qualifying_time_ms?: number | null;
}

export interface Hytek0050EntryRow {
  id?: string;
  meet_id: string;
  event_id: string;
  athlete_id: string;
  seed_time_ms: number | null;
  seed_course?: 'L' | 'S' | 'Y' | null;
  is_exhibition?: boolean | null;
  is_bonus?: boolean | null;
}

export interface Hytek0050RelayRow {
  id: string;
  meet_id: string;
  event_id: string;
  team_letter: string;
  seed_time_ms: number | null;
  seed_course?: 'L' | 'S' | 'Y' | null;
}

export interface Hytek0050RelaySwimmerRow {
  id?: string;
  relay_entry_id: string;
  athlete_id: string;
  leg_order: number; // 1-4 titulares, 5-8 suplentes
}

function hy3Ascii(raw: string | null | undefined, stripCommas = false): string {
  return sanitizeHyTekText(raw, { stripCommas });
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Entero dentro de rango o el valor por defecto: nunca "undefined" ni "NaN" en el archivo. */
function hy3Int(value: unknown, fallback: number, max: number): number {
  const n = typeof value === 'number' ? Math.trunc(value) : Number.NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
}

function hy3TeamCode(raw: string | null | undefined): string {
  const code = hy3Ascii(raw).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (!code) throw new Error('El club necesita un código de hasta cinco letras o números para exportar a Hy-Tek.');
  return code;
}

/**
 * Validador Pre-Exportación Hy-Tek (.HY3 en .ZIP):
 * Audita código de club (<=5 chars), torneo y todos los atletas seleccionados antes
 * de generar el archivo para devolver una lista accionable si falta algún campo obligatorio.
 */
export function validateHy3ExportInput(
  meet: Partial<MeetConfig>,
  entries: readonly EntryRecord[]
): Hy3PreExportValidation {
  const blockingIssues: Hy3PreExportIssue[] = [];

  const rawCode = hy3Ascii(meet.teamCode).toUpperCase().replace(/\s+/g, '');
  if (!rawCode || !/^[A-Z0-9]{1,5}$/.test(rawCode)) {
    blockingIssues.push({
      athleteName: `Club (${hy3Ascii(meet.teamName) || 'Sin nombre'})`,
      missingFields: ['Código de club válido (1 a 5 caracteres alfanuméricos sin espacios)'],
      profilePath: '/brand',
    });
  }

  const rawTeamName = hy3Ascii(meet.teamName, true);
  if (!rawTeamName || rawTeamName.length > 30) {
    blockingIssues.push({
      athleteName: `Club (${rawCode || 'Sin código'})`,
      missingFields: [
        !rawTeamName
          ? 'Nombre oficial del equipo'
          : `Nombre del equipo excede 30 caracteres (${rawTeamName.length}/30)`,
      ],
      profilePath: '/clubs',
    });
  }

  if (!hy3Ascii(meet.name)) {
    blockingIssues.push({
      athleteName: 'Configuración de competencia',
      missingFields: ['Nombre de la competencia'],
      profilePath: '/meets',
    });
  }
  if (!isIsoDate(meet.startDate)) {
    blockingIssues.push({
      athleteName: 'Configuración de competencia',
      missingFields: ['Fecha de inicio válida (AAAA-MM-DD)'],
      profilePath: '/meets',
    });
  }
  if (!meet.course || !['L', 'S', 'Y'].includes(meet.course)) {
    blockingIssues.push({
      athleteName: 'Configuración de competencia',
      missingFields: ['Tipo de piscina (L=50m, S=25m, Y=25y)'],
      profilePath: '/meets',
    });
  }

  if (!entries.length) {
    blockingIssues.push({
      athleteName: 'Inscripciones',
      missingFields: ['Selecciona al menos una inscripción para exportar'],
      profilePath: '/entries',
    });
  }

  const checkedAthletes = new Set<string>();
  for (const ev of entries) {
    const ath = ev.athlete;
    if (!ath || checkedAthletes.has(ath.id)) continue;
    checkedAthletes.add(ath.id);

    const missingFields: string[] = [];
    const cleanFirst = hy3Ascii(ath.firstName, true);
    const cleanLast = hy3Ascii(ath.lastName, true);
    if (!cleanFirst) missingFields.push('Nombre');
    if (!cleanLast) missingFields.push('Apellido');
    if (cleanFirst.length > 20) missingFields.push('Nombre mayor a 20 caracteres');
    if (cleanLast.length > 20) missingFields.push('Apellido mayor a 20 caracteres');
    if (ath.gender !== 'M' && ath.gender !== 'F') missingFields.push('Sexo (M/F)');
    if (!isIsoDate(ath.birthDate)) missingFields.push('Fecha de nacimiento (AAAA-MM-DD)');

    if (missingFields.length > 0) {
      blockingIssues.push({
        athleteId: ath.id,
        athleteName:
          `${cleanLast || 'Sin apellido'}, ${cleanFirst || 'Sin nombre'}`,
        missingFields,
        profilePath: ath.id ? `/athletes/${ath.id}` : '/athletes',
      });
    }
  }

  return {
    valid: blockingIssues.length === 0,
    blockingIssues,
    summaryMessage:
      blockingIssues.length === 0
        ? `Validación Pre-Exportación OK: ${entries.length} inscripciones listas para Meet Manager.`
        : `Exportación bloqueada: corrige ${blockingIssues.length} elemento(s) obligatorio(s) antes de generar el .ZIP.`,
  };
}

/**
 * Validador estructural del archivo .HY3 generado antes de empaquetarlo en .ZIP:
 * verifica saltos CRLF, longitud exacta de 130 chars, checksum válido de 2 dígitos y
 * registros E1 con tiempo en segundos totales (usando 0.00 en lugar de NT).
 */
export function validateHy3GeneratedOutput(hy3Content: string): {
  valid: boolean;
  errors: string[];
  lineCount: number;
} {
  const errors: string[] = [];
  if (!hy3Content || !hy3Content.endsWith('\r\n')) {
    errors.push('El archivo .HY3 debe usar saltos de línea Windows CRLF (\\r\\n).');
  }
  const rawLines = hy3Content.split('\r\n');
  const lines = rawLines[rawLines.length - 1] === '' ? rawLines.slice(0, -1) : rawLines;
  if (lines.length === 0) {
    errors.push('El archivo .HY3 generado está vacío.');
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.includes('\n') || line.includes('\r')) {
      errors.push(`Línea ${i + 1}: salto de línea inconsistente.`);
      continue;
    }
    if (line.length !== 130) {
      errors.push(`Línea ${i + 1} (${line.slice(0, 2)}): mide ${line.length} caracteres y debe medir exactamente 130.`);
      continue;
    }
    const expected = appendHy3Checksum(line.slice(0, 128));
    if (line !== expected) {
      errors.push(`Línea ${i + 1} (${line.slice(0, 2)}): checksum inválido (${line.slice(128)} vs ${expected.slice(128)}).`);
    }
    if (line.startsWith('E1')) {
      const seedField = line.slice(42, 50).trim();
      if (/NT/i.test(seedField) || !/^\d+\.\d{2}$/.test(seedField)) {
        errors.push(`Línea ${i + 1} (E1): el tiempo de inscripción ("${seedField}") debe venir en segundos totales con 0.00 para NT.`);
      }
    }
  }

  return { valid: errors.length === 0, errors, lineCount: lines.length };
}

/**
 * Calcula la edad exacta del atleta a la fecha de corte (Age-Up Date) sin desfase horario.
 */
export function calculateAgeUp(birthDate: string, ageUpDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ay, am, ad] = ageUpDate.split('-').map(Number);
  if (!by || !bm || !bd || !ay || !am || !ad) return 0;
  let age = ay - by;
  if (am < bm || (am === bm && ad < bd)) {
    age--;
  }
  return age;
}

/**
 * Formatea fecha YYYY-MM-DD a MMDDYYYY (estándar Hy-Tek)
 */
function formatHy3Date(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${m}${d}${y}`;
}

/**
 * Formatea milisegundos a segundos con 2 decimales en 8 caracteres (ej. 62450 -> "   62.45")
 * Hy-Tek usa el campo E1 cols 43..50 (ancho 8) seguido del curso en col 51.
 */
function formatHy3Time(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '    0.00';
  const seconds = (ms / 1000).toFixed(2);
  return seconds.padStart(8, ' ');
}

/**
 * Algoritmo oficial de Checksum HY3 (2 dígitos invertidos al final de 128 chars)
 */
export function appendHy3Checksum(line128: string): string {
  return buildHy3Line(line128);
}

/**
 * Genera el contenido completo del archivo .HY3 listo para Meet Manager
 */
export function generateHy3File(meet: MeetConfig, entries: EntryRecord[]): string {
  const lines: string[] = [];
  const today = new Date().toISOString().slice(0, 10);

  // Datos obligatorios: se detiene aquí con un mensaje claro en vez de escribir "undefined" en el archivo.
  if (!hy3Ascii(meet.name)) throw new Error('La competencia necesita un nombre para exportar a Hy-Tek.');
  if (!isIsoDate(meet.startDate)) throw new Error('La competencia necesita una fecha de inicio válida para exportar a Hy-Tek.');
  if (!['L', 'S', 'Y'].includes(meet.course)) throw new Error('La competencia necesita una piscina válida (L, S o Y) para exportar a Hy-Tek.');
  const endDate = isIsoDate(meet.endDate) ? meet.endDate : meet.startDate;
  const ageUpDate = isIsoDate(meet.ageUpDate) ? meet.ageUpDate : `${meet.startDate.slice(0, 4)}-12-31`;
  const teamCode = hy3TeamCode(meet.teamCode);
  const teamName = hy3Ascii(meet.teamName, true).slice(0, 30) || teamCode;
  const teamShort = hy3Ascii(meet.teamShortName || meet.teamName, true).slice(0, 16) || teamCode;

  // A1: Cabecera de archivo (02 = Meet Entries)
  const a1 =
    'A1' +
    '02' +
    'Meet Entries'.padEnd(25, ' ') +
    'SwimLaneCoach'.padEnd(15, ' ') +
    '1.0'.padEnd(10, ' ') +
    formatHy3Date(today) +
    '1200 PM' +
    ' '.repeat(57);
  lines.push(appendHy3Checksum(a1));

  // B1: Datos del Torneo
  const b1 =
    'B1' +
    hy3Ascii(meet.name).slice(0, 45).padEnd(45, ' ') +
    hy3Ascii(meet.location).slice(0, 45).padEnd(45, ' ') +
    formatHy3Date(meet.startDate) +
    formatHy3Date(endDate) +
    formatHy3Date(ageUpDate);
  lines.push(appendHy3Checksum(b1));

  // B2: Configuración de Piscina
  const b2 = 'B2' + ' '.repeat(96) + meet.course;
  lines.push(appendHy3Checksum(b2));

  // C1: Datos del Club (código máx 5, nombre máx 30, nombre corto máx 16)
  const c1 =
    'C1' +
    teamCode.padEnd(5, ' ') +
    teamName.padEnd(30, ' ') +
    teamShort.padEnd(16, ' ');
  lines.push(appendHy3Checksum(c1));

  // Agrupar inscripciones por atleta
  const byAthlete = new Map<string, EntryRecord[]>();
  for (const entry of entries) {
    const list = byAthlete.get(entry.athlete.id) || [];
    list.push(entry);
    byAthlete.set(entry.athlete.id, list);
  }

  let athleteCounter = 1;
  for (const [, athleteEntries] of byAthlete) {
    const ath = athleteEntries[0]?.athlete;
    if (!ath) continue;
    const label = `${hy3Ascii(ath.lastName)}, ${hy3Ascii(ath.firstName)}`;
    if (!hy3Ascii(ath.lastName) || !hy3Ascii(ath.firstName)) throw new Error('Hay un atleta sin nombre o apellido; complétalo antes de exportar a Hy-Tek.');
    if (ath.gender !== 'M' && ath.gender !== 'F') throw new Error(`${label}: completa el sexo antes de exportar a Hy-Tek.`);
    if (!isIsoDate(ath.birthDate)) throw new Error(`${label}: completa la fecha de nacimiento antes de exportar a Hy-Tek.`);
    const age = hy3Int(calculateAgeUp(ath.birthDate, ageUpDate), 0, 99);
    const athNum = String(athleteCounter++).padStart(5, ' ');
    const cleanLast = hy3Ascii(ath.lastName, true).slice(0, 20);
    const cleanFirst = hy3Ascii(ath.firstName, true).slice(0, 20);
    const cleanFed = hy3Ascii(ath.federationId).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14);

    // D1: Registro del Atleta
    const d1 =
      'D1' +
      ath.gender +
      athNum +
      cleanLast.padEnd(20, ' ') +
      cleanFirst.padEnd(20, ' ') +
      ' '.repeat(21) + // Nickname / Middle initial
      cleanFed.padEnd(14, ' ') +
      ' '.repeat(5) +
      formatHy3Date(ath.birthDate) +
      String(age).padStart(3, ' ');
    lines.push(appendHy3Checksum(d1));

    // E1: Inscripciones individuales del atleta (cols estándar: distance 16..21, stroke 22, ages 23..28, ev 39..42, time 43..50, course 51)
    for (const ev of athleteEntries) {
      if (!Number.isInteger(ev.distance) || ev.distance <= 0 || ev.distance > 99999) throw new Error(`${label}: una prueba no tiene distancia válida.`);
      if (!['A', 'B', 'C', 'D', 'E'].includes(ev.stroke)) throw new Error(`${label}: una prueba no tiene estilo válido.`);
      if (!Number.isInteger(ev.eventNumber) || ev.eventNumber <= 0 || ev.eventNumber > 9999) throw new Error(`${label}: una prueba no tiene número de evento de Meet Manager.`);
      const evGender = ['M', 'F', 'X'].includes(ev.gender) ? ev.gender : ath.gender;
      const seedCourse = ['L', 'S', 'Y'].includes(ev.seedCourse) ? ev.seedCourse : meet.course;
      const e1 =
        'E1' +
        ath.gender +
        athNum +
        cleanLast.slice(0, 5).padEnd(5, ' ') +
        evGender +
        evGender +
        String(ev.distance).padStart(6, ' ') +
        ev.stroke +
        String(hy3Int(ev.minAge, 0, 109)).padStart(3, ' ') +
        String(hy3Int(ev.maxAge, 109, 109)).padStart(3, ' ') +
        ' '.repeat(10) +
        String(ev.eventNumber).padStart(4, ' ') +
        formatHy3Time(ev.seedTimeMs) +
        seedCourse;
      lines.push(appendHy3Checksum(e1));
    }
  }

  return lines.join('\r\n') + '\r\n';
}

/**
 * Adaptador directo desde las 5 tablas de la migración 0050 (`hytek.*`):
 * `hytek.meets`, `hytek.meet_events`, `hytek.meet_entries`, `hytek.relay_entries`, `hytek.relay_swimmers`.
 * Convierte inscripciones individuales (y opcionalmente anexa registros F1/F3 para relevos).
 */
export function generateHy3FromSchema0050(params: {
  meet: Hytek0050MeetRow;
  teamCode: string;
  teamName: string;
  events: Hytek0050EventRow[];
  entries: Hytek0050EntryRow[];
  athletesById: Map<string, Athlete> | Record<string, Athlete>;
  relays?: Hytek0050RelayRow[];
  relaySwimmers?: Hytek0050RelaySwimmerRow[];
}): string {
  const { meet, teamCode, teamName, events, entries, athletesById, relays = [], relaySwimmers = [] } = params;
  const getAthlete = (id: string): Athlete | undefined =>
    athletesById instanceof Map ? athletesById.get(id) : athletesById[id];
  const eventMap = new Map(events.map((e) => [e.id, e]));

  const meetConfig: MeetConfig = {
    name: meet.name,
    location: meet.location ?? '',
    startDate: meet.start_date,
    endDate: meet.end_date,
    ageUpDate: meet.age_up_date,
    course: meet.course,
    teamCode: hy3TeamCode(teamCode),
    teamName,
  };

  const mappedEntries: EntryRecord[] = [];
  for (const row of entries) {
    const ev = eventMap.get(row.event_id);
    const ath = getAthlete(row.athlete_id);
    if (!ev || !ath || ev.is_relay) continue;
    mappedEntries.push({
      eventNumber: ev.event_number,
      distance: ev.distance,
      stroke: ev.stroke,
      gender: ev.gender,
      minAge: ev.min_age ?? 0,
      maxAge: ev.max_age ?? 99,
      seedTimeMs: row.seed_time_ms ?? null,
      seedCourse: row.seed_course ?? meet.course,
      athlete: ath,
    });
  }

  const baseText = generateHy3File(meetConfig, mappedEntries);
  if (!relays.length) return baseText;

  // Anexar registros F1/F3 para los relevos declarados en hytek.relay_entries + hytek.relay_swimmers
  const extraLines: string[] = [];
  const club5 = meetConfig.teamCode.padEnd(5, ' ');
  for (const rel of relays) {
    const ev = eventMap.get(rel.event_id);
    if (!ev) continue;
    const seedCourse = rel.seed_course ?? meet.course;
    if (!Number.isInteger(ev.distance) || ev.distance <= 0) throw new Error('Un relevo no tiene distancia válida.');
    if (!Number.isInteger(ev.event_number) || ev.event_number <= 0) throw new Error('Un relevo no tiene número de evento de Meet Manager.');
    const relGender = ['M', 'F', 'X'].includes(ev.gender) ? ev.gender : 'X';
    const f1 =
      'F1' +
      club5 +
      (hy3Ascii(rel.team_letter).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1) || 'A') +
      ' '.repeat(4) +
      relGender +
      relGender +
      String(ev.distance).padStart(6, ' ') +
      (ev.stroke === 'E' ? 'E' : 'A') +
      String(hy3Int(ev.min_age, 0, 109)).padStart(3, ' ') +
      String(hy3Int(ev.max_age, 109, 109)).padStart(3, ' ') +
      ' '.repeat(10) +
      String(ev.event_number).padStart(4, ' ') +
      formatHy3Time(rel.seed_time_ms ?? null) +
      seedCourse;
    extraLines.push(appendHy3Checksum(f1));

    const legs = relaySwimmers
      .filter((s) => s.relay_entry_id === rel.id && s.leg_order >= 1 && s.leg_order <= 8)
      .sort((a, b) => a.leg_order - b.leg_order);

    for (let offset = 0; offset < legs.length; offset += 4) {
      const batch = legs.slice(offset, offset + 4);
      let f3 = 'F3';
      for (const leg of batch) {
        const sw = getAthlete(leg.athlete_id);
        if (!sw) throw new Error('Un relevo incluye un nadador que ya no está en la plantilla; revísalo antes de exportar.');
        const g = sw.gender === 'F' ? 'F' : 'M';
        const code = String(leg.leg_order).padStart(5, ' ');
        const nm = `${hy3Ascii(sw.lastName, true)},${hy3Ascii(sw.firstName, true)}`.slice(0, 20).padEnd(20, ' ');
        f3 += `${g}${code}${nm}`;
      }
      extraLines.push(appendHy3Checksum(f3));
    }
  }

  return extraLines.length ? `${baseText}${extraLines.join('\r\n')}\r\n` : baseText;
}

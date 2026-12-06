// src/lib/hytek/hy3Generator.ts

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
  if (!raw) return '';
  let s = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '');
  if (stripCommas) s = s.replace(/,/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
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
function formatHy3Time(ms: number | null): string {
  if (ms === null || ms <= 0) return '    0.00';
  const seconds = (ms / 1000).toFixed(2);
  return seconds.padStart(8, ' ');
}

/**
 * Algoritmo oficial de Checksum HY3 (2 dígitos invertidos al final de 128 chars)
 */
export function appendHy3Checksum(line128: string): string {
  const padded = line128.padEnd(128, ' ').slice(0, 128);
  let sumEven = 0;
  let sumOdd = 0;

  for (let i = 0; i < 128; i++) {
    const code = padded.charCodeAt(i);
    if (i % 2 === 0) {
      sumEven += code;
    } else {
      sumOdd += code;
    }
  }

  const total = Math.floor((sumEven + 2 * sumOdd) / 21) + 205;
  const lastTwo = String(total).slice(-2).padStart(2, '0');
  const reversedChecksum = lastTwo[1] + lastTwo[0];

  return padded + reversedChecksum;
}

/**
 * Genera el contenido completo del archivo .HY3 listo para Meet Manager
 */
export function generateHy3File(meet: MeetConfig, entries: EntryRecord[]): string {
  const lines: string[] = [];
  const today = new Date().toISOString().split('T')[0];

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
    formatHy3Date(meet.endDate) +
    formatHy3Date(meet.ageUpDate);
  lines.push(appendHy3Checksum(b1));

  // B2: Configuración de Piscina
  const b2 = 'B2' + ' '.repeat(96) + meet.course;
  lines.push(appendHy3Checksum(b2));

  // C1: Datos del Club
  const c1 =
    'C1' +
    hy3Ascii(meet.teamCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5).padEnd(5, ' ') +
    hy3Ascii(meet.teamName).slice(0, 30).padEnd(30, ' ');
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
    const ath = athleteEntries[0].athlete;
    const age = calculateAgeUp(ath.birthDate, meet.ageUpDate);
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
      const e1 =
        'E1' +
        ath.gender +
        athNum +
        cleanLast.slice(0, 5).padEnd(5, ' ') +
        ev.gender +
        ev.gender +
        String(ev.distance).padStart(6, ' ') +
        ev.stroke +
        String(ev.minAge).padStart(3, ' ') +
        String(ev.maxAge).padStart(3, ' ') +
        ' '.repeat(10) +
        String(ev.eventNumber).padStart(4, ' ') +
        formatHy3Time(ev.seedTimeMs) +
        ev.seedCourse;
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
    teamCode: teamCode.toUpperCase().slice(0, 5),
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
    const f1 =
      'F1' +
      club5 +
      (rel.team_letter || 'A').slice(0, 1).toUpperCase() +
      ' '.repeat(4) +
      ev.gender +
      ev.gender +
      String(ev.distance).padStart(6, ' ') +
      (ev.stroke === 'E' ? 'E' : 'A') +
      String(ev.min_age ?? 0).padStart(3, ' ') +
      String(ev.max_age ?? 99).padStart(3, ' ') +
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
        const g = sw?.gender ?? 'M';
        const code = String(leg.leg_order).padStart(5, ' ');
        const nm = sw ? `${sw.lastName},${sw.firstName}`.slice(0, 20).padEnd(20, ' ') : ''.padEnd(20, ' ');
        f3 += `${g}${code}${nm}`;
      }
      extraLines.push(appendHy3Checksum(f3));
    }
  }

  return extraLines.length ? `${baseText}${extraLines.join('\r\n')}\r\n` : baseText;
}

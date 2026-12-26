import assert from "node:assert/strict";
import {
  analyzeParsedHytekForPreflight,
  decodeWin1252StripBom,
  matchAthletePriorityHierarchy,
  normalizeCedulaKey,
  normalizePersonTokens,
  resolveAthleteLinksMap,
  validateHytekStructureText,
  type ClubRosterAthleteRecord,
  type ExistingMeetResultRecord,
} from "../lib/hytek/hytekImportShield.ts";
import {
  generateHy3File,
  validateHy3ExportInput,
  validateHy3GeneratedOutput,
  type MeetConfig,
} from "../lib/hytek/hy3Generator.ts";
import type { ParsedFile } from "../lib/hytek/types.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("decodeWin1252StripBom strips UTF-8 BOM and preserves Spanish accents without shifting columns", () => {
  // UTF-8 BOM + "A1Cabré Peña" encoded in Windows-1252 (0xE9 = é, 0xF1 = ñ)
  const rawBytes = Uint8Array.from([
    0xef, 0xbb, 0xbf,
    0x41, 0x31, 0x43, 0x61, 0x62, 0x72, 0xe9, 0x20, 0x50, 0x65, 0xf1, 0x61,
  ]);
  const decoded = decodeWin1252StripBom(rawBytes);
  assert.equal(decoded, "A1Cabré Peña");
  assert.equal(decoded.slice(0, 2), "A1");
});

test("validateHytekStructureText blocks empty, corrupt or athlete-less files in Spanish", () => {
  const emptyCheck = validateHytekStructureText("vacio.hy3", "   \r\n  ");
  assert.equal(emptyCheck.valid, false);
  assert.match(emptyCheck.error ?? "", /vacío/i);

  const garbageCheck = validateHytekStructureText("corrupto.hy3", "<html>Not HyTek</html>");
  assert.equal(garbageCheck.valid, false);
  assert.match(garbageCheck.error ?? "", /corrupto|registros válidos/i);

  const badExtCheck = validateHytekStructureText("desconocido.txt", "<html>Not HyTek</html>");
  assert.equal(badExtCheck.valid, false);
  assert.match(badExtCheck.error ?? "", /encabezado/i);

  const noAthletes = validateHytekStructureText("sin_d1.hy3", "A102Meet Entries\r\nB1Torneo Demo\r\n");
  assert.equal(noAthletes.valid, false);
  assert.match(noAthletes.error ?? "", /atletas \(D1\)/i);

  const validHy3 = validateHytekStructureText(
    "ok.hy3",
    "A102Meet\r\nB1Estadal\r\nC1JSWIM\r\nD1M    1Perez               Juan\r\nE1M    1Perez\r\n"
  );
  assert.equal(validHy3.valid, true);
  assert.equal(validHy3.format, "HY3");
});

test("Priority 1 -> 2 -> 3 athlete matching detects ID, normalized name+DOB, and similarity duplicates", () => {
  const clubAthletes: ClubRosterAthleteRecord[] = [
    {
      id: "ath-1",
      club_id: "club-A",
      first_name: "Eduardo",
      last_name: "Alvizu",
      birth_date: "2010-02-27",
      gender: "M",
      federation_id: "33.440.206",
      team_code: "JSWIM",
    },
    {
      id: "ath-2",
      club_id: "club-A",
      first_name: "Juan Carlos",
      last_name: "Pérez",
      birth_date: "2011-05-14",
      gender: "M",
      federation_id: null,
      team_code: "JSWIM",
    },
    {
      id: "ath-other-club",
      club_id: "club-B",
      first_name: "Sofía",
      last_name: "Rojas",
      birth_date: "2012-01-10",
      gender: "F",
      federation_id: "99.111.222",
      team_code: "OTRO",
    },
  ];

  // Prioridad 1: Mismo ID (con prefijo V- y sin puntos)
  assert.equal(normalizeCedulaKey("v-33.440.206"), "33440206");
  const p1 = matchAthletePriorityHierarchy(
    {
      firstName: "EDUARDO ANTONIO",
      lastName: "ALVIZU",
      birthDate: "2010-02-27",
      federationId: "V-33440206",
      gender: "M",
      teamCode: "ADAEL",
    },
    clubAthletes
  );
  assert.equal(p1.kind, "matched_federation_id");
  assert.equal(p1.match?.id, "ath-1");

  // Prioridad 2: Nombre normalizado exacto + DOB (sin tildes, mayúsculas, espacios)
  assert.equal(normalizePersonTokens(" Juan  Carlos ", "PÉREZ"), "carlos juan perez");
  const p2 = matchAthletePriorityHierarchy(
    {
      firstName: "JUAN CARLOS",
      lastName: "PEREZ",
      birthDate: "2011-05-14",
      federationId: null,
      gender: "M",
      teamCode: "LAR",
    },
    clubAthletes
  );
  assert.equal(p2.kind, "matched_exact_name_dob");
  assert.equal(p2.match?.id, "ath-2");

  // Prioridad 2B: Misma fecha de nacimiento + similitud >= 85% (ej. 2do nombre omitido = 88%) -> Emparejamiento automático
  const p2Fuzzy85 = matchAthletePriorityHierarchy(
    {
      firstName: "Juan",
      lastName: "Perez",
      birthDate: "2011-05-14",
      federationId: null,
      gender: "M",
      teamCode: "JSWIM",
    },
    clubAthletes
  );
  assert.equal(p2Fuzzy85.kind, "matched_exact_name_dob");
  assert.equal(p2Fuzzy85.match?.id, "ath-2");
  assert.ok(p2Fuzzy85.score >= 0.85);

  // Prioridad 3: Similitud media (65%–84%) con igual DOB -> "possible_duplicate" para decisión del entrenador
  const p3 = matchAthletePriorityHierarchy(
    {
      firstName: "J. Carlos",
      lastName: "Pérez",
      birthDate: "2011-05-14",
      federationId: null,
      gender: "M",
      teamCode: "JSWIM",
    },
    clubAthletes
  );
  assert.equal(p3.kind, "possible_duplicate");
  assert.equal(p3.candidates[0]?.athlete.id, "ath-2");
});

test("Preflight analysis recognizes delegation crossovers (ADAEL/LARA) and detects re-upload duplicates", () => {
  const clubAthletes: ClubRosterAthleteRecord[] = [
    {
      id: "ath-1",
      club_id: "club-A",
      first_name: "Eduardo",
      last_name: "Alvizu",
      birth_date: "2010-02-27",
      gender: "M",
      federation_id: "33.440.206",
      team_code: "JSWIM",
    },
  ];

  const parsed: ParsedFile = {
    format: "HY3",
    meet: {
      name: "Nacional FEVEDA 2026",
      location: "Barquisimeto",
      startDate: "2026-07-10",
      endDate: "2026-07-12",
      course: "LCM",
    },
    teams: [{ code: "ADAEL", name: "Delegación Lara" }],
    athletes: [
      {
        key: "HY3:ADAEL:1",
        tmId: "HY3:ADAEL:1",
        federationId: "V33440206",
        firstName: "Eduardo",
        lastName: "Alvizu",
        birthDate: "2010-02-27",
        gender: "M",
        teamCode: "ADAEL",
      },
      {
        key: "HY3:ADAEL:2",
        tmId: "HY3:ADAEL:2",
        federationId: null,
        firstName: "Mateo",
        lastName: "Nuevo",
        birthDate: null,
        gender: "M",
        teamCode: "JSWIM",
      },
    ],
    results: [
      {
        athleteKey: "HY3:ADAEL:1",
        eventNumber: "1",
        distance: 100,
        stroke: 1,
        gender: "M",
        minAge: 15,
        maxAge: 16,
        seedMs: 58000,
        finalMs: 57200,
        course: "LCM",
        place: 1,
        isDq: false,
        status: "OK",
        round: "F",
        splits: [],
      },
      {
        athleteKey: "HY3:ADAEL:2",
        eventNumber: "3",
        distance: 50,
        stroke: 1,
        gender: "M",
        minAge: 15,
        maxAge: 16,
        seedMs: 28500,
        finalMs: null,
        course: "LCM",
        place: null,
        isDq: false,
        status: "NT",
        round: "F",
        splits: [],
      },
    ],
    warnings: [],
  };

  const existingResults: ExistingMeetResultRecord[] = [
    {
      id: "res-1",
      athlete_id: "ath-1",
      meet_id: "meet-1",
      meet_name: "Nacional FEVEDA 2026",
      meet_start_date: "2026-07-10",
      distance: 100,
      stroke: 1,
      round: "F",
      final_time_ms: 57200,
      seed_time_ms: 58000,
    },
  ];

  const preflight = analyzeParsedHytekForPreflight({
    parsed,
    clubAthletes,
    existingResults,
    activeClubCode: "JSWIM",
    activeClubId: "club-A",
  });

  assert.equal(preflight.hasCriticalErrors, false);
  assert.equal(preflight.matchedAthletesCount, 1);
  assert.equal(preflight.newAthletesCount, 1);
  assert.equal(preflight.delegationMatchesCount, 1);
  assert.equal(preflight.e2ResultsCount, 1);
  assert.equal(preflight.e1EntriesCount, 1);
  assert.equal(preflight.duplicateSwimsCount, 1);
  assert.equal(preflight.newSwimsCount, 1);
  assert.ok(preflight.warnings.some((w) => w.includes('ADAEL')));
  assert.ok(preflight.warnings.some((w) => w.includes("falta fecha de nacimiento")));

  const links = resolveAthleteLinksMap(preflight, {});
  assert.equal(links["HY3:ADAEL:1"], "ath-1");
});

test("Pre-export validator blocks incomplete data and C1/E1 HY3 export enforces 130 chars + CRLF + 0.00 NT", () => {
  const badMeet: MeetConfig = {
    name: "Estadal 2026",
    location: "Barquisimeto",
    startDate: "2026-08-10",
    endDate: "2026-08-12",
    ageUpDate: "2026-12-31",
    course: "S",
    teamCode: "TOOLONGCODE",
    teamName: "Club Prueba",
  };
  const badPre = validateHy3ExportInput(badMeet, [
    {
      eventNumber: 1,
      distance: 50,
      stroke: "A",
      gender: "M",
      minAge: 11,
      maxAge: 12,
      seedTimeMs: null,
      seedCourse: "S",
      athlete: {
        id: "ath-bad",
        firstName: "Ana",
        lastName: "Pérez",
        gender: "" as any,
        birthDate: "",
      },
    },
  ]);
  assert.equal(badPre.valid, false);
  assert.equal(badPre.blockingIssues.length, 2);

  const okMeet: MeetConfig = {
    ...badMeet,
    teamCode: "JSWIM",
    teamName: "Centro Entrenamiento JSwim Lara",
    teamShortName: "JSwim Lara",
  };
  const hy3 = generateHy3File(okMeet, [
    {
      eventNumber: 4,
      distance: 100,
      stroke: "A",
      gender: "F",
      minAge: 11,
      maxAge: 12,
      seedTimeMs: null, // Debe exportar 0.00 en vez de NT
      seedCourse: "S",
      athlete: {
        id: "ath-ok",
        firstName: "Valentina",
        lastName: "Rojas",
        gender: "F",
        birthDate: "2014-05-10",
        federationId: "35.123.456",
      },
    },
  ]);

  assert.ok(hy3.endsWith("\r\n"));
  const lines = hy3.split("\r\n").filter(Boolean);
  assert.ok(lines.every((l) => l.length === 130));
  const c1 = lines.find((l) => l.startsWith("C1"))!;
  assert.equal(c1.slice(2, 7), "JSWIM");
  assert.equal(c1.slice(7, 37).trim(), "Centro Entrenamiento JSwim Lar");
  assert.equal(c1.slice(37, 53).trim(), "JSwim Lara");
  const e1 = lines.find((l) => l.startsWith("E1"))!;
  assert.ok(e1.includes("    0.00S"));
  const outCheck = validateHy3GeneratedOutput(hy3);
  assert.equal(outCheck.valid, true, outCheck.errors.join("; "));
});

console.log(`\n${passed}/${passed} hytek import shield & export validation tests passed.`);

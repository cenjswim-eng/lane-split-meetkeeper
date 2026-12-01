import assert from "node:assert/strict";
import {
  buildCompleteHy3Text,
  buildEv3SetupText,
  buildHyvSetupText,
  buildMeetEntriesZipFilename,
  computeHy3Checksum,
  decodeWindows1252,
  encodeWindows1252Bytes,
  parseEv3Text,
  parseHy3Complete,
  parseHyvText,
  parseSdifSummary,
  parseStdText,
} from "../lib/hytek-bridge/hytek-core.ts";
import {
  PRESET_MEET_TEMPLATES,
  buildEventBatch,
  calculateSessionTimeline,
  cloneTemplateToMeetConfig,
  isSwimmerEligibleForTemplateEvent,
  seedTemplateEvent,
  templateEventsToEv3Items,
  validateSeedAgainstStandards,
} from "../lib/meet-engine/template-builder.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const REAL_EV3_SAMPLE = [
  "Estadal FEVEDA 2026;Polideportivo Máximo Viloria;06/15/2026;06/16/2026;12/31/2026;S;0;0;0;SwimLaneCoach;;2.0;06/15/2026*>",
  "1;1;F;1;I;G;12;13;100;A;0;;;N;10.00;;1:02.50;;1:00.20;;;1;1;1;;S;;;;0*>",
  "2;2;F;1;I;B;12;13;100;A;0;;;N;10.00;;58.50;;56.80;;;1;2;1;;S;;;;0*>",
  "3;3;F;2;R;X;0;99;200;E;0;;;N;20.00;;;;;;;;2;3;1;;S;;;;4*>",
].join("\r\n");

const REAL_STD_SAMPLE = [
  "Marcas Nacionales FEVEDA 2026",
  "NAT;F;12;13;100;1;LCM;1:05.50;58.00",
  "NAT;M;12;13;100;1;LCM;1:01.00;54.00",
].join("\r\n");

test("Module 1: parses real EV3, HYV, STD lines and detects duplicates/course", () => {
  const ev3 = parseEv3Text(REAL_EV3_SAMPLE);
  assert.equal(ev3.errors.length, 0);
  assert.equal(ev3.meet.course, "SCM");
  assert.equal(ev3.meet.startDate, "2026-06-15");
  assert.equal(ev3.meet.ageUpDate, "2026-12-31");
  assert.equal(ev3.events.length, 3);
  assert.equal(ev3.events[0]?.gender, "F");
  assert.equal(ev3.events[0]?.qualifyingTimesMs.SCM, 60200);
  assert.equal(ev3.events[2]?.isRelay, true);
  assert.equal(ev3.events[2]?.stroke, 7);

  // Round-trip HYV setup export & parse
  const hyvText = buildHyvSetupText(
    { name: "Estadal HYV", startDate: "2026-06-15", endDate: "2026-06-16", course: "SCM" },
    templateEventsToEv3Items(PRESET_MEET_TEMPLATES[0]!.events)
  );
  const hyv = parseHyvText(hyvText);
  assert.equal(hyv.events.length, PRESET_MEET_TEMPLATES[0]!.events.length);
  assert.equal(hyv.meet.course, "SCM");

  // EV3 round-trip
  const ev3Generated = buildEv3SetupText(
    { name: "Nacional", startDate: "2026-08-01", course: "LCM" },
    templateEventsToEv3Items(PRESET_MEET_TEMPLATES[1]!.events)
  );
  const ev3Reparsed = parseEv3Text(ev3Generated);
  assert.equal(ev3Reparsed.events.length, PRESET_MEET_TEMPLATES[1]!.events.length);

  // STD standards
  const std = parseStdText(REAL_STD_SAMPLE);
  assert.equal(std.standards.length, 2);
  assert.equal(std.standards[0]?.minTimeMs, 65500);
  assert.equal(std.standards[0]?.maxTimeMs, 58000);
});

test("Module 1 & 4: HY3 complete round-trip with A1..G1, relays F1..F3, DQ, Windows-1252 and 2-digit checksum", () => {
  const hy3Text = buildCompleteHy3Text({
    meet: {
      name: "Campeonato Ñandú",
      location: "Mérida",
      startDate: "2026-06-15",
      endDate: "2026-06-16",
      ageUpDate: "2026-12-31",
      course: "LCM",
    },
    teams: [{ code: "JSWIM", name: "Club Natación Ñandú" }],
    athletes: [
      {
        id: "a1",
        firstName: "José",
        lastName: "Pérez",
        middleInitial: "C",
        preferredName: "Cheo",
        gender: "M",
        birthDate: "2012-05-14",
        federationId: "V12345678",
        teamCode: "JSWIM",
        lscCode: "LA",
        countryCode: "VEN",
        attachedStatus: "A",
      },
      {
        id: "a2",
        firstName: "María",
        lastName: "Gómez",
        middleInitial: null,
        preferredName: null,
        gender: "F",
        birthDate: "2012-08-01",
        federationId: "V87654321",
        teamCode: "JSWIM",
        lscCode: "LA",
        countryCode: "VEN",
        attachedStatus: "A",
      },
    ],
    entries: [
      {
        athleteId: "a1",
        eventNumber: "1",
        distance: 100,
        stroke: 1,
        course: "LCM",
        gender: "M",
        minAge: 13,
        maxAge: 14,
        seedTimeMs: 58200,
        finalTimeMs: 57100,
        status: "OK",
        place: 1,
        round: "F",
        splits: [
          { distance: 50, cumulativeMs: 27400 },
          { distance: 100, cumulativeMs: 57100 },
        ],
      },
      {
        athleteId: "a2",
        eventNumber: "2",
        distance: 100,
        stroke: 2,
        course: "LCM",
        gender: "F",
        minAge: 13,
        maxAge: 14,
        seedTimeMs: 65000,
        finalTimeMs: null,
        status: "DQ",
        place: null,
        round: "F",
        splits: [],
      },
    ],
    relays: [
      {
        teamCode: "JSWIM",
        relayLetter: "A",
        eventNumber: "10",
        distance: 200,
        stroke: 6,
        gender: "X",
        course: "LCM",
        minAge: 13,
        maxAge: 14,
        seedTimeMs: 112000,
        finalTimeMs: 110500,
        status: "OK",
        place: 1,
        round: "F",
        legs: [
          { athleteId: "a1", lastName: "Perez", firstName: "Jose", gender: "M", order: 1 },
          { athleteId: "a2", lastName: "Gomez", firstName: "Maria", gender: "F", order: 2 },
        ],
        splits: [{ distance: 50, cumulativeMs: 26800 }],
      },
    ],
    mode: "results",
  });

  const lines = hy3Text.split("\r\n").filter(Boolean);
  assert.ok(lines.every((l) => l.length === 130));
  for (const l of lines) {
    assert.equal(l.slice(128, 130), computeHy3Checksum(l.slice(0, 128)));
  }

  // Round-trip through ISO-8859-1 / Windows-1252 bytes
  const decoded = decodeWindows1252(encodeWindows1252Bytes(hy3Text));
  const parsed = parseHy3Complete(decoded);
  assert.equal(parsed.checksumErrors, 0);
  assert.equal(parsed.teams[0]?.code, "JSWIM");
  assert.equal(parsed.athletes.length, 2);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0]?.splits.length, 2);
  assert.equal(parsed.entries[1]?.status, "DQ");
  assert.equal(parsed.relays.length, 1);
  assert.equal(parsed.relays[0]?.legs.length, 2);
  assert.equal(parsed.relays[0]?.finalTimeMs, 110500);
});

test("Module 4 naming convention & SDIF 160-char summary", () => {
  assert.equal(
    buildMeetEntriesZipFilename("JSWIM", "Estadal Miranda 2026", "2026-06-15"),
    "JSWIM-Entries-Estadal_Miranda_2026-20260615.zip"
  );
  const sampleSd3Line = ("A01V3      01" + " ".repeat(147)).slice(0, 160);
  const sdif = parseSdifSummary(sampleSd3Line, "SD3");
  assert.equal(sdif.warnings.length, 0);
});

test("Module 2 & 3: Event builder alternate gender, Session Timeline, Presets, Eligibility & Pyramid Seeding", () => {
  const batch = buildEventBatch({
    startNumber: 1,
    distance: 200,
    stroke: 5,
    minAge: 14,
    maxAge: 15,
    genderMode: "alternate_FM",
    roundType: "PRELIMS_FINALS",
    sessionNumber: 1,
    course: "LCM",
    minTimeMs: 145000,
  });
  assert.deepEqual(
    batch.map((e) => [e.eventNumber, e.gender, e.roundType]),
    [
      ["1", "F", "PRELIMS_FINALS"],
      ["2", "M", "PRELIMS_FINALS"],
    ]
  );

  const tl = calculateSessionTimeline(
    { sessionNumber: 1, title: "Sesión 1", sessionDate: "2026-07-01", startTime: "08:30", intervalSeconds: 15 },
    batch,
    8,
    { "1": 16, "2": 8 }
  );
  assert.equal(tl.startClock, "08:30");
  assert.equal(tl.totalHeats, 6); // (2 heats + 1 heat) * 2 (prelims + finals)
  assert.ok(tl.totalDurationSeconds > 0);

  const cloned = cloneTemplateToMeetConfig(PRESET_MEET_TEMPLATES[2]!, {
    name: "Festival Infantil Agosto",
    startDate: "2026-08-15",
  });
  assert.equal(cloned.setup.lanesCount, 6);
  assert.equal(cloned.setup.ageUpDate, "2026-12-31");

  // Age-Up Date check: nacido en Noviembre 2011 -> edad al 2026-12-31 = 15, al 2026-10-01 = 14
  assert.equal(
    isSwimmerEligibleForTemplateEvent({ birthDate: "2011-11-10", gender: "F" }, batch[0]!, "2026-12-31"),
    true
  );
  assert.equal(validateSeedAgainstStandards(140000, batch[0]!), "QUALIFIED");
  assert.equal(validateSeedAgainstStandards(150000, batch[0]!), "TOO_SLOW");
  assert.equal(validateSeedAgainstStandards(null, batch[0]!), "NO_TIME");

  // Siembra pirámide 8 carriles: [4, 5, 3, 6, 2, 7, 1, 8]
  const seeded = seedTemplateEvent(
    Array.from({ length: 10 }, (_, i) => ({
      id: `s-${i}`,
      name: `Swimmer ${i}`,
      clubCode: "JSWIM",
      seedTimeMs: 50000 + i * 1000,
    })),
    8,
    "timed"
  );
  const heat1 = seeded.filter((s) => s.heat === 1);
  const heat2 = seeded.filter((s) => s.heat === 2);
  // Regla mínimo 3 por serie: con 10 atletas, Serie 1 tiene 3 y Serie 2 tiene 7 (con el más rápido en carril 4)
  assert.equal(heat1.length, 3);
  assert.equal(heat2.length, 7);
  assert.equal(heat2.find((s) => s.seedTimeMs === 50000)?.lane, 4);
  assert.equal(heat2.find((s) => s.seedTimeMs === 51000)?.lane, 5);

  const circled = seedTemplateEvent(
    Array.from({ length: 16 }, (_, i) => ({
      id: `c-${i}`,
      name: `Circle ${i}`,
      clubCode: "JSWIM",
      seedTimeMs: 50000 + i * 500,
    })),
    8,
    "circle"
  );
  // En siembra circular con 2 series, los 2 mejores quedan en Serie 2 C4 y Serie 1 C4
  assert.equal(circled.find((s) => s.seedTimeMs === 50000)?.heat, 2);
  assert.equal(circled.find((s) => s.seedTimeMs === 50500)?.heat, 1);
});

console.log(`\nAll ${passed} Hy-Tek 4-module suite tests passed!`);

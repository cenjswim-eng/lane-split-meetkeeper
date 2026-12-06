import assert from "node:assert/strict";
import {
  appendHy3Checksum,
  calculateAgeUp,
  generateHy3File,
  generateHy3FromSchema0050,
} from "../lib/hytek/hy3Generator.ts";
import { computeHy3Checksum, parseHy3Complete } from "../lib/hytek-bridge/hytek-core.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("appendHy3Checksum produces exact 130-char line matching HY3 checksum algorithm", () => {
  const sample = "A102Meet Entries             SwimLaneCoach  1.0       120220261200 PM";
  const line = appendHy3Checksum(sample);
  assert.equal(line.length, 130);
  assert.equal(line.slice(128, 130), computeHy3Checksum(line.slice(0, 128)));
});

test("calculateAgeUp computes exact age at ageUpDate", () => {
  assert.equal(calculateAgeUp("2012-03-10", "2026-12-31"), 14);
  assert.equal(calculateAgeUp("2012-12-31", "2026-12-30"), 13);
});

test("generateHy3File outputs A1, B1, B2, C1, D1, E1 with 130 chars CRLF and valid checksums", () => {
  const hy3 = generateHy3File(
    {
      name: "Estadal FEVEDA 2026",
      location: "Barquisimeto",
      startDate: "2026-06-15",
      endDate: "2026-06-16",
      ageUpDate: "2026-12-31",
      course: "L",
      teamCode: "JSWIM",
      teamName: "Club JSWIM",
    },
    [
      {
        eventNumber: 1,
        distance: 100,
        stroke: "A",
        gender: "M",
        minAge: 13,
        maxAge: 14,
        seedTimeMs: 62450,
        seedCourse: "L",
        athlete: {
          id: "ath-1",
          firstName: "Jose",
          lastName: "Perez",
          gender: "M",
          birthDate: "2012-03-10",
          federationId: "V12345678",
        },
      },
      {
        eventNumber: 3,
        distance: 50,
        stroke: "D",
        gender: "M",
        minAge: 13,
        maxAge: 14,
        seedTimeMs: null,
        seedCourse: "L",
        athlete: {
          id: "ath-1",
          firstName: "Jose",
          lastName: "Perez",
          gender: "M",
          birthDate: "2012-03-10",
          federationId: "V12345678",
        },
      },
    ]
  );

  assert.ok(hy3.includes("\r\n"));
  const lines = hy3.split("\r\n").filter(Boolean);
  assert.equal(lines.length, 7); // A1, B1, B2, C1, D1, 2 x E1
  for (const line of lines) {
    assert.equal(line.length, 130);
    assert.equal(line.slice(128, 130), computeHy3Checksum(line.slice(0, 128)));
  }
  assert.ok(lines[0]!.startsWith("A102Meet Entries"));
  assert.equal(lines[2]!.slice(98, 99), "L");
  assert.ok(lines[3]!.startsWith("C1JSWIMClub JSWIM"));
  assert.ok(lines[4]!.startsWith("D1M    1Perez"));
  assert.ok(lines[5]!.includes("   62.45L"));
  assert.ok(lines[6]!.includes("   0.00L"));

  // Verificar round-trip real con parseHy3Complete (columnas E1 estándar 16..21, 22, 43..50, 51)
  const parsed = parseHy3Complete(hy3);
  assert.equal(parsed.checksumErrors, 0);
  assert.equal(parsed.athletes.length, 1);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0]?.distance, 100);
  assert.equal(parsed.entries[0]?.stroke, 1);
  assert.equal(parsed.entries[0]?.seedTimeMs, 62450);
  assert.equal(parsed.entries[1]?.distance, 50);
  assert.equal(parsed.entries[1]?.stroke, 4);
  assert.equal(parsed.entries[1]?.seedTimeMs, null);
});

test("generateHy3FromSchema0050 bridges 0050 tables including relays and alternates (1-8)", () => {
  const hy3 = generateHy3FromSchema0050({
    meet: {
      id: "meet-1",
      club_id: "club-1",
      name: "Nacional 2026",
      location: "Caracas",
      start_date: "2026-07-01",
      end_date: "2026-07-04",
      age_up_date: "2026-12-31",
      course: "S",
    },
    teamCode: "JSWIM",
    teamName: "Club JSWIM",
    events: [
      {
        id: "ev-1",
        meet_id: "meet-1",
        event_number: 1,
        gender: "F",
        min_age: 11,
        max_age: 12,
        distance: 100,
        stroke: "A",
        is_relay: false,
      },
      {
        id: "ev-2",
        meet_id: "meet-1",
        event_number: 10,
        gender: "F",
        min_age: 11,
        max_age: 12,
        distance: 200,
        stroke: "A",
        is_relay: true,
      },
    ],
    entries: [
      {
        meet_id: "meet-1",
        event_id: "ev-1",
        athlete_id: "a1",
        seed_time_ms: 68120,
        seed_course: "S",
        is_bonus: false,
        is_exhibition: false,
      },
    ],
    athletesById: {
      a1: { id: "a1", firstName: "Ana", lastName: "Gomez", gender: "F", birthDate: "2014-05-10" },
      a2: { id: "a2", firstName: "Sofia", lastName: "Diaz", gender: "F", birthDate: "2014-08-22" },
      a3: { id: "a3", firstName: "Lucia", lastName: "Ruiz", gender: "F", birthDate: "2015-01-12" },
      a4: { id: "a4", firstName: "Elena", lastName: "Mendez", gender: "F", birthDate: "2014-11-03" },
      a5: { id: "a5", firstName: "Camila", lastName: "Suplente", gender: "F", birthDate: "2015-02-02" },
    },
    relays: [
      {
        id: "rel-1",
        meet_id: "meet-1",
        event_id: "ev-2",
        team_letter: "A",
        seed_time_ms: 125500,
        seed_course: "S",
      },
    ],
    relaySwimmers: [
      { relay_entry_id: "rel-1", athlete_id: "a1", leg_order: 1 },
      { relay_entry_id: "rel-1", athlete_id: "a2", leg_order: 2 },
      { relay_entry_id: "rel-1", athlete_id: "a3", leg_order: 3 },
      { relay_entry_id: "rel-1", athlete_id: "a4", leg_order: 4 },
      { relay_entry_id: "rel-1", athlete_id: "a5", leg_order: 5 },
    ],
  });

  const lines = hy3.split("\r\n").filter(Boolean);
  assert.ok(lines.some((l) => l.startsWith("F1JSWIMA")));
  assert.equal(lines.filter((l) => l.startsWith("F3")).length, 2); // 1 línea titulares (1-4) + 1 línea suplentes (5)
  for (const line of lines) {
    assert.equal(line.length, 130);
    assert.equal(line.slice(128, 130), computeHy3Checksum(line.slice(0, 128)));
  }
});

console.log(`\nAll ${passed} hy3Generator tests passed!`);

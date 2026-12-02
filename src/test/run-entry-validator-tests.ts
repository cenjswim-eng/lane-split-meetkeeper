import assert from "node:assert/strict";
import {
  calculateAgeUp,
  resolveAutoSeedTime,
  validateIndividualEntry,
  validateRelayEntry,
  calculateExactAgeAtDate,
  findBestHistoricalSeedTime,
  parseSeedTimeInput,
  formatSeedTimeDisplay,
  validateEntryBeforeSave,
  evaluateEventsForAthlete,
  validateRelayBeforeSave,
  type ValidatorMeetConfig,
  type ValidatorEvent,
  type ValidatorAthlete,
  type ValidatorHistoricalResult,
} from "../lib/hytek/entryValidator.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const meet: ValidatorMeetConfig = {
  id: "meet-1",
  name: "Estadal 2026",
  start_date: "2026-06-15",
  age_up_date: "2026-12-31",
  course: "L",
  max_ind_entries: 2,
  max_relay_entries: 1,
  max_entries_per_session: 2,
};

const events: ValidatorEvent[] = [
  { id: "e1", event_number: 1, session_number: 1, gender: "F", min_age: 11, max_age: 12, distance: 100, stroke: "A", is_relay: false, qualifying_time_ms: 70000 },
  { id: "e2", event_number: 2, session_number: 1, gender: "M", min_age: 11, max_age: 12, distance: 100, stroke: "A", is_relay: false, qualifying_time_ms: 68000 },
  { id: "e3", event_number: 3, session_number: 1, gender: "F", min_age: 11, max_age: 12, distance: 50, stroke: "D", is_relay: false, qualifying_time_ms: null },
  { id: "e4", event_number: 4, session_number: 2, gender: "F", min_age: 11, max_age: 12, distance: 200, stroke: "E", is_relay: false, qualifying_time_ms: 170000 },
  { id: "er1", event_number: 5, session_number: 1, gender: "X", min_age: 11, max_age: 12, distance: 200, stroke: "A", is_relay: true },
];

const ana: ValidatorAthlete = {
  id: "a1",
  first_name: "Ana",
  last_name: "Pérez",
  gender: "F",
  birth_date: "2014-12-31", // 12 años exactos al 2026-12-31
};

const results: ValidatorHistoricalResult[] = [
  { athlete_id: "a1", distance: 100, stroke: "A", course: "LCM", final_time_ms: 68500, is_dq: false, is_relay: false, meet_date: "2026-04-10" },
  { athlete_id: "a1", distance: 100, stroke: "A", course: "L", final_time_ms: 69900, is_dq: false, is_relay: false, meet_date: "2026-02-01" },
  { athlete_id: "a1", distance: 100, stroke: "A", course: "L", final_time_ms: 65000, is_dq: true, is_relay: false, meet_date: "2026-05-01" }, // DQ ignorado
  { athlete_id: "a1", distance: 100, stroke: "A", course: "S", final_time_ms: 66000, is_dq: false, is_relay: false, meet_date: "2026-03-01" }, // Otra piscina
];

test("calculateExactAgeAtDate handles exact birthday cutoff without timezone shift", () => {
  assert.equal(calculateExactAgeAtDate("2014-12-31", "2026-12-31"), 12);
  assert.equal(calculateExactAgeAtDate("2014-12-31", "2026-12-30"), 11);
  assert.equal(calculateExactAgeAtDate("2013-01-01", "2026-12-31"), 13);
});

test("findBestHistoricalSeedTime picks fastest valid non-DQ mark in matching course or null NT", () => {
  assert.equal(findBestHistoricalSeedTime(results, "a1", 100, "A", "L", "2026-06-15"), 68500);
  assert.equal(findBestHistoricalSeedTime(results, "a1", 50, "D", "L", "2026-06-15"), null);
  assert.equal(parseSeedTimeInput("1:08.50").ms, 68500);
  assert.equal(parseSeedTimeInput("NT").ms, null);
  assert.equal(formatSeedTimeDisplay(68500), "1:08.50");
  assert.equal(formatSeedTimeDisplay(null), "NT");
});

test("validateEntryBeforeSave enforces age, gender, individual/session limits and auto-seed", () => {
  // Válido + auto-seed 68500 (1:08.50) cumple marca 70000
  const okRes = validateEntryBeforeSave({
    meet,
    event: events[0]!,
    athlete: ana,
    allEvents: events,
    existingEntries: [],
    historicalResults: results,
  });
  assert.equal(okRes.valid, true);
  assert.equal(okRes.ageAtCutoff, 12);
  assert.equal(okRes.resolvedSeedTimeMs, 68500);
  assert.equal(okRes.seedSource, "auto");
  assert.equal(okRes.qualifyingStatus, "MET");

  // Género incompatible (prueba 2 es Masculino)
  const wrongGender = validateEntryBeforeSave({
    meet,
    event: events[1]!,
    athlete: ana,
    allEvents: events,
    existingEntries: [],
  });
  assert.equal(wrongGender.valid, false);
  assert.ok(wrongGender.blockers.some((b) => b.includes("género")));

  // Edad fuera de rango
  const tooOld: ValidatorAthlete = { ...ana, id: "a-old", birth_date: "2012-01-01" };
  const wrongAge = validateEntryBeforeSave({
    meet,
    event: events[0]!,
    athlete: tooOld,
    allEvents: events,
    existingEntries: [],
  });
  assert.equal(wrongAge.valid, false);
  assert.ok(wrongAge.blockers.some((b) => b.includes("fuera del rango")));

  // Límite max_ind_entries = 2 y max_entries_per_session = 2
  const limitBlocked = validateEntryBeforeSave({
    meet,
    event: events[3]!,
    athlete: ana,
    allEvents: events,
    existingEntries: [
      { athlete_id: "a1", event_id: "e1", seed_time_ms: 68500 },
      { athlete_id: "a1", event_id: "e3", seed_time_ms: null },
    ],
  });
  assert.equal(limitBlocked.valid, false);
  assert.equal(limitBlocked.counts.individualTotal, 2);
  assert.ok(limitBlocked.blockers.some((b) => b.includes("2") && b.includes("3/2")));

  // Advertencia cuando marca manual es más lenta que marca mínima
  const slowWarn = validateEntryBeforeSave({
    meet,
    event: events[0]!,
    athlete: ana,
    allEvents: events,
    existingEntries: [],
    manualSeedTimeMs: 75000,
  });
  assert.equal(slowWarn.valid, true);
  assert.equal(slowWarn.qualifyingStatus, "NOT_MET");
  assert.equal(slowWarn.warnings.length, 1);
});

test("evaluateEventsForAthlete evaluates all meet events accurately", () => {
  const evaluated = evaluateEventsForAthlete({
    meet,
    events,
    athlete: ana,
    existingEntries: [{ athlete_id: "a1", event_id: "e1", seed_time_ms: 68500 }],
    historicalResults: results,
  });
  assert.equal(evaluated.find((x) => x.event.id === "e1")?.isEnrolled, true);
  assert.equal(evaluated.find((x) => x.event.id === "e2")?.validation.valid, false);
  assert.equal(evaluated.find((x) => x.event.id === "e3")?.validation.seedSource, "NT");
});

test("validateRelayBeforeSave checks 4 starters, alternates (5-8), duplicates and max_relay_entries", () => {
  const s2: ValidatorAthlete = { id: "a2", first_name: "Luis", last_name: "Diaz", gender: "M", birth_date: "2014-05-01" };
  const s3: ValidatorAthlete = { id: "a3", first_name: "Mia", last_name: "Ruiz", gender: "F", birth_date: "2014-06-01" };
  const s4: ValidatorAthlete = { id: "a4", first_name: "Leo", last_name: "Gomez", gender: "M", birth_date: "2015-03-01" };
  const alt5: ValidatorAthlete = { id: "a5", first_name: "Eva", last_name: "Vera", gender: "F", birth_date: "2015-02-01" };

  const okRelay = validateRelayBeforeSave({
    meet,
    event: events[4]!,
    athletes: [
      { athlete: ana, legOrder: 1 },
      { athlete: s2, legOrder: 2 },
      { athlete: s3, legOrder: 3 },
      { athlete: s4, legOrder: 4 },
      { athlete: alt5, legOrder: 5 },
    ],
    allEvents: events,
    existingEntries: [],
  });
  assert.equal(okRelay.valid, true);
  assert.equal(okRelay.swimmerResults.length, 5);

  const dupRelay = validateRelayBeforeSave({
    meet,
    event: events[4]!,
    athletes: [
      { athlete: ana, legOrder: 1 },
      { athlete: ana, legOrder: 2 },
      { athlete: s3, legOrder: 3 },
    ],
    allEvents: events,
    existingEntries: [],
  });
  assert.equal(dupRelay.valid, false);
  assert.ok(dupRelay.blockers.some((b) => b.includes("4 nadadores titulares")));
  assert.ok(dupRelay.blockers.some((b) => b.includes("repetido")));
});

test("canonical resolveAutoSeedTime, validateIndividualEntry and validateRelayEntry return exact ValidationIssue codes", () => {
  assert.equal(calculateAgeUp("2014-12-31", "2026-12-31"), 12);
  const meetCanon = {
    id: "m1",
    club_id: "c1",
    name: "Estadal",
    location: "Merida",
    start_date: "2026-06-15",
    end_date: "2026-06-16",
    age_up_date: "2026-12-31",
    course: "L" as const,
    max_ind_entries: 2,
    max_relay_entries: 1,
    max_entries_per_session: 2,
  };
  const evCanon = {
    id: "ev1",
    meet_id: "m1",
    event_number: 1,
    session_number: 1,
    gender: "F" as const,
    min_age: 11,
    max_age: 12,
    distance: 100,
    stroke: "A" as const,
    is_relay: false,
    qualifying_time_ms: 68000,
  };
  const athCanon = {
    id: "a1",
    first_name: "Ana",
    last_name: "Perez",
    gender: "F" as const,
    birth_date: "2014-05-10",
  };
  const auto = resolveAutoSeedTime("a1", evCanon, "L", [
    { athlete_id: "a1", distance: 100, stroke: "A", course: "L", time_ms: 69500, achieved_at: "2026-03-01" },
  ]);
  assert.equal(auto.seed_time_ms, 69500);
  assert.equal(auto.is_custom_time, false);

  const indRes = validateIndividualEntry({
    meet: meetCanon,
    event: evCanon,
    athlete: athCanon,
    seedTimeMs: auto.seed_time_ms,
    existingEntries: [],
    existingRelays: [],
    allEvents: [evCanon],
  });
  assert.equal(indRes.isValid, true);
  assert.equal(indRes.issues[0]?.code, "QUALIFYING_TIME_NOT_MET");
  assert.equal(indRes.issues[0]?.severity, "warning");

  const relRes = validateRelayEntry({
    meet: meetCanon,
    event: { ...evCanon, id: "rel-ev", is_relay: true, gender: "X" },
    relaySwimmerIds: [{ athlete_id: "a1", leg_order: 1 }],
    athletesMap: new Map([["a1", athCanon]]),
    existingRelays: [],
  });
  assert.equal(relRes.isValid, false);
  assert.equal(relRes.issues[0]?.code, "RELAY_INCOMPLETE");
});

console.log(`\nAll ${passed} entryValidator tests passed!`);

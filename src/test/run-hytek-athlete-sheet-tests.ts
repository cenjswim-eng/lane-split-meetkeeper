// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "fflate") {
      return { shortCircuit: true, url: "virtual:fflate" };
    }
    if (specifier.startsWith("@/")) {
      const candidate = path.join(srcRoot, specifier.slice(2));
      const resolved = fs.existsSync(candidate)
        ? candidate
        : fs.existsSync(`${candidate}.ts`)
          ? `${candidate}.ts`
          : candidate;
      return { shortCircuit: true, url: pathToFileURL(resolved).href };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z]+$/i.test(specifier) && context.parentURL) {
      const parentPath = path.dirname(fileURLToPath(context.parentURL));
      const tsPath = path.resolve(parentPath, `${specifier}.ts`);
      if (fs.existsSync(tsPath)) {
        return { shortCircuit: true, url: pathToFileURL(tsPath).href };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "virtual:fflate") {
      return {
        shortCircuit: true,
        format: "module",
        source: "export function unzipSync() { return {}; }",
      };
    }
    return nextLoad(url, context);
  },
});

const schema = await import("../lib/hytek-bridge/hytek-athlete-schema.ts");
const hy3Writer = await import("../lib/hytek-bridge/hy3-writer.ts");
const exporters = await import("../lib/swim-io/exporters.ts");
const mmEntries = await import("../lib/hytek/meet-manager-entries.ts");
const entryValidation = await import("../lib/hytek/entry-validation.ts");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

await test("sanitizeForHyTek strips diacritics, ñ, emojis, commas, tabs and respects maxLength", () => {
  assert.equal(schema.sanitizeForHyTek("Pérez Ñáñez, José María 🏊‍♂️\t\n"), "Perez Nanez, Jose Maria");
  assert.equal(schema.sanitizeForHyTek("Pérez Ñáñez, José María", { stripCommas: true }), "Perez Nanez Jose Maria");
  assert.equal(schema.sanitizeForHyTek("Águeda Ülloa", { uppercase: true }), "AGUEDA ULLOA");
  assert.equal(schema.sanitizeForHyTek("ApellidoDemasiadoLargoParaHyTek", { maxLength: 20 }).length, 20);
});

await test("field normalizers & dynamic age match Hy-Tek strict limits", () => {
  assert.equal(schema.formatBirthDateMmDdYyyy("2010-05-14"), "05142010");
  assert.equal(schema.sanitizeFederationId("V-12.345.678-ABC"), "V12345678ABC");
  assert.equal(schema.sanitizeTeamCode("j swim!"), "JSWIM");
  assert.equal(schema.sanitizeLscCode("la"), "LA");
  assert.equal(schema.sanitizeCountryCode("ven"), "VEN");
  assert.equal(schema.normalizeAttachedStatus(null, "UN"), "U");
  assert.equal(schema.normalizeAttachedStatus("A", "JSWIM"), "A");
  assert.equal(schema.calculateDynamicAge("2010-05-14", "2026-06-01"), 16);
  assert.equal(schema.calculateDynamicAge("2010-05-14", "2026-05-01"), 15);
  assert.equal(schema.buildHyTekShortFilename("Entries", "J SWIM", 2026, "zip"), "Entries_JSWIM_2026.zip");
});

await test("normalizeHyTekAthleteSheet produces truncated ASCII fields while preserving defaults", () => {
  const sheet = schema.normalizeHyTekAthleteSheet({
    first_name: "José, Andrés 🎉",
    last_name: "Muñoz Hernández Largo",
    middle_initial: "c",
    preferred_name: "Cheo",
    gender: "m",
    birth_date: "2010-05-14",
    federation_id: "V-28.456.789",
    team_code: "jswim",
    lsc_code: "la",
    country_code: "ven",
    attached_status: "A",
  });
  assert.equal(sheet.firstName, "Jose Andres");
  assert.ok(sheet.lastName.length <= 20);
  assert.equal(sheet.middleInitial, "C");
  assert.equal(sheet.preferredName, "Cheo");
  assert.equal(sheet.gender, "M");
  assert.equal(sheet.birthDateMmDdYyyy, "05142010");
  assert.equal(sheet.federationId, "V28456789");
  assert.equal(sheet.teamCode, "JSWIM");
  assert.equal(sheet.lscCode, "LA");
  assert.equal(sheet.countryCode, "VEN");
  assert.equal(sheet.attachedStatus, "A");
});

await test("serializeHy3File emits 130-char CRLF lines, valid checksums, and D1 extra fields", () => {
  const content = hy3Writer.serializeHy3File({
    meet: {
      name: "Campeonato Nacional",
      startDate: "2026-06-15",
      course: "LCM",
    },
    teams: [{ code: "JSWIM", name: "Club Natación Ñandú" }],
    athletes: [
      {
        id: 1,
        gender: "M",
        lastName: "Pérez, Ñáñez",
        firstName: "José",
        middleInitial: "c",
        preferredName: "Cheo",
        federationId: "V-12.345.678",
        birthDate: "2010-05-14",
        teamCode: "JSWIM",
        attachedStatus: "A",
        lscCode: "LA",
        countryCode: "VEN",
      },
    ],
    entries: [
      {
        athleteId: 1,
        eventNumber: "1",
        distance: 100,
        stroke: 1,
        course: "LCM",
        seedTimeMs: 58200,
      },
    ],
  });

  assert.ok(content.includes("\r\n"));
  const lines = content.split("\r\n").filter(Boolean);
  for (const line of lines) {
    assert.equal(line.length, 130);
    assert.equal(line.slice(128, 130), exporters.calculateHy3Checksum(line.slice(0, 128)));
  }
  const d1Index = lines.findIndex((l) => l.startsWith("D1"));
  const e1Index = lines.findIndex((l) => l.startsWith("E1"));
  assert.ok(d1Index >= 0 && e1Index > d1Index);
  const d1 = lines[d1Index];
  assert.equal(d1.slice(2, 3), "M");
  assert.equal(d1.slice(8, 28).trim(), "Perez Nanez");
  assert.equal(d1.slice(28, 48).trim(), "Jose");
  assert.equal(d1.slice(48, 49), "C");
  assert.equal(d1.slice(49, 69).trim(), "Cheo");
  assert.equal(d1.slice(69, 83).trim(), "V12345678");
  assert.equal(d1.slice(88, 96), "05142010");
  assert.equal(d1.slice(97, 98), "A");
  assert.equal(d1.slice(101, 103), "LA");
  assert.equal(d1.slice(103, 106), "VEN");
});

await test("exportToHy3 handles long accented names safely & buildMeetManagerEntries passes strict SD3 check", async () => {
  const meet = { name: "Estadal 2026", course: "LCM", start_date: "2026-05-10" };
  const club = { code: "JSWIM", name: "Club JSWIM" };
  const rows = [
    {
      athlete: {
        first_name: "José María Alejandro Del Valle",
        last_name: "Pérez Ñáñez, Rodríguez De León",
        middle_initial: "c",
        preferred_name: "Cheo",
        gender: "M",
        birth_date: "2010-05-14",
        federation_id: "V-12.345.678",
        team_code: "JSWIM",
        lsc_code: "LA",
        country_code: "VEN",
        attached_status: "A",
      },
      event: { distance: 100, stroke: 1, event_number: "1", gender: "M", min_age: 15, max_age: 16 },
      seed_time_ms: 58200,
    },
  ];

  const hy3Blob = exporters.exportToHy3(meet, club, rows as never, [club]);
  const hy3Text = new TextDecoder("windows-1252").decode(await hy3Blob.arrayBuffer());
  const hy3Lines = hy3Text.split("\r\n").filter(Boolean);
  assert.ok(hy3Lines.every((l) => l.length === 130));
  assert.ok(hy3Lines.every((l) => l.slice(128, 130) === exporters.calculateHy3Checksum(l.slice(0, 128))));

  const sd3Text = mmEntries.buildMeetManagerEntries(meet, rows as never, [club]);
  const sd3Lines = sd3Text.split("\r\n").filter(Boolean);
  assert.ok(sd3Lines.every((l) => l.length === 160));
  const validation = entryValidation.validateEntrySdif(sd3Text);
  assert.deepEqual(validation.errors, []);

  // Preserve exact offset expected by meet-manager-entries.test.ts for normal ASCII names
  const basicSd3 = mmEntries.buildMeetManagerEntries(
    meet,
    [
      {
        athlete: { first_name: "Jose", last_name: "Perez", gender: "M", birth_date: "2010-05-14", federation_id: "123", team_code: "JSWIM" },
        event: { distance: 50, stroke: 1, event_number: "1", gender: "M", min_age: 15, max_age: 16 },
        seed_time_ms: 28500,
      },
    ] as never,
    [club]
  );
  const d0 = basicSd3.split("\r\n").find((l) => l.startsWith("D0"))!;
  assert.equal(d0.slice(11, 39).trim(), "Perez, Jose");
  assert.equal(d0.slice(52, 55), "VEN");
});

await test("Pre-Flight compatibility audit flags Compatible Hy-Tek and Datos Incompletos blockers", () => {
  const ok = schema.auditAthleteHyTekCompatibility({
    id: "a-1",
    first_name: "Ana",
    last_name: "Pérez",
    gender: "F",
    birth_date: "2011-04-02",
    team_code: "JSWIM",
  });
  assert.equal(ok.status, "Compatible Hy-Tek");
  assert.equal(ok.canExportToMeetManager, true);

  const summary = schema.auditAthletesForMeetManagerExport([
    { id: "a-1", first_name: "Ana", last_name: "Pérez", gender: "F", birth_date: "2011-04-02", team_code: "JSWIM" },
    { id: "a-2", first_name: "Luis", last_name: "Gómez", gender: null, birth_date: null, team_code: "TOOLONG" },
  ]);
  assert.equal(summary.ready, false);
  assert.equal(summary.compatibleCount, 1);
  assert.equal(summary.incompleteCount, 1);
  assert.equal(summary.blockers[0]?.profilePath, "/athletes/a-2");
  assert.ok(summary.blockers[0]?.missingFields.includes("Género (M/F)"));
  assert.ok(summary.blockers[0]?.missingFields.includes("Fecha de nacimiento"));
  assert.ok(summary.blockers[0]?.invalidFields[0]?.includes("TOOLONG"));
});

console.log(`\nAll ${passed} Hy-Tek athlete sheet tests passed!`);

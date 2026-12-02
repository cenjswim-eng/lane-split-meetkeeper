import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "jszip") {
      return { shortCircuit: true, url: "virtual:jszip" };
    }
    if (specifier.startsWith("@/")) {
      const candidate = path.join(srcRoot, specifier.slice(2));
      const resolved = fs.existsSync(candidate) ? candidate : `${candidate}.ts`;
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
    if (url === "virtual:jszip") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export default class MockJSZip {
            constructor() { this.files = {}; }
            file(name, data) { this.files[name] = data; }
            async generateAsync() { return new Blob([JSON.stringify(Object.keys(this.files))]); }
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const timeUtils = await import("../lib/hytek/timeUtils.ts");
const zipExporter = await import("../lib/hytek/zipExporter.ts");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

await test("timeUtils converts ms <-> MM:SS.hh / SS.hh and handles NT", () => {
  assert.equal(timeUtils.formatTimeMs(62450), "1:02.45");
  assert.equal(timeUtils.formatTimeMs(28120), "28.12");
  assert.equal(timeUtils.formatTimeMs(null), "NT");
  assert.equal(timeUtils.formatTimeMs(0), "NT");
  assert.equal(timeUtils.msToMmSsHh(62450), "1:02.45");

  assert.equal(timeUtils.parseTimeToMs("1:02.45"), 62450);
  assert.equal(timeUtils.parseTimeToMs("28.90"), 28900);
  assert.equal(timeUtils.parseTimeToMs("NT"), null);
  assert.equal(timeUtils.parseTimeToMs(""), null);
  assert.throws(() => timeUtils.parseTimeToMs("1:65.00"), /Segundos fuera de rango/);
  assert.throws(() => timeUtils.parseTimeToMs("invalid"), /Formato de tiempo inválido/);

  assert.deepEqual(timeUtils.mmSsHhToMs("1:02.45"), { valid: true, ms: 62450 });
  assert.deepEqual(timeUtils.mmSsHhToMs("28.12"), { valid: true, ms: 28120 });
  assert.deepEqual(timeUtils.mmSsHhToMs("NT"), { valid: true, ms: null });
  assert.deepEqual(timeUtils.mmSsHhToMs("invalid"), { valid: false, ms: null });
  assert.equal(timeUtils.msToHy3Seconds(62450), "  62.45");
  assert.equal(timeUtils.msToHy3Seconds(null), "   0.00");
});

await test("course/stroke labels and zipExporter official Hy-Tek ZIP naming & packaging", async () => {
  assert.equal(timeUtils.formatCourseLabel("L"), "50m (LCM)");
  assert.equal(timeUtils.formatCourseLabel("S"), "25m (SCM)");
  assert.equal(timeUtils.formatCourseLabel("Y"), "25yd (SCY)");
  assert.equal(timeUtils.formatStrokeLabel("A"), "Libre");
  assert.equal(timeUtils.formatStrokeLabel("E", true), "Relevo Combinado");

  // Convención oficial: {TEAM_CODE}-Entries-{MEET_NAME}-{DATE}.zip
  assert.equal(
    zipExporter.buildOfficialHyTekZipFilename("JSWIM", "Campeonato Estadal 2026", "2026-06-15"),
    "JSWIM-Entries-Campeonato_Estadal_2026-20260615.zip"
  );

  const exported = await zipExporter.exportMeetEntriesToHyTekZip(
    {
      name: "Estadal Ñandú 2026",
      location: "Mérida",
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
          id: "a1",
          firstName: "José",
          lastName: "Pérez",
          gender: "M",
          birthDate: "2012-05-10",
        },
      },
    ]
  );

  assert.equal(exported.hy3Filename, "JSWIM-Entries.hy3");
  assert.equal(exported.zipFilename, "JSWIM-Entries-Estadal_Nandu_2026-20260615.zip");
  assert.equal(exported.zipFile.name, "JSWIM-Entries-Estadal_Nandu_2026-20260615.zip");
  assert.ok(exported.hy3Content.split("\r\n").filter(Boolean).every((l) => l.length === 130));
});

console.log(`\nAll ${passed} entries-module helper tests passed!`);

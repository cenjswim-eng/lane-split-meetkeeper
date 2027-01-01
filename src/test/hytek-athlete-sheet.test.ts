// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import {
  sanitizeForHyTek,
  formatBirthDateMmDdYyyy,
  sanitizeFederationId,
  sanitizeTeamCode,
  sanitizeLscCode,
  sanitizeCountryCode,
  normalizeAttachedStatus,
  calculateDynamicAge,
  buildHyTekShortFilename,
  normalizeHyTekAthleteSheet,
  auditAthleteHyTekCompatibility,
  auditAthletesForMeetManagerExport,
} from "@/lib/hytek-bridge/hytek-athlete-schema";
import { serializeHy3File } from "@/lib/hytek-bridge/hy3-writer";
import { exportToHy3, calculateHy3Checksum } from "@/lib/swim-io/exporters";
import { buildMeetManagerEntries } from "@/lib/hytek/meet-manager-entries";
import { validateEntrySdif } from "@/lib/hytek/entry-validation";
import { extractAllSwimFilesFromZip } from "@/lib/swim-io/encodingAndTime";
import { zipExport } from "@/lib/file-delivery";

function fileToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe("Hy-Tek Athlete Sheet Compatibility & Exporters", () => {
  it("sanitizes Latin diacritics, ñ, ü, smart quotes, emojis and commas for Hy-Tek ASCII", () => {
    expect(sanitizeForHyTek("Pérez Ñáñez, José María 🏊‍♂️\t\n")).toBe("Perez Nanez, Jose Maria");
    expect(sanitizeForHyTek("Pérez Ñáñez, José María", { stripCommas: true })).toBe("Perez Nanez Jose Maria");
    expect(sanitizeForHyTek("Águeda Ülloa", { uppercase: true })).toBe("AGUEDA ULLOA");
    expect(sanitizeForHyTek("SuperApellidoLarguísimoDePrueba", { stripCommas: true, maxLength: 20 })).toHaveLength(20);
  });

  it("enforces strict Hy-Tek athlete field rules and limits", () => {
    expect(formatBirthDateMmDdYyyy("2010-05-14")).toBe("05142010");
    expect(sanitizeFederationId("V-12.345.678-ABC")).toBe("V12345678ABC");
    expect(sanitizeTeamCode("j swim!")).toBe("JSWIM");
    expect(sanitizeLscCode("la")).toBe("LA");
    expect(sanitizeCountryCode("ven")).toBe("VEN");
    expect(normalizeAttachedStatus(null, "UN")).toBe("U");
    expect(normalizeAttachedStatus("A", "JSWIM")).toBe("A");
    expect(calculateDynamicAge("2010-05-14", "2026-06-01")).toBe(16);
    expect(calculateDynamicAge("2010-05-14", "2026-05-01")).toBe(15);
    expect(buildHyTekShortFilename("Entries", "J SWIM", 2026, "zip")).toBe("Entries_JSWIM_2026.zip");

    const sheet = normalizeHyTekAthleteSheet({
      first_name: "José, Andrés 🎉",
      last_name: "Muñoz Hernández Largo Nombre",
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

    expect(sheet.firstName).toBe("Jose Andres");
    expect(sheet.lastName.length).toBeLessThanOrEqual(20);
    expect(sheet.middleInitial).toBe("C");
    expect(sheet.preferredName).toBe("Cheo");
    expect(sheet.gender).toBe("M");
    expect(sheet.birthDateMmDdYyyy).toBe("05142010");
    expect(sheet.federationId).toBe("V28456789");
    expect(sheet.teamCode).toBe("JSWIM");
    expect(sheet.lscCode).toBe("LA");
    expect(sheet.countryCode).toBe("VEN");
    expect(sheet.attachedStatus).toBe("A");
  });

  it("produces 130-char CRLF HY3 lines with valid checksums and full D1 athlete fields", () => {
    const content = serializeHy3File({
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

    expect(content.includes("\r\n")).toBe(true);
    const lines = content.split("\r\n").filter(Boolean);
    for (const line of lines) {
      expect(line.length).toBe(130);
      expect(line.slice(128, 130)).toBe(calculateHy3Checksum(line.slice(0, 128)));
    }
    const d1Index = lines.findIndex((l) => l.startsWith("D1"));
    const e1Index = lines.findIndex((l) => l.startsWith("E1"));
    expect(d1Index).toBeGreaterThan(-1);
    expect(e1Index).toBeGreaterThan(d1Index);

    const d1 = lines[d1Index];
    expect(d1.slice(2, 3)).toBe("M");
    expect(d1.slice(8, 28).trim()).toBe("Perez Nanez");
    expect(d1.slice(28, 48).trim()).toBe("Jose");
    expect(d1.slice(48, 49)).toBe("C");
    expect(d1.slice(49, 69).trim()).toBe("Cheo");
    expect(d1.slice(69, 83).trim()).toBe("V12345678");
    expect(d1.slice(88, 96)).toBe("05142010");
    expect(d1.slice(97, 98)).toBe("A");
    expect(d1.slice(101, 103)).toBe("LA");
    expect(d1.slice(103, 106)).toBe("VEN");
  });

  it("handles long accented names without throwing in exportToHy3 and passes SD3 160-char validation", async () => {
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

    const hy3Blob = exportToHy3(meet, club, rows as never, [club]);
    const hy3Buf = await fileToArrayBuffer(hy3Blob);
    const hy3Text = new TextDecoder("windows-1252").decode(hy3Buf);
    const hy3Lines = hy3Text.split("\r\n").filter(Boolean);
    expect(hy3Lines.every((l) => l.length === 130)).toBe(true);
    expect(hy3Lines.every((l) => l.slice(128, 130) === calculateHy3Checksum(l.slice(0, 128)))).toBe(true);

    const sd3Text = buildMeetManagerEntries(meet, rows as never, [club]);
    const sd3Lines = sd3Text.split("\r\n").filter(Boolean);
    expect(sd3Lines.every((l) => l.length === 160)).toBe(true);
    const validation = validateEntrySdif(sd3Text);
    expect(validation.errors).toEqual([]);
  });

  it("ignores __MACOSX and AppleDouble files in ZIP import and puts bare root file in ZIP export", async () => {
    const zip = new JSZip();
    zip.file("__MACOSX/._Entries.hy3", "corrupt");
    zip.file("._Entries.hy3", "corrupt");
    zip.file("Entries_JSWIM_2026.hy3", "A1valid\r\n");
    const zipBytes = await zip.generateAsync({ type: "uint8array" });

    const extracted = await extractAllSwimFilesFromZip(zipBytes);
    expect(extracted.map((f) => f.name)).toEqual(["Entries_JSWIM_2026.hy3"]);

    const rosterLine = (data: string) => { const d = data.padEnd(128); return d + calculateHy3Checksum(d); };
    const exportedFile = new File([`${rosterLine("A101Swim Lane Coach")}\r\n${rosterLine("C1JSWIMClub de prueba")}\r\n`], "folder/Entries JSWIM 2026.hy3", { type: "application/octet-stream" });
    const zipped = await zipExport(exportedFile);
    expect(zipped.name).toBe("Entries_JSWIM_2026.zip");
    const parsedZip = await JSZip.loadAsync(await fileToArrayBuffer(zipped));
    expect(Object.keys(parsedZip.files)).toEqual(["Entries_JSWIM_2026.hy3"]);
  });

  it("runs Pre-Flight UI compatibility audit flagging Compatible Hy-Tek and Datos Incompletos", () => {
    const ok = auditAthleteHyTekCompatibility({
      id: "a-1",
      first_name: "Ana",
      last_name: "Pérez",
      gender: "F",
      birth_date: "2011-04-02",
      team_code: "JSWIM",
    });
    expect(ok.status).toBe("Compatible Hy-Tek");
    expect(ok.canExportToMeetManager).toBe(true);

    const summary = auditAthletesForMeetManagerExport([
      {
        id: "a-1",
        first_name: "Ana",
        last_name: "Pérez",
        gender: "F",
        birth_date: "2011-04-02",
        team_code: "JSWIM",
      },
      {
        id: "a-2",
        first_name: "Luis",
        last_name: "Gómez",
        gender: null,
        birth_date: null,
        team_code: "TOOLONG",
      },
    ]);

    expect(summary.ready).toBe(false);
    expect(summary.compatibleCount).toBe(1);
    expect(summary.incompleteCount).toBe(1);
    expect(summary.blockers[0]?.profilePath).toBe("/athletes/a-2");
    expect(summary.blockers[0]?.missingFields).toContain("Género (M/F)");
    expect(summary.blockers[0]?.missingFields).toContain("Fecha de nacimiento");
    expect(summary.blockers[0]?.invalidFields[0]).toContain("TOOLONG");
  });
});

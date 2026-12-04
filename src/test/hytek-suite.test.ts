import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import {
  parseUniversalHytekPackage,
  parseEv3Text,
  parseStdText,
  parseHy3Complete,
} from "@/services/hytekParser";
import {
  exportEventsForTmZip,
  exportMeetEntriesZip,
  exportMeetResultsZip,
  buildMeetEntriesZipFilename,
  computeHy3Checksum,
} from "@/services/hytekExporter";
import {
  PRESET_MEET_TEMPLATES,
  buildEventBatch,
  calculateSessionTimeline,
  cloneTemplateToMeetConfig,
  isSwimmerEligibleForTemplateEvent,
  seedTemplateEvent,
  templateEventsToEv3Items,
} from "@/lib/meet-engine/template-builder";
import { encodeWindows1252Bytes } from "@/lib/hytek-bridge/hytek-core";

const REAL_EV3_SAMPLE = [
  "Estadal FEVEDA 2026;Polideportivo Mximo Viloria;06/15/2026;06/16/2026;12/31/2026;S;0;0;0;SwimLaneCoach;;2.0;06/15/2026*>",
  "1;1;F;1;I;G;12;13;100;A;0;;;N;10.00;;1:02.50;;1:00.20;;;1;1;1;;S;;;;0*>",
  "2;2;F;1;I;B;12;13;100;A;0;;;N;10.00;;58.50;;56.80;;;1;2;1;;S;;;;0*>",
  "3;3;F;2;R;X;0;99;200;E;0;;;N;20.00;;;;;;;;2;3;1;;S;;;;4*>",
].join("\r\n");

const REAL_STD_SAMPLE = [
  "Marcas Nacionales FEVEDA 2026",
  "NAT;F;12;13;100;1;LCM;1:05.50;58.00",
  "NAT;M;12;13;100;1;LCM;1:01.00;54.00",
].join("\r\n");

describe("Hy-Tek 4-Module Suite (.ZIP, .EV3, .HY3, .STD, Templates & Seeding)", () => {
  it("extracts and validates .ev3, .std and .hy3 inside a .zip while preserving ISO-8859-1 tildes/Ñ and ignoring __MACOSX", async () => {
    const zip = new JSZip();
    zip.file("__MACOSX/._MeetEvents.ev3", "corrupt");
    zip.file("MeetEvents.ev3", encodeWindows1252Bytes(REAL_EV3_SAMPLE.replace("Mximo", "Máximo")));
    zip.file("MarcasNacionales.std", encodeWindows1252Bytes(REAL_STD_SAMPLE));

    const { hy3Text } = await exportMeetEntriesZip("JSWIM", {
      meet: { name: "Estadal Ñandú 2026", startDate: "2026-06-15", course: "SCM" },
      teams: [{ code: "JSWIM", name: "Club Natación Ñandú" }],
      athletes: [
        {
          id: "ath-1",
          firstName: "José",
          lastName: "Pérez Ñáñez",
          middleInitial: "C",
          preferredName: "Cheo",
          gender: "M",
          birthDate: "2013-05-14",
          federationId: "V12345678",
          teamCode: "JSWIM",
          lscCode: "LA",
          countryCode: "VEN",
          attachedStatus: "A",
        },
      ],
      entries: [
        {
          athleteId: "ath-1",
          eventNumber: "2",
          distance: 100,
          stroke: 1,
          course: "SCM",
          gender: "M",
          minAge: 12,
          maxAge: 13,
          seedTimeMs: 55400,
          finalTimeMs: null,
          status: "OK",
          place: null,
          round: "F",
          splits: [],
        },
      ],
    });
    zip.file("JSWIM-Entries.hy3", encodeWindows1252Bytes(hy3Text));

    const zipBytes = await zip.generateAsync({ type: "uint8array" });
    const file = new File([zipBytes as BlobPart], "Paquete_Estadal.zip", { type: "application/zip" });
    const inspected = await parseUniversalHytekPackage(file);

    expect(inspected.totalFilesFound).toBe(3);
    expect(inspected.ignoredFiles).toContain("__MACOSX/._MeetEvents.ev3");
    const ev = inspected.entries.find((e) => e.packageKind === "EV3");
    expect(ev?.meet?.course).toBe("SCM");
    expect(ev?.counts.events).toBe(3);
    expect(ev?.ev3Setup?.meet.location).toBe("Polideportivo Máximo Viloria");

    const std = inspected.entries.find((e) => e.packageKind === "STD");
    expect(std?.counts.standards).toBe(2);

    const hy3 = inspected.entries.find((e) => e.packageKind === "HY3");
    expect(hy3?.hy3Data?.checksumErrors).toBe(0);
    expect(hy3?.counts.athletes).toBe(1);
    expect(hy3?.counts.entries).toBe(1);
  });

  it("exports Meet Entries ZIP with SIGLA-Entries-NombreEvento-Fecha.zip naming and G1 splits/relays in Meet Results", async () => {
    expect(buildMeetEntriesZipFilename("JSWIM", "Estadal 2026", "2026-06-15")).toBe(
      "JSWIM-Entries-Estadal_2026-20260615.zip"
    );

    const { zipFile, hy3Text } = await exportMeetResultsZip("JSWIM", {
      meet: { name: "Estadal 2026", startDate: "2026-06-15", course: "LCM" },
      teams: [{ code: "JSWIM", name: "Club JSWIM" }],
      athletes: [
        {
          id: "a1",
          firstName: "Ana",
          lastName: "Mendez",
          middleInitial: null,
          preferredName: null,
          gender: "F",
          birthDate: "2012-03-10",
          federationId: "V998877",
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
          gender: "F",
          minAge: 13,
          maxAge: 14,
          seedTimeMs: 62000,
          finalTimeMs: 60500,
          status: "OK",
          place: 1,
          round: "F",
          splits: [
            { distance: 50, cumulativeMs: 29100 },
            { distance: 100, cumulativeMs: 60500 },
          ],
        },
      ],
    });

    expect(zipFile.name).toBe("JSWIM-Results-Estadal_2026-20260615.zip");
    const lines = hy3Text.split("\r\n").filter(Boolean);
    expect(lines.every((l) => l.length === 130)).toBe(true);
    expect(lines.every((l) => l.slice(128, 130) === computeHy3Checksum(l.slice(0, 128)))).toBe(true);

    const reparsed = parseHy3Complete(hy3Text);
    expect(reparsed.checksumErrors).toBe(0);
    expect(reparsed.entries[0]?.splits).toHaveLength(2);
    expect(reparsed.entries[0]?.finalTimeMs).toBe(60500);

    const tmZip = await exportEventsForTmZip(
      { name: "Estadal 2026", startDate: "2026-06-15", course: "SCM" },
      templateEventsToEv3Items(PRESET_MEET_TEMPLATES[0]!.events)
    );
    expect(tmZip.name).toBe("MM-Events-Estadal_2026-20260615.zip");
  });

  it("handles Module 2 alternating event builder, session timeline, presets, Age-Up eligibility & pyramid seeding", () => {
    const batch = buildEventBatch({
      startNumber: 1,
      distance: 100,
      stroke: 1,
      minAge: 12,
      maxAge: 13,
      genderMode: "alternate_FM",
      roundType: "TIMED_FINALS",
      sessionNumber: 1,
      course: "LCM",
    });
    expect(batch.map((e) => [e.eventNumber, e.gender])).toEqual([
      ["1", "F"],
      ["2", "M"],
    ]);

    const tl = calculateSessionTimeline(
      { sessionNumber: 1, title: "Sesión 1", sessionDate: "2026-06-15", startTime: "09:00", intervalSeconds: 15 },
      batch,
      8,
      { "1": 16, "2": 8 }
    );
    expect(tl.startClock).toBe("09:00");
    expect(tl.totalHeats).toBe(3);

    const cloned = cloneTemplateToMeetConfig(PRESET_MEET_TEMPLATES[0]!, {
      name: "Estadal Miranda",
      startDate: "2026-07-10",
    });
    expect(cloned.setup.ageUpDate).toBe("2026-12-31");

    expect(
      isSwimmerEligibleForTemplateEvent(
        { birthDate: "2013-02-01", gender: "F" },
        batch[0]!,
        "2026-12-31"
      )
    ).toBe(true);

    const seeded = seedTemplateEvent(
      Array.from({ length: 8 }, (_, i) => ({
        id: `s-${i}`,
        name: `Swimmer ${i}`,
        clubCode: "JSWIM",
        seedTimeMs: 55000 + i * 500,
      })),
      8,
      "timed"
    );
    // Carril 4 debe tener el tiempo más rápido (55000ms) en piscina de 8 carriles
    expect(seeded.find((r) => r.seedTimeMs === 55000)?.lane).toBe(4);
  });

  it("parses EV3 and STD raw text accurately", () => {
    const ev = parseEv3Text(REAL_EV3_SAMPLE);
    expect(ev.events).toHaveLength(3);
    expect(ev.events[2]?.isRelay).toBe(true);
    const std = parseStdText(REAL_STD_SAMPLE);
    expect(std.standards).toHaveLength(2);
    expect(std.standards[0]?.minTimeMs).toBe(65500);
  });
});

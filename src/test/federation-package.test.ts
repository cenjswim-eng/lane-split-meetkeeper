import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildClubRosterHy3 } from "@/lib/hytek/club-roster-export";
import { generateHy3File } from "@/lib/hytek/hy3Generator";
import { buildHy3Line } from "@/lib/hytek/export-preflight";
import { federationFileBase, federationPreflight, packageFederationZip } from "@/lib/hytek/federation-package";
import { fileToArrayBuffer } from "@/lib/file-delivery";

const club = { code: "JSWIM", name: "Club Jóvenes Nadadores", short_name: "Jóvenes" };
const jose = { first_name: "José", last_name: "Peñalver", gender: "M", birth_date: "2010-05-15" };
const ana = { first_name: "Ana", last_name: "Núñez", gender: "F", birth_date: "2012-10-20" };
const roster = () => buildClubRosterHy3(club, [jose, ana], { fileDate: new Date("2027-01-15T00:00:00Z"), year: 2027 });

describe("paquete .zip para federación", () => {
  it("nombra el archivo sin espacios ni tildes", () => {
    expect(federationFileBase("Entries", "jswim", "2027-01-15")).toBe("Entries_JSWIM_20270115");
    expect(federationFileBase("Roster", "J Ñ-1", "2027-01-15")).toBe("Roster_JN1_20270115");
  });

  it("marca la nómina con el tipo 03 (Team Roster) y las inscripciones con 02", () => {
    expect(roster().slice(0, 15)).toBe("A103Team Roster");
    const entries = generateHy3File(
      { name: "Copa", location: "Caracas", startDate: "2027-01-15", endDate: "2027-01-16", ageUpDate: "2027-12-31", course: "L", teamCode: "JSWIM", teamName: "Club" },
      [{ eventNumber: 1, distance: 50, stroke: "A", gender: "M", minAge: 0, maxAge: 109, seedTimeMs: 30120, seedCourse: "L", athlete: { id: "1", firstName: "José", lastName: "Peñalver", gender: "M", birthDate: "2010-05-15" } }],
    );
    expect(entries.slice(0, 16)).toBe("A102Meet Entries");
  });

  it("verde: cuenta atletas y deja pasar una nómina válida", () => {
    const summary = federationPreflight({ kind: "Roster", teamCode: "JSWIM", athletes: [jose, ana], hy3: roster() });
    expect(summary).toMatchObject({ ready: true, athletes: 2, individualEntries: 0, relays: 0, problems: [] });
  });

  it("cuenta pruebas individuales y relevos del archivo", () => {
    const text = roster() + buildHy3Line("E1M    1PENALMM    50A  0109              1   30.12L") + "\r\n" + buildHy3Line("F1JSWIMA    XX   200A  0109              2  120.00L") + "\r\n";
    const summary = federationPreflight({ kind: "Entries", teamCode: "JSWIM", athletes: [jose, ana], hy3: text });
    expect(summary.individualEntries).toBe(1);
    expect(summary.relays).toBe(1);
  });

  it("rojo: nombra al atleta y el dato que falta, y el club sin código", () => {
    const summary = federationPreflight({
      kind: "Roster",
      teamCode: "JS WIM",
      athletes: [jose, { first_name: "Luis", last_name: "Rojas", gender: "", birth_date: "2010-02-30" }],
      generationError: "falló",
    });
    expect(summary.ready).toBe(false);
    expect(summary.problems).toContain("Rojas, Luis: falta sexo (M o F), fecha de nacimiento válida.");
    expect(summary.problems.some((p) => p.startsWith("Club: el código"))).toBe(true);
  });

  it("rojo: línea con longitud o checksum inválido, o con 'undefined'", () => {
    const lines = roster().split("\r\n");
    const broken = [lines[0], lines[1]?.slice(0, 129), ...lines.slice(2)].join("\r\n");
    expect(federationPreflight({ kind: "Roster", teamCode: "JSWIM", athletes: [jose, ana], hy3: broken }).problems[0]).toMatch(/línea 2: mide 129/);
    const bad = roster().replace("PENALVER ", "undefined");
    const found = federationPreflight({ kind: "Roster", teamCode: "JSWIM", athletes: [jose, ana], hy3: bad }).problems.join(" ");
    expect(found).toMatch(/undefined/);
    expect(found).toMatch(/checksum/);
  });

  it("el .zip lleva un solo .hy3 en la raíz, con el mismo nombre", async () => {
    const file = await packageFederationZip("Roster", "JSWIM", "2027-01-15", roster());
    expect(file.name).toBe("Roster_JSWIM_20270115.zip");
    expect(file.type).toBe("application/zip");
    const zip = await JSZip.loadAsync(await fileToArrayBuffer(file));
    expect(Object.keys(zip.files)).toEqual(["Roster_JSWIM_20270115.hy3"]);
    const text = await zip.file("Roster_JSWIM_20270115.hy3")!.async("string");
    expect(text.startsWith("\uFEFF")).toBe(false);
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.split("\r\n").filter(Boolean).every((l) => l.length === 130)).toBe(true);
    expect(/[^\x20-\x7e\r\n]/.test(text)).toBe(false);
  });
});

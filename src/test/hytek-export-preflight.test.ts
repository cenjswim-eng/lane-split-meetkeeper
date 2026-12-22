import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import {
  HyTekExportError,
  buildHy3Line,
  calculateHyTekChecksum,
  sanitizeHyTekFilename,
  sanitizeHyTekText,
  validateHyTekExport,
} from "@/lib/hytek/export-preflight";
import { inspectHyTekZip, packageHyTekZip, verifyHyTekDeliverable } from "@/lib/hytek/export-zip";
import { generateHy3File, generateHy3FromSchema0050, appendHy3Checksum } from "@/lib/hytek/hy3Generator";
import { exportMeetEntriesToHyTekZip } from "@/lib/hytek/zipExporter";
import { buildRunHy3, officialRunFile } from "@/lib/hytek/run-results-export";
import { buildClubRosterHy3, buildClubRosterSdif, exportClubRosterFile } from "@/lib/hytek/club-roster-export";
import { buildSd3 } from "@/lib/hytek/sdif";
import { calculateHy3Checksum, exportToHy3, exportToSd3 } from "@/lib/swim-io/exporters";
import { computeHy3Checksum } from "@/lib/hytek-bridge/hytek-core";
import { downloadFile, fileToArrayBuffer, zipExport } from "@/lib/file-delivery";

const athlete = { id: "1", firstName: "José María 🏊", lastName: "Peñalver Ñáñez-Gutiérrez Larguísimo", gender: "M" as const, birthDate: "2012-03-04", federationId: "V-12.345" };
const meet = { name: "Copa Pasión Acuática “2026”", location: "Mérida", startDate: "2026-11-15", endDate: "2026-11-16", ageUpDate: "2026-12-31", course: "L" as const, teamCode: "jswim", teamName: "Club Ñandú" };
const entry = { eventNumber: 1, distance: 100, stroke: "A" as const, gender: "M" as const, minAge: 13, maxAge: 14, seedTimeMs: 62450, seedCourse: "L" as const, athlete };
const validHy3 = () => generateHy3File(meet, [entry]);
const bytesOf = async (blob: Blob) => new Uint8Array(await fileToArrayBuffer(blob));

const row = {
  athlete: { first_name: "José María", last_name: "Peñalver Ñáñez-Gutiérrez Larguísimo", birth_date: "2012-03-04", gender: "M", federation_id: "V12", team_code: "CLUB" },
  event: { event_number: "1", distance: 100, stroke: 1, gender: "M", min_age: 13, max_age: 14 },
  seed_time_ms: 62450, final_time_ms: 61000, is_dq: false, place: 1, aqua_points: null, course: "LCM", round: "F",
  splits: [{ split_distance: 50, cumulative_time_ms: 30000 }],
};
const dbMeet = { name: "Copa Pasión Acuática Internacional de Natación Venezuela 2026", location: "Mérida", start_date: "2026-11-15", end_date: null, course: "LCM" };
const club = { code: "CLUB", name: "Club Ñandú" };

describe("sanitización Hy-Tek", () => {
  it("reemplaza tildes y letras latinas y elimina emojis y símbolos", () => {
    expect(sanitizeHyTekText("ÁÉÍÓÚ Ñ Ü áéíóú ñ ü")).toBe("AEIOU N U aeiou n u");
    expect(sanitizeHyTekText("Peñalver 🏊‍♂️\t\r\nGüiria “A”")).toBe('Penalver Guiria "A"');
    expect(sanitizeHyTekText(undefined)).toBe("");
    expect(sanitizeHyTekText(null)).toBe("");
    expect(sanitizeHyTekText(Number.NaN)).toBe("");
    expect(sanitizeHyTekText("Pérez, José", { stripCommas: true, uppercase: true, maxLength: 8 })).toBe("PEREZ JO");
  });
  it("deja nombres de archivo solo con letras, números, guiones y guiones bajos", () => {
    expect(sanitizeHyTekFilename("carpeta/Copa Natación (2026) #1.HY3")).toBe("Copa_Natacion_2026_1.hy3");
    expect(sanitizeHyTekFilename("JSWIM-Entries-Copa-20261115.zip")).toBe("JSWIM-Entries-Copa-20261115.zip");
    expect(sanitizeHyTekFilename("🏊.sd3")).toBe("Export.sd3");
  });
});

describe("checksum HY3", () => {
  it("sigue el algoritmo oficial: pares x1, impares x2, /21, +205, dos dígitos invertidos", () => {
    const line = "A1".padEnd(128, " ");
    let sum = 0;
    for (let i = 0; i < 128; i++) sum += line.charCodeAt(i) * (i % 2 === 0 ? 1 : 2);
    const digits = String(Math.floor(sum / 21) + 205).slice(-2);
    expect(calculateHyTekChecksum(line)).toBe(`${digits[1]}${digits[0]}`);
    expect(buildHy3Line("A1")).toHaveLength(130);
  });
  it("coincide en todos los generadores de la app", () => {
    for (const sample of ["A102Meet Entries", "D1M    1Perez               Jose", "E1F    3ABCDE"]) {
      const line = sample.padEnd(128, " ");
      const expected = calculateHyTekChecksum(line);
      expect(calculateHy3Checksum(line)).toBe(expected);
      expect(computeHy3Checksum(line)).toBe(expected);
      expect(appendHy3Checksum(sample).slice(128)).toBe(expected);
    }
  });
});

describe("validateHyTekExport", () => {
  it("acepta una exportación de prueba completa", () => {
    const result = validateHyTekExport(validHy3());
    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({ valid: true, format: "hy3", lines: 6 });
  });
  it("rechaza archivo vacío y archivo sin A1 o B1", () => {
    expect(validateHyTekExport("").errors[0]?.reason).toContain("vacío");
    const noB1 = validHy3().split("\r\n").filter((l) => !l.startsWith("B1")).join("\r\n");
    expect(validateHyTekExport(noB1).errors.some((e) => e.reason.includes("B1"))).toBe(true);
    const noA1 = validHy3().split("\r\n").slice(1).join("\r\n");
    expect(validateHyTekExport(noA1).errors.some((e) => e.reason.includes("A1"))).toBe(true);
  });
  it("informa el número de línea cuando la longitud no es 130", () => {
    const lines = validHy3().split("\r\n");
    lines[2] = (lines[2] ?? "").slice(0, 120);
    const result = validateHyTekExport(lines.join("\r\n"));
    expect(result.errors).toContainEqual({ line: 3, reason: "mide 120 caracteres y debe medir exactamente 130." });
  });
  it("rechaza BOM, saltos de línea que no son CRLF y última línea sin CRLF", () => {
    expect(validateHyTekExport("\uFEFF" + validHy3()).errors.some((e) => e.reason.includes("BOM"))).toBe(true);
    expect(validateHyTekExport(new Uint8Array([0xef, 0xbb, 0xbf, 65, 49])).errors.some((e) => e.reason.includes("BOM"))).toBe(true);
    expect(validateHyTekExport(validHy3().replaceAll("\r\n", "\n")).valid).toBe(false);
    expect(validateHyTekExport(validHy3().trimEnd()).errors.some((e) => e.reason.includes("CRLF"))).toBe(true);
  });
  it("rechaza caracteres fuera de ASCII imprimible, con línea y columna", () => {
    const lines = validHy3().split("\r\n");
    lines[3] = (lines[3] ?? "").replace("Club N", "Club Ñ");
    const issue = validateHyTekExport(lines.join("\r\n")).errors.find((e) => e.line === 4);
    expect(issue?.reason).toContain("0xD1");
    expect(issue?.reason).toContain("columna 13");
  });
  it('rechaza los textos "undefined", "null" y "NaN"', () => {
    for (const word of ["undefined", "null", "NaN"]) {
      const lines = validHy3().split("\r\n");
      lines[1] = buildHy3Line(`B1${word}`);
      const issue = validateHyTekExport(lines.join("\r\n")).errors.find((e) => e.line === 2);
      expect(issue?.reason).toContain(`"${word}"`);
    }
  });
  it("rechaza un checksum que no coincide", () => {
    const lines = validHy3().split("\r\n");
    lines[4] = (lines[4] ?? "").slice(0, 128) + "ZZ";
    const issue = validateHyTekExport(lines.join("\r\n")).errors.find((e) => e.line === 5);
    expect(issue?.reason).toContain("checksum incorrecto");
  });
  it("exige la jerarquía A1, B1, C1, D1, E1", () => {
    const [a1, b1, b2, c1, d1, e1] = validHy3().split("\r\n");
    expect(validateHyTekExport([a1, c1, b1, b2, d1, e1, ""].join("\r\n")).errors.some((e) => e.reason.includes("antes de los equipos"))).toBe(true);
    expect(validateHyTekExport([a1, b1, b2, c1, e1, ""].join("\r\n")).errors.some((e) => e.reason.includes("sin nadador D1"))).toBe(true);
    expect(validateHyTekExport([a1, b1, b2, d1, e1, ""].join("\r\n")).errors.some((e) => e.reason.includes("sin equipo C1"))).toBe(true);
  });
  it("valida SDIF (.sd3/.cl2) con líneas de 160 caracteres", () => {
    const sd3 = buildSd3(dbMeet, [row], [club], "results");
    expect(validateHyTekExport(sd3, "sd3").errors).toEqual([]);
    expect(validateHyTekExport(sd3.replace(/ \r\n/, "\r\n"), "sd3").errors[0]?.reason).toContain("160");
  });
});

describe("generadores corregidos", () => {
  it("limita el equipo C1 a 5 / 30 caracteres y deja todo en ASCII", () => {
    const c1 = validHy3().split("\r\n").find((l) => l.startsWith("C1")) ?? "";
    expect(c1.slice(2, 7)).toBe("JSWIM");
    expect(c1.slice(7, 37).trim()).toBe("Club Nandu");
  });
  it("se detiene con un mensaje claro en vez de escribir datos vacíos", () => {
    expect(() => generateHy3File({ ...meet, startDate: "" }, [entry])).toThrow(/fecha de inicio/);
    expect(() => generateHy3File(meet, [{ ...entry, athlete: { ...athlete, birthDate: "" } }])).toThrow(/fecha de nacimiento/);
    expect(() => generateHy3File(meet, [{ ...entry, athlete: { ...athlete, gender: undefined as never } }])).toThrow(/sexo/);
    expect(() => generateHy3File({ ...meet, teamCode: "🏊" }, [entry])).toThrow(/código/);
  });
  it("completa fechas y edades opcionales sin escribir undefined ni NaN", () => {
    const text = generateHy3File({ ...meet, endDate: undefined as never, ageUpDate: "" }, [{ ...entry, minAge: undefined as never, maxAge: Number.NaN }]);
    expect(validateHyTekExport(text).errors).toEqual([]);
  });
  it("genera relevos F1/F3 válidos con nombres con tilde", () => {
    const text = generateHy3FromSchema0050({
      meet: { id: "m", club_id: "c", name: "Copa", location: null, start_date: "2026-11-15", end_date: "2026-11-15", age_up_date: "2026-12-31", course: "L" },
      teamCode: "ñand", teamName: "Ñandú",
      events: [{ id: "e", meet_id: "m", event_number: 5, gender: "M", min_age: 13, max_age: 14, distance: 400, stroke: "A", is_relay: true }],
      entries: [], athletesById: { "1": athlete },
      relays: [{ id: "r", meet_id: "m", event_id: "e", team_letter: "á", seed_time_ms: null }],
      relaySwimmers: [{ relay_entry_id: "r", athlete_id: "1", leg_order: 1 }],
    });
    expect(validateHyTekExport(text).errors).toEqual([]);
    expect(text).toContain("F1NAND A");
  });
  it("valida resultados HY3 con nombres largos y con tilde", () => {
    expect(validateHyTekExport(buildRunHy3(dbMeet, [row], [club])).errors).toEqual([]);
    expect(officialRunFile({ ...dbMeet, name: "Copa Natación" }, [row], [club], "hy3").name).toBe("Copa_Natacion_resultados.hy3");
  });
  it("valida inscripciones HY3 y SD3 y plantillas de club", async () => {
    const entryRow = { ...row, final_time_ms: null, splits: [] };
    expect(validateHyTekExport(await bytesOf(exportToHy3(dbMeet, club, [entryRow])), "hy3").errors).toEqual([]);
    expect(validateHyTekExport(await bytesOf(exportToSd3(dbMeet, club, [entryRow])), "sd3").errors).toEqual([]);
    const info = { code: "CLUB", name: "Club Ñandú", short_name: "Ñandú", region_lsc: "LA", head_coach: "José", city: "Mérida", contact_phone: "+58" };
    const roster = [{ id: "1", first_name: "José", last_name: "Peña", gender: "M", birth_date: "2012-03-04", federation_id: "V12", is_active: true }];
    expect(validateHyTekExport(buildClubRosterHy3(info as never, roster as never), "hy3").errors).toEqual([]);
    expect(validateHyTekExport(buildClubRosterSdif(info as never, roster as never), "cl2").errors).toEqual([]);
    const pack = await exportClubRosterFile(info as never, roster as never, "zip");
    expect((await verifyHyTekDeliverable(pack)).checked).toBe(true);
  });
});

describe("empaquetado .zip", () => {
  it("pone un único .hy3 en la raíz, con DEFLATE, tipo application/zip y nombre seguro", async () => {
    const { zipFile, hy3Filename, hy3Content } = await exportMeetEntriesToHyTekZip(meet, [entry]);
    expect(zipFile.type).toBe("application/zip");
    expect(zipFile.name).toMatch(/^[A-Za-z0-9_-]+\.zip$/);
    const bytes = new Uint8Array(await fileToArrayBuffer(zipFile));
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(bytes[8]).toBe(8); // método de compresión DEFLATE
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual([hy3Filename]);
    const inner = await zip.file(hy3Filename)!.async("uint8array");
    expect([...inner.slice(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder("ascii").decode(inner)).toBe(hy3Content);
    expect((await verifyHyTekDeliverable(zipFile)).lines).toBe(6);
  });
  it("no crea el .zip si el archivo interno tiene errores", async () => {
    const broken = new TextEncoder().encode(validHy3().replace("Club Nandu", "Club Ñandu"));
    await expect(packageHyTekZip("JSWIM-Entries.zip", [{ name: "JSWIM-Entries.hy3", data: broken }])).rejects.toBeInstanceOf(HyTekExportError);
    await expect(zipExport(new File(["A1\r\n"], "Entries.hy3"))).rejects.toThrow(/Línea 1: mide 2 caracteres/);
  });
  it("rechaza subcarpetas, archivos ocultos y nombres con espacios o tildes", async () => {
    const zip = new JSZip();
    zip.file("carpeta/Entries.hy3", validHy3());
    zip.file("__MACOSX/._Entries.hy3", "x");
    zip.file(".DS_Store", "x");
    zip.file("Copa Natación.hy3", validHy3());
    const reasons = (await inspectHyTekZip(zip)).errors.map((e) => e.reason).join(" | ");
    expect(reasons).toContain("subcarpeta");
    expect(reasons).toContain("oculto");
    expect(reasons).toContain("solo puede tener letras");
  });
});

describe("descarga", () => {
  it("detiene la descarga de un archivo Hy-Tek inválido y permite la de uno válido", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
    downloadFile(new File(["A1 roto\r\n"], "Entries.hy3"));
    await vi.waitFor(() => expect(document.body.textContent).toBeDefined());
    await new Promise((r) => setTimeout(r, 50));
    expect(click).not.toHaveBeenCalled();
    downloadFile(new File([validHy3()], "Entries.hy3"));
    await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
    click.mockRestore();
  });
});

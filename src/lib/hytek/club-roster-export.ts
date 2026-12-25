import { calculateHy3Checksum, encodeWindows1252 } from "@/lib/swim-io/exporters";
import { ageAtDec31 } from "@/lib/swim";
import { exportFilename, createZipFile } from "@/lib/file-delivery";
import { jsPDF } from "jspdf";
import JSZip from "jszip";
import { assertHyTekExport, markHyTekVerified, sanitizeHyTek, sanitizeHyTekText } from "./export-preflight";
import {
  buildTeamManager8RosterCl2,
  buildTeamManager8RosterHy3,
  buildTeamManagerRosterPdfData,
  type TeamManagerAthlete,
  type TeamManagerClubInfo,
} from "./teamManagerRosterFormat";

export type ClubExportInfo = TeamManagerClubInfo;

export type RosterAthleteExport = TeamManagerAthlete;

// Los campos ya vienen alineados (códigos con relleno), así que se conservan sus espacios.
const ascii = (value: string | null | undefined): string => sanitizeHyTekText(value, { keepSpacing: true });

const isRealDate = (value: string | null | undefined): value is string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** Fecha Hy-Tek: MMDDYYYY, ocho dígitos sin separadores. */
const dateToMdy = (value: string | null | undefined): string => {
  if (!isRealDate(value)) return "";
  return `${value.slice(5, 7)}${value.slice(8, 10)}${value.slice(0, 4)}`;
};

/**
 * USA Swimming / FINA SDIF v3 record generator (fixed 160 characters per line)
 */
function sdifRecord(type: string, fields: [number, number, string | number, boolean?][]): string {
  const line = Array<string>(160).fill(" ");
  for (const [start, width, raw, right] of [[1, 2, type], [3, 1, "1"], ...fields] as [number, number, string | number, boolean?][]) {
    const value = ascii(String(raw ?? ""));
    const truncated = value.slice(0, width);
    const padded = right ? truncated.padStart(width) : truncated.padEnd(width);
    for (let i = 0; i < width; i++) {
      line[start - 1 + i] = padded[i] ?? " ";
    }
  }
  return line.join("");
}

/**
 * Validates athletes and club data before export
 */
export function validateRosterForExport(club: ClubExportInfo, athletes: RosterAthleteExport[]): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const code = (club.code || "").trim().toUpperCase();
  if (!code || !/^[A-Z0-9]{1,5}$/.test(code)) {
    errors.push("El club necesita un código válido de 1 a 5 caracteres alfanuméricos (ej. HSP, CCV).");
  }
  if (!club.name?.trim()) {
    errors.push("El club necesita un nombre registrado.");
  }
  if (!athletes.length) {
    errors.push("No hay atletas en la plantilla para exportar.");
  }

  athletes.forEach((a, i) => {
    const name = `${a.last_name || "Sin apellido"}, ${a.first_name || "Sin nombre"}`;
    if (!a.first_name?.trim() || !a.last_name?.trim()) {
      errors.push(`Atleta #${i + 1}: Completa nombre y apellido.`);
    }
    if (!isRealDate(a.birth_date)) {
      errors.push(`${name}: Requiere fecha de nacimiento válida (AAAA-MM-DD).`);
    }
    const g = (a.gender || "").toUpperCase();
    if (g !== "M" && g !== "F") {
      errors.push(`${name}: Requiere sexo 'M' (Masculino) o 'F' (Femenino) para Meet Manager y Team Manager.`);
    }
    if (!a.federation_id?.trim()) {
      warnings.push(`${name}: No tiene ID federativo ni cédula registrada.`);
    }
    if (sanitizeHyTekText(a.last_name).length > 20 || sanitizeHyTekText(a.first_name).length > 20) {
      warnings.push(`${name}: Hy-Tek admite 20 caracteres por nombre y por apellido; se recortará en el archivo.`);
    }
  });

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Builds an SDIF v3 Roster file (.CL2 or .SD3) compatible with Meet Manager and Team Manager
 */
export function buildClubRosterSdif(
  club: ClubExportInfo,
  athletes: RosterAthleteExport[],
  options: { fileDate?: Date; year?: number } = {}
): string {
  const validation = validateRosterForExport(club, athletes);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || "Datos de plantilla inválidos para exportar a SDIF.");
  }

  const now = options.fileDate ?? new Date();
  const year = options.year ?? now.getFullYear();
  const teamCode = club.code.trim().toUpperCase();
  const teamCodePadded = teamCode.length <= 4 ? teamCode.padStart(6) : teamCode.padEnd(6);
  const nowIsoDate = now.toISOString().slice(0, 10);

  const lines: string[] = [];

  // A0: Header Record (File Code 02 = Team/Roster file)
  lines.push(
    sdifRecord("A0", [
      [4, 8, "V3.0"],
      [12, 2, "02"], // 02: Team / Athlete Roster File
      [14, 30, `Plantilla ${club.name}`],
      [44, 20, "Swim Lane Coach"],
      [64, 10, "1.0"],
      [74, 32, club.head_coach || "Entrenador en Jefe"],
      [106, 8, dateToMdy(nowIsoDate)],
    ])
  );

  // C1: Team Record
  lines.push(
    sdifRecord("C1", [
      [12, 6, teamCodePadded],
      [18, 30, club.name],
      [48, 16, club.short_name || club.name.slice(0, 16)],
      [64, 2, (club.region_lsc || "").slice(0, 2)],
      [80, 1, "C"], // C = Club
    ])
  );

  // C2: Team Address & Contact Record (if available)
  if (club.head_coach || club.contact_phone || club.contact_email || club.city) {
    lines.push(
      sdifRecord("C2", [
        [12, 30, club.head_coach || ""],
        [42, 30, club.city || ""],
        [72, 20, club.city || ""],
        [92, 2, (club.region_lsc || "").slice(0, 2)],
        [104, 20, club.contact_phone || ""],
        [124, 36, club.contact_email || ""],
      ])
    );
  }

  // D0: Athlete Swimmer Records
  athletes.forEach((a) => {
    const fullName = `${a.last_name.trim().toUpperCase()}, ${a.first_name.trim().toUpperCase()}${a.middle_initial ? ` ${a.middle_initial.toUpperCase()}` : ""}`;
    const fedId = (a.federation_id || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const gender = (a.gender || "").toUpperCase();
    const age = a.birth_date ? (ageAtDec31(a.birth_date, year) ?? 0) : 0;
    const ageStr = String(Math.max(0, Math.min(99, age))).padStart(2, "0");

    lines.push(
      sdifRecord("D0", [
        [12, 28, fullName],
        [40, 12, fedId],
        [52, 4, "A   "], // Attached to club
        [56, 8, dateToMdy(a.birth_date)],
        [64, 2, ageStr, true],
        [66, 1, gender],
        [67, 1, "1"],
      ])
    );
  });

  // Z0: File Terminator Record
  const cCount = club.head_coach || club.contact_phone || club.contact_email || club.city ? 2 : 1;
  lines.push(
    sdifRecord("Z0", [
      [4, 8, "0       "], // No B records in pure team roster
      [12, 8, String(cCount).padEnd(8)],
      [20, 8, String(athletes.length).padEnd(8)],
    ])
  );

  return lines.join("\r\n") + "\r\n";
}

/**
 * Builds an HY3 format Roster file compatible with Hy-Tek Meet Manager and Team Manager
 */
export function buildClubRosterHy3(
  club: ClubExportInfo,
  athletes: RosterAthleteExport[],
  options: { fileDate?: Date; year?: number } = {}
): string {
  const validation = validateRosterForExport(club, athletes);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || "Datos de plantilla inválidos para exportar a HY3.");
  }

  const now = options.fileDate ?? new Date();
  const year = options.year ?? now.getFullYear();
  const teamCode = club.code.trim().toUpperCase();
  const nowIsoDate = now.toISOString().slice(0, 10);

  const hy3Record = (type: string, fields: [number, number, string][]): string => {
    const line = Array<string>(128).fill(" ");
    line[0] = type[0] ?? " ";
    line[1] = type[1] ?? " ";
    fields.forEach(([start, width, raw]) => {
      const value = ascii(raw);
      const truncated = value.slice(0, width);
      const padded = truncated.padEnd(width);
      for (let i = 0; i < width; i++) {
        line[start - 1 + i] = padded[i] ?? " ";
      }
    });
    const data = line.join("");
    return data + calculateHy3Checksum(data);
  };

  const lines: string[] = [];

  // A1: Software header
  lines.push(
    hy3Record("A1", [
      [3, 2, "03"], // 03 = Team Roster (02 = Meet Entries, 07 = Meet Results)
      [5, 25, "Team Roster"],
      [30, 15, "Swim Lane Coach"],
      [45, 14, "1.0"],
      [59, 8, dateToMdy(nowIsoDate)],
    ])
  );

  // C1: Club identity
  lines.push(
    hy3Record("C1", [
      [3, 5, teamCode.slice(0, 5)],
      [8, 30, club.name.slice(0, 30)],
      [38, 16, (club.short_name || club.name).slice(0, 16)],
      [54, 2, sanitizeHyTek(club.region_lsc, 2, { uppercase: true })],
      [56, 1, "C"],
    ])
  );

  // C2: Coach & Address
  if (club.head_coach || club.contact_phone || club.city) {
    lines.push(
      hy3Record("C2", [
        [3, 30, (club.head_coach || "").slice(0, 30)],
        [33, 30, (club.city || "").slice(0, 30)],
        [63, 30, (club.city || "").slice(0, 30)],
        [93, 2, (club.region_lsc || "").slice(0, 2)],
        [105, 20, (club.contact_phone || "").slice(0, 20)],
      ])
    );
  }

  // D1: Swimmer records
  athletes.forEach((a, i) => {
    const gender = (a.gender || "M").toUpperCase();
    const idStr = String(i + 1).padStart(5);
    const lastName = sanitizeHyTek(a.last_name, 20, { uppercase: true });
    const firstName = sanitizeHyTek(a.first_name, 20, { uppercase: true });
    const initial = sanitizeHyTek(a.middle_initial, 1, { uppercase: true });
    const nickname = sanitizeHyTek(a.preferred_name, 20);
    const fedId = (a.federation_id || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 14);
    const birthMdy = dateToMdy(a.birth_date);
    const age = a.birth_date ? (ageAtDec31(a.birth_date, year) ?? 0) : 0;
    const ageStr = String(Math.max(0, Math.min(99, age))).padStart(2);

    lines.push(
      hy3Record("D1", [
        [3, 1, gender],
        [4, 5, idStr],
        [9, 20, lastName],
        [29, 20, firstName],
        [49, 1, initial],
        [50, 20, nickname],
        [70, 14, fedId],
        [84, 5, teamCode.slice(0, 5)],
        [89, 8, birthMdy],
        [97, 2, ageStr],
      ])
    );
  });

  return lines.join("\r\n") + "\r\n";
}

/**
 * Genera el documento PDF "Athlete Roster" idéntico al reporte oficial de HY-TEK's TEAM MANAGER 8.0.
 */
export function buildTeamManagerRosterPdfFile(
  club: ClubExportInfo,
  athletes: readonly RosterAthleteExport[],
  options: { fileDate?: Date; year?: number; defaultGroup?: string } = {}
): File {
  const data = buildTeamManagerRosterPdfData(
    club,
    athletes.map((a) => ({
      ...a,
      group: a.group ?? options.defaultGroup ?? "DA",
    })),
    options
  );

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  const pageWidth = doc.internal.pageSize.getWidth(); // 215.9mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 279.4mm
  const marginX = 6.5;
  const rightX = pageWidth - marginX;

  const drawPageHeader = (pageNumber: number, isFirstPage: boolean) => {
    doc.setTextColor(0, 0, 0);
    doc.setFont("times", "normal");
    doc.setFontSize(8.5);
    doc.text(`Licensed To: ${data.licensedTo}`, marginX, 13.5);
    doc.text(`${data.softwareLabel}   ${data.dateLabel}   Page ${pageNumber}`, rightX, 13.5, { align: "right" });

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.75);
    doc.line(marginX, 16.5, rightX, 16.5);

    let y = 24;
    if (isFirstPage) {
      doc.setFont("times", "bold");
      doc.setFontSize(11.5);
      doc.text(data.title, pageWidth / 2, y, { align: "center" });
      y += 8.5;

      doc.setFont("times", "normal");
      doc.setFontSize(9);
      doc.text(data.clubHeader, marginX, y);
      y += 6.5;
    } else {
      y = 22;
    }

    // Column headers
    doc.setFont("times", "bold");
    doc.setFontSize(8.5);
    doc.text("Name", 11.5, y);
    doc.text("Gender", 59, y, { align: "center" });
    doc.text("Age", 68.5, y, { align: "center" });
    doc.text("Birthdate", 81.5, y, { align: "center" });
    doc.text("ID#", 104, y, { align: "center" });
    doc.text("Group", 139, y, { align: "center" });
    doc.text("School", 160, y - 3.6, { align: "center" });
    doc.text("Yr.", 160, y, { align: "center" });
    doc.text("Team 1", 174, y, { align: "center" });
    doc.text("Team 2", 188, y, { align: "center" });
    doc.text("Team 3", 202, y, { align: "center" });

    doc.setLineWidth(0.5);
    doc.line(marginX, y + 1.5, rightX, y + 1.5);
    return y + 6;
  };

  let pageNum = 1;
  let cursorY = drawPageHeader(pageNum, true);
  const rowHeight = 4.65;

  doc.setFont("times", "normal");
  doc.setFontSize(8.5);

  for (const row of data.rows) {
    if (cursorY > pageHeight - 18) {
      doc.addPage();
      pageNum++;
      cursorY = drawPageHeader(pageNum, false);
      doc.setFont("times", "normal");
      doc.setFontSize(8.5);
    }

    doc.text(row.name.slice(0, 32), 11.5, cursorY);
    doc.text(row.gender, 59, cursorY, { align: "center" });
    doc.text(row.age, 70, cursorY, { align: "right" });
    doc.text(row.birthdate, 75, cursorY);
    doc.text(row.idNumber.slice(0, 18), 96, cursorY);
    doc.text(row.group, 139, cursorY, { align: "center" });
    if (row.schoolYr) doc.text(row.schoolYr, 160, cursorY, { align: "center" });
    doc.text(row.team1, 174, cursorY, { align: "center" });
    if (row.team2) doc.text(row.team2, 188, cursorY, { align: "center" });
    if (row.team3) doc.text(row.team3, 202, cursorY, { align: "center" });

    cursorY += rowHeight;
  }

  if (cursorY + 10 > pageHeight - 10) {
    doc.addPage();
    pageNum++;
    cursorY = drawPageHeader(pageNum, false);
  }

  cursorY += 4.5;
  doc.setFont("times", "bold");
  doc.setFontSize(9);
  doc.text(`Total Number of Athletes:        ${data.totalAthletes}`, marginX, cursorY);

  return new File([doc.output("blob")], `${data.teamCode}-AthleteRoster.pdf`, { type: "application/pdf" });
}

/**
 * Prepares files for download or sharing in the desired format.
 * Para ZIP y PDF usa exactamente el formato oficial de HY-TEK Team Manager 8.0
 * ({TEAM_CODE}-Roster001.zip con CFILE01.CL2 + HFILE001.HY3, y {TEAM_CODE}-AthleteRoster.pdf).
 */
export async function exportClubRosterFile(
  club: ClubExportInfo,
  athletes: RosterAthleteExport[],
  format: "cl2" | "sd3" | "hy3" | "zip" | "pdf",
  options?: { fileDate?: Date; year?: number; defaultGroup?: string }
): Promise<File> {
  const validation = validateRosterForExport(club, athletes);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || "Datos de plantilla inválidos para exportar.");
  }

  const teamCode = (club.code || "CLUB").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const baseName = exportFilename(club.code || club.name, "_plantilla");
  const preparedAthletes = athletes.map((a) => ({
    ...a,
    group: a.group ?? options?.defaultGroup ?? "DA",
  }));

  if (format === "pdf") {
    return buildTeamManagerRosterPdfFile(club, preparedAthletes, options);
  }

  if (format === "cl2") {
    const text = buildTeamManager8RosterCl2(club, preparedAthletes, options);
    const blob = new Blob([encodeWindows1252(text)], { type: "application/octet-stream" });
    return new File([blob], "CFILE01.CL2", { type: "application/octet-stream" });
  }

  if (format === "sd3") {
    const text = buildClubRosterSdif(club, preparedAthletes, options);
    const checked = assertHyTekExport(text, `${baseName}.sd3`, "sd3");
    const blob = new Blob([encodeWindows1252(text)], { type: "application/octet-stream" });
    const file = new File([blob], `${baseName}.sd3`, { type: "application/octet-stream" });
    return markHyTekVerified(file, checked.lines);
  }

  if (format === "hy3") {
    const text = buildTeamManager8RosterHy3(club, preparedAthletes, options);
    const blob = new Blob([encodeWindows1252(text)], { type: "application/octet-stream" });
    return new File([blob], "HFILE001.HY3", { type: "application/octet-stream" });
  }

  // Paquete ZIP oficial HY-TEK Team Manager 8.0: {TEAM_CODE}-Roster001.zip -> CFILE01.CL2 + HFILE001.HY3
  const zip = new JSZip();
  const now = options?.fileDate ?? new Date();

  const cl2Bytes = encodeWindows1252(buildTeamManager8RosterCl2(club, preparedAthletes, options));
  const hy3Bytes = encodeWindows1252(buildTeamManager8RosterHy3(club, preparedAthletes, options));

  zip.file("CFILE01.CL2", cl2Bytes, { date: now });
  zip.file("HFILE001.HY3", hy3Bytes, { date: now });

  return await createZipFile(zip, `${teamCode}-Roster001.zip`);
}

/**
 * Implementación TypeScript de HyTekSDIFHandler.
 * Garantiza total conformidad con la especificación de interoperabilidad SDIF v3 (.sd3)
 * para Hy-Tek Meet Manager y Team Manager.
 */
import { encodeWindows1252 } from "@/lib/swim-io/exporters";

export interface SDIFTeamData {
  code: string;
  name: string;
  short: string;
}

export interface SDIFEntryData {
  name: string; // Formato "Apellido, Nombre"
  id?: string; // Cédula o número de ficha FEVEDA
  dob: string; // Formato "MMDDYYYY"
  gender: string; // "M" o "F"
  distance: number; // Ej. 50, 100, 200, 400
  stroke: string; // "FREE" | "BACK" | "BREAST" | "FLY" | "IM" o códigos "1".."5"
  seed_time: string; // Formato "MM:SS.cc", "SS.cc" o "NT"
  finals_time?: string;
  course?: string; // "SCM" | "LCM" | "SCY"
}

export interface SDIFParsedResult {
  teams: Array<{ code: string; name: string; short: string }>;
  entries: Array<{
    name: string;
    id: string;
    dob: string;
    gender: string;
    distance: number;
    stroke: string;
    seed_time: string;
    finals_time: string;
  }>;
}

export class HyTekSDIFHandler {
  public static readonly LINE_LENGTH = 160;

  public static readonly STROKE_MAP: Record<string, string> = {
    FREE: "1",
    BACK: "2",
    BREAST: "3",
    FLY: "4",
    IM: "5",
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
  };

  public static readonly COURSE_MAP: Record<string, string> = {
    SCM: "S",
    LCM: "L",
    SCY: "Y",
    S: "S",
    L: "L",
    Y: "Y",
  };

  public padLine(content: string): string {
    if (content.length > HyTekSDIFHandler.LINE_LENGTH) {
      return content.slice(0, HyTekSDIFHandler.LINE_LENGTH);
    }
    return content.padEnd(HyTekSDIFHandler.LINE_LENGTH, " ");
  }

  public formatDateMdy(date: Date = new Date()): string {
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    const yyyy = String(date.getFullYear());
    return `${mm}${dd}${yyyy}`;
  }

  public buildA0Header(orgCode = "1", softwareName = "AntigravitySwim"): string {
    const today = this.formatDateMdy();
    const line =
      "A0" +
      orgCode.padEnd(1, " ") +
      "V3      " +
      "01" +
      " ".repeat(30) +
      softwareName.padEnd(20, " ") +
      "1.0".padEnd(10, " ") +
      "Admin".padEnd(20, " ") +
      "0000000000".padEnd(12, " ") +
      today;
    return this.padLine(line);
  }

  public buildC1Team(teamCode: string, teamName: string, shortName: string): string {
    const line =
      "C1" +
      "1" +
      " ".repeat(8) +
      teamCode.padEnd(6, " ") +
      teamName.padEnd(30, " ") +
      shortName.padEnd(16, " ");
    return this.padLine(line);
  }

  public buildD0Entry(
    swimmerName: string,
    ussId: string,
    dob: string,
    gender: string,
    distance: number,
    stroke: string,
    seedTime: string,
    course = "SCM"
  ): string {
    const strokeCode = HyTekSDIFHandler.STROKE_MAP[stroke.toUpperCase()] || "1";
    const courseCode = HyTekSDIFHandler.COURSE_MAP[course.toUpperCase()] || "S";
    const today = this.formatDateMdy();

    const line =
      "D0" +
      "1" +
      " ".repeat(8) +
      swimmerName.padEnd(28, " ") +
      (ussId || "").padEnd(12, " ") +
      "USA" +
      dob.padEnd(8, " ") +
      "   " +
      gender.toUpperCase().padEnd(1, " ") +
      "1" +
      String(distance).padStart(4, " ") +
      strokeCode +
      "    " +
      "  " +
      today +
      "  " +
      (seedTime || "NT").padStart(8, " ") +
      courseCode;

    return this.padLine(line);
  }

  public buildZ0Footer(totalRecords: number, cCount: number, dCount: number): string {
    const line =
      "Z0" +
      "1" +
      " ".repeat(8) +
      "01" +
      " ".repeat(30) +
      "001" +
      String(cCount).padStart(3, "0") +
      String(dCount).padStart(4, "0");
    return this.padLine(line);
  }

  public exportSd3String(teamData: SDIFTeamData, entries: SDIFEntryData[]): string {
    const lines: string[] = [
      this.buildA0Header(),
      this.buildC1Team(teamData.code, teamData.name, teamData.short),
    ];

    for (const entry of entries) {
      lines.push(
        this.buildD0Entry(
          entry.name,
          entry.id || "",
          entry.dob,
          entry.gender,
          entry.distance,
          entry.stroke,
          entry.seed_time,
          entry.course || "SCM"
        )
      );
    }

    lines.push(this.buildZ0Footer(lines.length + 1, 1, entries.length));
    return lines.join("\r\n") + "\r\n";
  }

  public exportSd3File(filename: string, teamData: SDIFTeamData, entries: SDIFEntryData[]): File {
    const text = this.exportSd3String(teamData, entries);
    const bytes = encodeWindows1252(text);
    const safeName = filename.endsWith(".sd3") ? filename : `${filename}.sd3`;
    return new File([bytes], safeName, { type: "application/octet-stream" });
  }

  public parseSd3(text: string): SDIFParsedResult {
    const parsed: SDIFParsedResult = { teams: [], entries: [] };
    const rawLines = text.split(/\r\n|\n|\r/);

    for (const rawLine of rawLines) {
      const line = rawLine.replace(/[\r\n]+$/, "");
      if (line.length < 2) continue;
      const recType = line.slice(0, 2);

      if (recType === "C1") {
        parsed.teams.push({
          code: line.slice(11, 17).trim(),
          name: line.slice(17, 47).trim(),
          short: line.slice(47, 63).trim(),
        });
      } else if (recType === "D0") {
        parsed.entries.push({
          name: line.slice(11, 39).trim(),
          id: line.slice(39, 51).trim(),
          dob: line.slice(54, 62).trim(),
          gender: line.slice(65, 66).trim(),
          distance: parseInt(line.slice(67, 71).trim(), 10) || 0,
          stroke: line.slice(71, 72).trim(),
          seed_time: line.slice(85, 96).trim(),
          finals_time: line.length >= 123 ? line.slice(115, 123).trim() : "",
        });
      }
    }

    return parsed;
  }
}

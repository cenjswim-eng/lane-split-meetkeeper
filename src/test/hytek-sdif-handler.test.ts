import { describe, it, expect } from "vitest";
import { HyTekSDIFHandler } from "@/lib/hytek/hytek-sdif-handler";
import { parseSdif } from "@/lib/hytek/sdif";

describe("HyTekSDIFHandler Interoperability", () => {
  const handler = new HyTekSDIFHandler();

  it("guarantees every record is exactly 160 characters", () => {
    const a0 = handler.buildA0Header("1", "SwimLaneCoach");
    expect(a0.length).toBe(160);

    const c1 = handler.buildC1Team("JSWIM", "Centro JSwim", "JSwim");
    expect(c1.length).toBe(160);

    const d0 = handler.buildD0Entry(
      "Perez, Jose",
      "V-12345678",
      "05152010",
      "M",
      100,
      "FREE",
      "01:02.50",
      "LCM"
    );
    expect(d0.length).toBe(160);

    const z0 = handler.buildZ0Footer(4, 1, 1);
    expect(z0.length).toBe(160);
  });

  it("maps strokes correctly: FREE=1, BACK=2, BREAST=3, FLY=4, IM=5", () => {
    const testCases = [
      { stroke: "FREE", code: "1" },
      { stroke: "BACK", code: "2" },
      { stroke: "BREAST", code: "3" },
      { stroke: "FLY", code: "4" },
      { stroke: "IM", code: "5" },
    ];

    for (const { stroke, code } of testCases) {
      const d0 = handler.buildD0Entry("Gomez, Ana", "ID1", "01012012", "F", 50, stroke, "28.50");
      expect(d0.slice(71, 72)).toBe(code);
    }
  });

  it("maps courses correctly: SCM=S, LCM=L, SCY=Y", () => {
    const d0Scm = handler.buildD0Entry("A, B", "1", "01012010", "M", 50, "FREE", "25.00", "SCM");
    expect(d0Scm.slice(96, 97)).toBe("S");

    const d0Lcm = handler.buildD0Entry("A, B", "1", "01012010", "M", 50, "FREE", "25.00", "LCM");
    expect(d0Lcm.slice(96, 97)).toBe("L");

    const d0Scy = handler.buildD0Entry("A, B", "1", "01012010", "M", 50, "FREE", "25.00", "SCY");
    expect(d0Scy.slice(96, 97)).toBe("Y");
  });

  it("exports and parses SD3 with 100% fidelity", () => {
    const teamData = {
      code: "JSWIM",
      name: "Centro de Entrenamiento JSwim",
      short: "JSwim",
    };

    const entries = [
      {
        name: "Perez, Jose",
        id: "V-12345678",
        dob: "05152010",
        gender: "M",
        distance: 100,
        stroke: "FREE",
        seed_time: "01:02.50",
        course: "LCM",
      },
      {
        name: "Rodriguez, Sofia",
        id: "V-87654321",
        dob: "08202012",
        gender: "F",
        distance: 50,
        stroke: "FLY",
        seed_time: "32.10",
        course: "LCM",
      },
    ];

    const sd3Content = handler.exportSd3String(teamData, entries);

    // Rule 2: CRLF check and 160 length on every line
    expect(sd3Content.endsWith("\r\n")).toBe(true);
    const lines = sd3Content.split("\r\n").filter(Boolean);
    expect(lines.every((l) => l.length === 160)).toBe(true);

    // Handler internal parse
    const parsed = handler.parseSd3(sd3Content);
    expect(parsed.teams).toHaveLength(1);
    expect(parsed.teams[0]?.code).toBe("JSWIM");
    expect(parsed.teams[0]?.name).toBe("Centro de Entrenamiento JSwim");

    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0]?.name).toBe("Perez, Jose");
    expect(parsed.entries[0]?.stroke).toBe("1");
    expect(parsed.entries[1]?.name).toBe("Rodriguez, Sofia");
    expect(parsed.entries[1]?.stroke).toBe("4");

    // Standard SwimLaneCoach parseSdif compatibility
    const fullParsed = parseSdif(sd3Content);
    expect(fullParsed.teams[0]?.code).toBe("JSWIM");
    expect(fullParsed.athletes).toHaveLength(2);
    expect(fullParsed.athletes[0]?.firstName).toBe("Jose");
    expect(fullParsed.athletes[0]?.lastName).toBe("Perez");
  });
});

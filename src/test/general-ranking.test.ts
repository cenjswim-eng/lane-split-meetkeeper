import { describe, expect, it } from "vitest";
import { rankingAssociation, rankingRowsFromParsed } from "../lib/general-ranking";
import type { ParsedFile } from "../lib/hytek/types";

const result = (athleteKey: string, finalMs: number | null, extra: Partial<ParsedFile["results"][number]> = {}): ParsedFile["results"][number] => ({
  athleteKey, eventNumber: "1", distance: 50, stroke: 1, gender: "F", minAge: null, maxAge: null, seedMs: null, finalMs, course: "LCM", place: null, isDq: false, round: "F", splits: [], ...extra,
});
const parsed: ParsedFile = {
  format: "HY3",
  meet: { name: "Pasión Acuática 2026", location: null, startDate: "2026-05-10", endDate: "2026-05-12", course: "LCM" },
  teams: [{ code: "JSWIM", name: "JSWIM" }, { code: "XYZ", name: "Club Desconocido" }, { code: "MIR", name: "Miranda" }],
  athletes: [
    { key: "a", tmId: null, federationId: null, firstName: "Ana", lastName: "Peñalver", birthDate: "2013-03-02", gender: "F", teamCode: "JSWIM" },
    { key: "b", tmId: null, federationId: null, firstName: "Bea", lastName: "Rojas", birthDate: null, gender: "F", teamCode: "XYZ" },
    { key: "c", tmId: null, federationId: null, firstName: "Cruz", lastName: "Mata", birthDate: "2012-01-01", gender: "M", teamCode: "MIR" },
  ],
  results: [result("a", 31250), result("a", 30990), result("b", 33000), result("b", null), result("c", 29000, { isDq: true }), result("c", 65000, { distance: 100, gender: "M" }), result("c", 120000, { stroke: 6 })],
  warnings: [],
};
const catalog = [{ hytek_code: "JSWIM", entity_type: "club", entity_name: "JSWIM", asociacion_name: "ADAEL", estado_name: "Lara" }];

describe("ranking general", () => {
  it("guarda a todos los nadadores del torneo con su mejor marca por prueba y ronda", () => {
    const rows = rankingRowsFromParsed(parsed, catalog);
    expect(rows).toHaveLength(3);
    const ana = rows.find((r) => r.last_name === "Peñalver");
    expect(ana).toMatchObject({ time_ms: 30990, season_year: 2026, birth_year: 2013, team_code: "JSWIM", association: "ADAEL", swimmer_key: "PENALVER|ANA|F" });
  });
  it("omite descalificados, nados sin tiempo y relevos", () => {
    const rows = rankingRowsFromParsed(parsed, catalog);
    expect(rows.filter((r) => r.last_name === "Mata").map((r) => r.distance)).toEqual([100]);
    expect(rows.every((r) => r.stroke <= 5 && r.time_ms > 0)).toBe(true);
  });
  it("no inventa asociación ni edad cuando no constan", () => {
    const bea = rankingRowsFromParsed(parsed, catalog).find((r) => r.last_name === "Rojas");
    expect(bea).toMatchObject({ association: null, birth_year: null });
  });
  it("reconoce asociaciones por código, por estado y por el catálogo de la cuenta", () => {
    expect(rankingAssociation({ code: "ADAEM" })).toBe("ADAEM");
    expect(rankingAssociation({ code: "MIR", name: "Miranda" })).toBe("ADAEM");
    expect(rankingAssociation({ code: "CAR", name: "CAR", lsc: "ADAEL" })).toBe("ADAC");
    expect(rankingAssociation({ code: "XYZ", lsc: "ADAEL" })).toBeNull();
    expect(rankingAssociation({ code: "JSWIM" }, catalog)).toBe("ADAEL");
    expect(rankingAssociation({ code: "XYZ", name: "Club Desconocido" })).toBeNull();
  });
  it("no guarda nada sin fecha de torneo", () => {
    expect(rankingRowsFromParsed({ ...parsed, meet: { ...parsed.meet, startDate: null } })).toEqual([]);
  });
});

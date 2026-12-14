import { describe, it, expect } from "vitest";
import {
  buildRepresentationExportRows,
  extractAvailableEntities,
  filterResultsByRepresentation,
  preserveMasterClubOnDedup,
  REPRESENTATION_EXPORT_HEADERS,
  resolveResultRepresentation,
  type RepresentationAthleteLike,
  type RepresentationResultLike,
} from "../lib/hytek/representationFilter";

describe("Filtros y Representación Deportiva (Club / Asociación / Estado)", () => {
  it("mantiene el club base cuando el atleta compite por Asociación o Estado", () => {
    const preserved = preserveMasterClubOnDedup(
      { club_id: "c1", club_name: "J Swim Club Lara", team_code: "JSWIM", asociacion_name: null as string | null, estado_name: null as string | null },
      { club_id: null, club_name: null, team_code: "LAR", asociacion_name: "ADAEL", estado_name: "Lara" },
      "estado"
    );
    expect(preserved.club_id).toBe("c1");
    expect(preserved.club_name).toBe("J Swim Club Lara");
    expect(preserved.estado_name).toBe("Lara");
  });

  it("resuelve representación por defecto y filtra por Club incluyendo o excluyendo Estado/Asociación", () => {
    const athletes: RepresentationAthleteLike[] = [
      {
        id: "a1",
        first_name: "Valeria",
        last_name: "Mendoza",
        birth_date: "2010-05-14",
        gender: "F",
        club_id: "c1",
        club_name: "J Swim Club Lara",
        asociacion_name: "ADAEL",
        estado_name: "Lara",
        team_code: "JSWIM",
      },
    ];
    const results: RepresentationResultLike[] = [
      {
        id: "r1",
        athlete_id: "a1",
        origin_team: "JSWIM",
        final_time_ms: 28000,
        aqua_points: 610,
        events: { distance: 50, stroke: 1 },
      },
      {
        id: "r2",
        athlete_id: "a1",
        representation_type: "estado",
        representation_code: "LAR",
        representation_name: "Lara",
        final_time_ms: 60500,
        aqua_points: 655,
        events: { distance: 100, stroke: 1 },
      },
    ];

    expect(resolveResultRepresentation("ADAEL", "ADAEL", "asociacion").representation_type).toBe("asociacion");
    expect(extractAvailableEntities(results, athletes, "estado").some((e) => e.name === "Lara")).toBe(true);

    const onlyClub = filterResultsByRepresentation(results, athletes, {
      level: "club",
      entityValue: "JSWIM",
      includeStateAndAssociationForClub: false,
    });
    expect(onlyClub.map((r) => r.id)).toEqual(["r1"]);

    const withState = filterResultsByRepresentation(results, athletes, {
      level: "club",
      entityValue: "JSWIM",
      includeStateAndAssociationForClub: true,
    });
    expect(withState.map((r) => r.id)).toEqual(["r1", "r2"]);

    const exportRows = buildRepresentationExportRows(withState, athletes);
    expect([...REPRESENTATION_EXPORT_HEADERS]).toEqual([
      "Atleta",
      "Categoría",
      "Prueba",
      "Tiempo",
      "Puntos AQUA",
      "Representó a (Evento)",
      "Club Base",
    ]);
    expect(exportRows[1]?.baseClubName).toBe("J Swim Club Lara");
    expect(exportRows[1]?.representedLabel).toContain("Lara");
  });
});

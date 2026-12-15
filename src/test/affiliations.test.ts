import { describe, expect, it } from "vitest";
import { classifyTeamCode, groupEntities, hierarchyFor, type CatalogRow } from "../lib/affiliations";
import { resolveResultRepresentation } from "../lib/hytek/representationFilter";

const catalog: CatalogRow[] = [
  { id: "1", hytek_code: "JSWIM", entity_type: "club", entity_name: "Centro de Entrenamiento JSWIM", club_id: "c1", asociacion_name: "ADAEL", estado_name: "Lara" },
  { id: "2", hytek_code: "JSW", entity_type: "club", entity_name: "Centro de Entrenamiento JSWIM", club_id: "c1" },
  { id: "3", hytek_code: "ADAEL", entity_type: "asociacion", entity_name: "ADAEL", estado_name: "Lara", is_global: true },
  { id: "4", hytek_code: "LAR", entity_type: "estado", entity_name: "Lara", is_global: true },
  { id: "5", hytek_code: "LARA", entity_type: "estado", entity_name: "Lara", is_global: true },
];
const athlete = { clubId: "c1", clubCode: "JSWIM", clubName: "Centro de Entrenamiento JSWIM", asociacion: "ADAEL", estado: "Lara" };

describe("clasificación Club / Asociación / Estado", () => {
  it("agrupa los códigos alternos como una sola entidad", () => {
    const entities = groupEntities(catalog);
    expect(entities).toHaveLength(3);
    expect(entities.find((e) => e.type === "club")?.codes).toEqual(["JSWIM", "JSW"]);
    expect(entities.find((e) => e.type === "estado")?.codes).toEqual(["LAR", "LARA"]);
  });

  it("al elegir el club completa su asociación y su estado", () => {
    expect(hierarchyFor("club", { clubId: "c1" }, catalog)).toEqual({ asociacion: "ADAEL", estado: "Lara" });
    expect(hierarchyFor("asociacion", { name: "adael" }, catalog)).toEqual({ asociacion: "ADAEL", estado: "Lara" });
    expect(hierarchyFor("club", { clubId: "otro" }, catalog)).toEqual({ asociacion: null, estado: null });
  });

  it("identifica con qué entidad del atleta compitió según el código del archivo", () => {
    expect(classifyTeamCode("JSW", athlete, catalog)).toBe("club");
    expect(classifyTeamCode("adael", athlete, catalog)).toBe("asociacion");
    expect(classifyTeamCode("LARA", athlete, catalog)).toBe("estado");
    expect(classifyTeamCode("HOCAL", athlete, catalog)).toBe("other");
    expect(classifyTeamCode("", athlete, catalog)).toBeNull();
  });

  it("un código catalogado decide el nivel aunque la importación se marque por club", () => {
    expect(resolveResultRepresentation("ADAEL", "", "club", catalog).representation_type).toBe("asociacion");
    expect(resolveResultRepresentation("LARA", "", "club", catalog).representation_type).toBe("estado");
    expect(resolveResultRepresentation("JSW", "", "estado", catalog).representation_type).toBe("club");
  });
});

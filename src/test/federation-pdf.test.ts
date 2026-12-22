import { describe, expect, it } from "vitest";
import { fileToArrayBuffer } from "@/lib/file-delivery";
import { federationDate, federationEntryRows, federationPdfCopy, federationRosterRows } from "@/lib/hytek/federation-pdf";

const jose = { first_name: "José", last_name: "Peñalver", gender: "M", birth_date: "2010-05-15", federation_id: "V123" };
const ana = { first_name: "Ana", last_name: "Núñez", gender: "F", birth_date: "2012-10-20" };

describe("copia PDF del .zip de federación", () => {
  it("escribe el nacimiento como día/mes/año", () => {
    expect(federationDate("2010-05-15")).toBe("15/05/2010");
    expect(federationDate(null)).toBe("—");
  });

  it("lista la nómina por apellido con la edad al 31 de diciembre", () => {
    expect(federationRosterRows([jose, ana], 2027)).toEqual([
      ["1", "Núñez", "Ana", "F", "20/10/2012", "15", "—"],
      ["2", "Peñalver", "José", "M", "15/05/2010", "17", "V123"],
    ]);
  });

  it("ordena las inscripciones por atleta y número de prueba", () => {
    const rows = federationEntryRows([
      { ...jose, eventNumber: 12, eventName: "100 Libre", seed: "1:02.30" },
      { ...jose, eventNumber: 3, eventName: "50 Libre", seed: "" },
      { ...ana, eventNumber: 7, eventName: "50 Espalda", seed: "38.10" },
    ]);
    expect(rows.map((r) => [r[1], r[4], r[6]])).toEqual([
      ["Núñez, Ana", "7", "38.10"],
      ["Peñalver, José", "3", "NT"],
      ["Peñalver, José", "12", "1:02.30"],
    ]);
  });

  it("crea un PDF con el mismo nombre base que el .zip", async () => {
    const file = federationPdfCopy({ kind: "Roster", base: "Roster_JSWIM_20270115", clubName: "Club Jóvenes", clubCode: "JSWIM", athletes: [jose, ana], year: 2027 });
    expect(file.name).toBe("Roster_JSWIM_20270115.pdf");
    expect(file.type).toBe("application/pdf");
    const head = new TextDecoder().decode(new Uint8Array(await fileToArrayBuffer(file)).slice(0, 5));
    expect(head).toBe("%PDF-");
  });
});

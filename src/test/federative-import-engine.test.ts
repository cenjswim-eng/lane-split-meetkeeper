import { describe, expect, it } from "vitest";
import {
  normalizeDisplayText,
  normalizeComparableText,
  parseStrictDateToIso,
  resolveClubHierarchy,
  runFederativeImportEngine,
  filterHierarchicalResults,
  getConsolidatedAthleteProfile,
  type FederatedAthleteRecord,
  type FederatedResultRecord,
} from "../lib/hytek-bridge/federative-import-engine.ts";

describe("Motor de Importación Federativa y Anti-Duplicados", () => {
  it("normaliza texto (Title Case y comparable sin tildes/ñ) y rechaza fechas imposibles", () => {
    expect(normalizeDisplayText("  maría   de  los  ángeles  ")).toBe("María de los Ángeles");
    expect(normalizeComparableText("  Pérez Núñez, María José  ")).toBe("PEREZ NUNEZ MARIA JOSE");

    expect(parseStrictDateToIso("14/05/2010")).toBe("2010-05-14");
    expect(parseStrictDateToIso("05-14-2010")).toBe("2010-05-14");
    expect(parseStrictDateToIso("05142010")).toBe("2010-05-14");
    expect(parseStrictDateToIso(40312)).toBe("2010-05-14"); // Serial Excel para 2010-05-14
    expect(parseStrictDateToIso("2010-05-14T18:30:00Z")).toBe("2010-05-14");
    expect(parseStrictDateToIso("2025-02-29")).toBeNull(); // 2025 no es bisiesto
    expect(parseStrictDateToIso("2024-02-29")).toBe("2024-02-29"); // 2024 sí es bisiesto
    expect(parseStrictDateToIso("31/02/2026")).toBeNull();
  });

  it("resuelve jerarquía federativa y marca clubes desconocidos como pendiente_de_asignacion", () => {
    const known = resolveClubHierarchy("JSWIM", "Centro Acuático JSwim");
    expect(known.isNewPending).toBe(false);
    expect(known.club).toMatchObject({
      code: "JSWIM",
      association_code: "ADAEL",
      state_name: "Lara",
      federation_code: "FEVEDA",
      affiliation_status: "afiliado",
    });

    const unknown = resolveClubHierarchy("NEWCLUB99", "Club Nuevo Futuro");
    expect(unknown.isNewPending).toBe(true);
    expect(unknown.club.affiliation_status).toBe("pendiente_de_asignacion");
  });

  it("aplica cascada anti-duplicados niveles 1-4, protege birth_date y registra cambios de club", () => {
    const existingAthletes: FederatedAthleteRecord[] = [
      {
        id: "ath-1",
        federation_id_number: "V-20123456",
        federation_id: "FEVEDA",
        first_name: "Juan Carlos",
        last_name: "Pérez Gómez",
        normalized_full_name: "JUAN CARLOS PEREZ GOMEZ",
        birth_date: "2010-05-14",
        gender: "M",
        current_club_id: "club-jswim",
        current_club_code: "JSWIM",
        last_meet_date: "2026-03-01",
        club_history: [
          {
            club_id: "club-jswim",
            club_code: "JSWIM",
            club_name: "Centro Acuático JSwim",
            from_date: "2026-03-01",
            to_date: null,
            reason: "registro_inicial",
          },
        ],
      },
      {
        id: "ath-2",
        federation_id_number: null,
        federation_id: "FEVEDA",
        first_name: "María Valentina",
        last_name: "Rodríguez Silva",
        normalized_full_name: "MARIA VALENTINA RODRIGUEZ SILVA",
        birth_date: "2011-08-22",
        gender: "F",
        current_club_id: "club-hocal",
        current_club_code: "HOCAL",
        last_meet_date: "2026-03-01",
        club_history: [
          {
            club_id: "club-hocal",
            club_code: "HOCAL",
            club_name: "Hogar Canario Larense",
            from_date: "2026-03-01",
            to_date: null,
            reason: "registro_inicial",
          },
        ],
      },
    ];

    const report = runFederativeImportEngine({
      existingAthletes,
      meetDateOverride: "2026-11-17",
      incomingAthletes: [
        // Nivel 1: Match por ID con diferente fecha -> NO sobrescribe y va a import_conflicts; además cambió de JSWIM a PIBOL
        {
          key: "k1",
          federation_id_number: "V-20123456",
          first_name: "Juan Carlos",
          last_name: "Perez Gomez",
          birth_date: "2010-06-14",
          gender: "M",
          club_code: "PIBOL",
        },
        // Nivel 2: Match flexible (primer nombre + primer apellido + misma fecha) + backfill de federation_id_number
        {
          key: "k2",
          federation_id_number: "FEV-99887",
          first_name: "María",
          last_name: "Rodríguez",
          birth_date: "22/08/2011",
          gender: "F",
          club_code: "HOCAL",
        },
        // Nivel 4: Atleta nuevo con club desconocido (pendiente_de_asignacion)
        {
          key: "k3",
          first_name: "Sofía",
          last_name: "Mendoza",
          birth_date: "10/01/2012",
          gender: "F",
          club_code: "ACUANUEVO",
          club_name: "Club Acuático Nuevo",
        },
      ],
      incomingResults: [
        {
          athleteKey: "k1",
          meet_name: "JDNJ 2026",
          meet_date: "2026-11-17",
          distance: 100,
          stroke: 1,
          course: "LCM",
          round: "F",
          final_time_ms: 54200,
          seed_time_ms: 55000,
          status: "OK",
          place: 1,
        },
      ],
    });

    expect(report.athletesMatchedDuplicatesAvoided).toBe(2);
    expect(report.athletesCreated).toBe(1);
    expect(report.federationIdsBackfilled).toBe(1);
    expect(report.clubTransfersRecorded).toBe(1);

    // Protección estricta de birth_date + cola de conflictos
    const ath1 = report.athletes.find((a) => a.id === "ath-1")!;
    expect(ath1.birth_date).toBe("2010-05-14");
    expect(ath1.current_club_code).toBe("PIBOL");
    expect(ath1.club_history).toHaveLength(2);
    expect(report.conflicts.some((c) => c.conflict_type === "birth_date_mismatch")).toBe(true);
    expect(report.conflicts.some((c) => c.conflict_type === "pending_club_assignment")).toBe(true);

    // Backfill de federation_id_number en ath-2
    const ath2 = report.athletes.find((a) => a.id === "ath-2")!;
    expect(ath2.federation_id_number).toBe("FEV-99887");

    // Historial consolidado bajo 1 único perfil
    const consolidated = getConsolidatedAthleteProfile("ath-1", report.athletes, report.results);
    expect(consolidated?.results[0]?.club_code_at_meet).toBe("PIBOL");
  });

  it("evita duplicar resultados idénticos y actualiza si cambió tiempo o estatus", () => {
    const existingAthletes: FederatedAthleteRecord[] = [
      {
        id: "ath-1",
        federation_id_number: "V-11111",
        federation_id: "FEVEDA",
        first_name: "Ana",
        last_name: "López",
        normalized_full_name: "ANA LOPEZ",
        birth_date: "2010-03-10",
        gender: "F",
        current_club_id: "club-jswim",
        current_club_code: "JSWIM",
        club_history: [],
      },
    ];

    const existingResults: FederatedResultRecord[] = [
      {
        id: "r1",
        athlete_id: "ath-1",
        club_id_at_meet: "club-jswim",
        club_code_at_meet: "JSWIM",
        association_code: "ADAEL",
        state_name: "Lara",
        federation_code: "FEVEDA",
        meet_name: "JDNJ 2026",
        meet_date: "2026-11-17",
        event_code: "100_FREE",
        distance: 100,
        stroke: 1,
        course: "LCM",
        round: "F",
        final_time_ms: 60500,
        seed_time_ms: 61000,
        status: "OK",
        place: 2,
      },
      {
        id: "r2",
        athlete_id: "ath-1",
        club_id_at_meet: "club-jswim",
        club_code_at_meet: "JSWIM",
        association_code: "ADAEL",
        state_name: "Lara",
        federation_code: "FEVEDA",
        meet_name: "JDNJ 2026",
        meet_date: "2026-11-17",
        event_code: "50_FREE",
        distance: 50,
        stroke: 1,
        course: "LCM",
        round: "P",
        final_time_ms: 28100,
        seed_time_ms: 28500,
        status: "OK",
        place: 1,
      },
    ];

    const report = runFederativeImportEngine({
      existingAthletes,
      existingResults,
      meetDateOverride: "2026-11-17",
      incomingAthletes: [
        {
          key: "k1",
          federation_id_number: "V-11111",
          first_name: "Ana",
          last_name: "López",
          birth_date: "2010-03-10",
          club_code: "JSWIM",
        },
      ],
      incomingResults: [
        // Idéntico -> ignorar
        {
          athleteKey: "k1",
          meet_name: "JDNJ 2026",
          meet_date: "2026-11-17",
          distance: 100,
          stroke: 1,
          course: "LCM",
          round: "F",
          final_time_ms: 60500,
          seed_time_ms: 61000,
          status: "OK",
          place: 2,
        },
        // Cambió estatus a DQ -> actualizar y registrar auditoría
        {
          athleteKey: "k1",
          meet_name: "JDNJ 2026",
          meet_date: "2026-11-17",
          distance: 50,
          stroke: 1,
          course: "LCM",
          round: "P",
          final_time_ms: null,
          seed_time_ms: 28500,
          status: "DQ",
          place: null,
        },
      ],
    });

    expect(report.resultsSkippedDuplicate).toBe(1);
    expect(report.resultsUpdated).toBe(1);
    expect(report.resultsAdded).toBe(0);
    expect(report.resultChanges).toHaveLength(1);
    expect(report.resultChanges[0]).toMatchObject({
      event_code: "50_FREE",
      previous_status: "OK",
      new_status: "DQ",
    });

    // Filtro jerárquico por Federación -> Estado -> Asociación -> Club
    const laraResults = filterHierarchicalResults(report.results, {
      federationCode: "FEVEDA",
      stateName: "Lara",
      associationCode: "ADAEL",
      clubCode: "JSWIM",
    });
    expect(laraResults).toHaveLength(2);
  });
});

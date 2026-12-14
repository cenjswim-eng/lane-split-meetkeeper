import assert from "node:assert";
import {
  buildRepresentationExportRows,
  extractAvailableEntities,
  filterResultsByRepresentation,
  getResultEffectiveRepresentation,
  preserveMasterClubOnDedup,
  REPRESENTATION_EXPORT_HEADERS,
  resolveResultRepresentation,
  type EntityMappingRule,
  type RepresentationAthleteLike,
  type RepresentationClubLike,
  type RepresentationResultLike,
} from "../lib/hytek/representationFilter.ts";
import {
  runFederativeImportEngine,
  type FederatedAthleteRecord,
} from "../lib/hytek-bridge/federative-import-engine.ts";

console.log("=== INICIANDO TESTS DE REPRESENTACIÓN (CLUB / ASOCIACIÓN / ESTADO) ===\n");

const customMappings: EntityMappingRule[] = [
  {
    hytek_code: "JSWIM",
    entity_type: "club",
    entity_name: "J Swim Club Lara",
    club_id: "club-jswim",
    club_name: "J Swim Club Lara",
    asociacion_name: "ADAEL",
    estado_name: "Lara",
  },
  {
    hytek_code: "ADAEL",
    entity_type: "asociacion",
    entity_name: "ADAEL",
    asociacion_name: "ADAEL",
    estado_name: "Lara",
  },
  {
    hytek_code: "LAR",
    entity_type: "estado",
    entity_name: "Lara",
    asociacion_name: "ADAEL",
    estado_name: "Lara",
  },
];

// 1. Resolución de entidad al importar según selector
console.log("-> 1. Validando resolveResultRepresentation (Club / Asociación / Estado)...");
const repClub = resolveResultRepresentation("JSWIM", "J Swim Club Lara", "club", customMappings);
assert.strictEqual(repClub.representation_type, "club");
assert.strictEqual(repClub.representation_code, "JSWIM");
assert.strictEqual(repClub.representation_name, "J Swim Club Lara");

const repAssoc = resolveResultRepresentation("ADAEL", "Asociación de Deportes Acuáticos Lara", "asociacion", customMappings);
assert.strictEqual(repAssoc.representation_type, "asociacion");
assert.strictEqual(repAssoc.representation_code, "ADAEL");
assert.strictEqual(repAssoc.resolved_club_id, null);

const repState = resolveResultRepresentation("LAR", "Estado Lara", "estado", customMappings);
assert.strictEqual(repState.representation_type, "estado");
assert.strictEqual(repState.representation_name, "Lara");
assert.strictEqual(repState.representation_code, "LAR");
assert.strictEqual(repState.resolved_club_name, null);

// 2. Regla anti-sobrescritura de Club Base al importar por Asociación/Estado
console.log("-> 2. Validando preserveMasterClubOnDedup y federativeImportEngine...");
const baseAthlete = {
  club_id: "club-jswim",
  club_name: "J Swim Club Lara",
  team_id: "team-jswim",
  team_code: "JSWIM",
  asociacion_name: null as string | null,
  estado_name: null as string | null,
};

const preservedOnState = preserveMasterClubOnDedup(
  baseAthlete,
  {
    club_id: null,
    club_name: null,
    team_code: "LAR",
    asociacion_name: "ADAEL",
    estado_name: "Lara",
  },
  "estado"
);
assert.strictEqual(preservedOnState.club_id, "club-jswim");
assert.strictEqual(preservedOnState.club_name, "J Swim Club Lara");
assert.strictEqual(preservedOnState.team_code, "JSWIM");
assert.strictEqual(preservedOnState.estado_name, "Lara");

const existingFedAth: FederatedAthleteRecord[] = [
  {
    id: "ath-1",
    federation_id_number: "V28123456",
    federation_id: "FEVEDA",
    first_name: "Valeria",
    last_name: "Mendoza",
    normalized_full_name: "VALERIA MENDOZA",
    birth_date: "2010-05-14",
    gender: "F",
    current_club_id: "club-jswim",
    current_club_code: "JSWIM",
    club_history: [
      {
        club_id: "club-jswim",
        club_code: "JSWIM",
        club_name: "J Swim Club Lara",
        from_date: "2024-01-01",
        to_date: null,
        reason: "registro_inicial",
      },
    ],
    last_meet_date: "2026-01-15",
  },
];

const fedStateReport = runFederativeImportEngine({
  existingAthletes: existingFedAth,
  representationType: "estado",
  incomingAthletes: [
    {
      key: "K1",
      first_name: "Valeria",
      last_name: "Mendoza",
      birth_date: "2010-05-14",
      gender: "F",
      federation_id_number: "V28123456",
      club_code: "LARA",
      club_name: "Selección Estado Lara",
    },
  ],
  incomingResults: [
    {
      athleteKey: "K1",
      meet_name: "Campeonato Nacional Juvenil",
      meet_date: "2026-04-10",
      event_code: "100m Libre",
      distance: 100,
      stroke: 1,
      course: "LCM",
      round: "F",
      final_time_ms: 61450,
      seed_time_ms: null,
      status: "OK",
      place: null,
    },
  ],
});

assert.strictEqual(fedStateReport.athletesMatchedDuplicatesAvoided, 1);
assert.strictEqual(fedStateReport.athletesCreated, 0);
assert.strictEqual(fedStateReport.clubTransfersRecorded, 0);
assert.strictEqual(fedStateReport.athletes[0]!.current_club_code, "JSWIM");
assert.strictEqual(fedStateReport.athletes[0]!.current_club_id, "club-jswim");

// 3. Compatibilidad retroactiva ('club' por defecto) + filtros de 3 niveles + checkbox cruce
console.log("-> 3. Validando filtros Club / Asociación / Estado y compatibilidad histórica...");
const clubs: RepresentationClubLike[] = [
  { id: "club-jswim", team_code: "JSWIM", name: "J Swim", full_name: "J Swim Club Lara", region_lsc: "ADAEL", region: "Lara" },
  { id: "club-hocal", team_code: "HOCAL", name: "Hogar Canario", full_name: "Hogar Canario Larense", region_lsc: "ADAEL", region: "Lara" },
  { id: "club-emil", team_code: "EMIL", name: "Emil Friedman", full_name: "Club Emil Friedman", region_lsc: "ADADC", region: "Distrito Capital" },
];

const athletes: RepresentationAthleteLike[] = [
  {
    id: "a1",
    first_name: "Valeria",
    last_name: "Mendoza",
    birth_date: "2010-05-14",
    gender: "F",
    club_id: "club-jswim",
    club_name: "J Swim Club Lara",
    asociacion_name: "ADAEL",
    estado_name: "Lara",
    team_code: "JSWIM",
  },
  {
    id: "a2",
    first_name: "Carlos",
    last_name: "Rojas",
    birth_date: "2009-03-10",
    gender: "M",
    club_id: "club-hocal",
    club_name: "Hogar Canario Larense",
    asociacion_name: "ADAEL",
    estado_name: "Lara",
    team_code: "HOCAL",
  },
  {
    id: "a3",
    first_name: "Sofía",
    last_name: "Díaz",
    birth_date: "2010-07-22",
    gender: "F",
    club_id: "club-emil",
    club_name: "Club Emil Friedman",
    asociacion_name: "ADADC",
    estado_name: "Distrito Capital",
    team_code: "EMIL",
  },
];

const results: RepresentationResultLike[] = [
  // Resultado histórico SIN representation_type explícito -> debe asumir 'club'
  {
    id: "r1",
    athlete_id: "a1",
    origin_team: "JSWIM",
    final_time_ms: 27850,
    aqua_points: 620,
    course: "LCM",
    meets: { id: "m1", name: "Estadal Lara", start_date: "2026-02-10" },
    events: { distance: 50, stroke: 1 },
  },
  // Resultado donde a1 (Club Base JSWIM) compitió representando a ADAEL (Asociación)
  {
    id: "r2",
    athlete_id: "a1",
    representation_type: "asociacion",
    representation_code: "ADAEL",
    representation_name: "ADAEL",
    origin_team: "ADAEL",
    final_time_ms: 60900,
    aqua_points: 650,
    course: "LCM",
    meets: { id: "m2", name: "Copa Feveda", start_date: "2026-03-15" },
    events: { distance: 100, stroke: 1 },
  },
  // Resultado donde a1 (Club Base JSWIM) compitió representando a Estado Lara
  {
    id: "r3",
    athlete_id: "a1",
    representation_type: "estado",
    representation_code: "LAR",
    representation_name: "Lara",
    origin_team: "LAR",
    final_time_ms: 132500,
    aqua_points: 640,
    course: "LCM",
    meets: { id: "m3", name: "Juegos Nacionales", start_date: "2026-05-01" },
    events: { distance: 200, stroke: 1 },
  },
  // Resultado de a2 (HOCAL) nadando por Estado Lara
  {
    id: "r4",
    athlete_id: "a2",
    representation_type: "estado",
    representation_code: "LAR",
    representation_name: "Lara",
    origin_team: "LAR",
    final_time_ms: 25100,
    aqua_points: 660,
    course: "LCM",
    meets: { id: "m3", name: "Juegos Nacionales", start_date: "2026-05-01" },
    events: { distance: 50, stroke: 1 },
  },
  // Resultado de a3 (EMIL, Distrito Capital)
  {
    id: "r5",
    athlete_id: "a3",
    representation_type: "club",
    representation_code: "EMIL",
    representation_name: "Club Emil Friedman",
    origin_team: "EMIL",
    final_time_ms: 28400,
    aqua_points: 590,
    course: "LCM",
    meets: { id: "m3", name: "Juegos Nacionales", start_date: "2026-05-01" },
    events: { distance: 50, stroke: 1 },
  },
];

// Legado r1 debe resolverse como 'club'
const legacyRep = getResultEffectiveRepresentation(results[0]!, athletes[0], clubs, customMappings);
assert.strictEqual(legacyRep.type, "club");
assert.strictEqual(legacyRep.code, "JSWIM");

// Menú dinámico de entidades disponibles por nivel
const clubOptions = extractAvailableEntities(results, athletes, "club", clubs, customMappings);
assert.ok(clubOptions.some((o) => o.code === "JSWIM"));
assert.ok(clubOptions.some((o) => o.code === "EMIL"));
assert.ok(!clubOptions.some((o) => o.code === "ADAEL")); // ADAEL no debe contaminar el nivel Club

const assocOptions = extractAvailableEntities(results, athletes, "asociacion", clubs, customMappings);
assert.ok(assocOptions.some((o) => o.code === "ADAEL"));
assert.ok(assocOptions.some((o) => o.code === "ADADC"));

const stateOptions = extractAvailableEntities(results, athletes, "estado", clubs, customMappings);
assert.ok(stateOptions.some((o) => o.name === "Lara"));
assert.ok(stateOptions.some((o) => o.name === "Distrito Capital"));

// Filtrado por Club JSWIM SIN incluir Asociación/Estado
const onlyJswimClub = filterResultsByRepresentation(results, athletes, {
  level: "club",
  entityValue: "JSWIM",
  includeStateAndAssociationForClub: false,
  clubs,
  mappings: customMappings,
});
assert.deepStrictEqual(onlyJswimClub.map((r) => r.id), ["r1"]);

// Filtrado por Club JSWIM INCLUYENDO resultados donde el atleta compitió por su Estado/Asociación
const jswimWithStateAssoc = filterResultsByRepresentation(results, athletes, {
  level: "club",
  entityValue: "JSWIM",
  includeStateAndAssociationForClub: true,
  clubs,
  mappings: customMappings,
});
assert.deepStrictEqual(jswimWithStateAssoc.map((r) => r.id), ["r1", "r2", "r3"]);

// Filtrado por Asociación ADAEL (a1 y a2)
const byAdael = filterResultsByRepresentation(results, athletes, {
  level: "asociacion",
  entityValue: "ADAEL",
  clubs,
  mappings: customMappings,
});
assert.deepStrictEqual(byAdael.map((r) => r.id), ["r1", "r2", "r3", "r4"]);

// Filtrado por Estado Lara (solo resultados de atletas de Lara = r1..r4)
const byLara = filterResultsByRepresentation(results, athletes, {
  level: "estado",
  entityValue: "Lara",
  clubs,
  mappings: customMappings,
});
assert.deepStrictEqual(byLara.map((r) => r.id), ["r1", "r2", "r3", "r4"]);

// Filtrado por Estado Distrito Capital (= r5)
const byDc = filterResultsByRepresentation(results, athletes, {
  level: "estado",
  entityValue: "Distrito Capital",
  clubs,
  mappings: customMappings,
});
assert.deepStrictEqual(byDc.map((r) => r.id), ["r5"]);

// 4. Columnas de exportación
console.log("-> 4. Validando columnas de exportación respetando filtro activo...");
assert.deepStrictEqual(
  [...REPRESENTATION_EXPORT_HEADERS],
  ["Atleta", "Categoría", "Prueba", "Tiempo", "Puntos AQUA", "Representó a (Evento)", "Club Base"]
);

const exported = buildRepresentationExportRows(jswimWithStateAssoc, athletes, clubs, customMappings);
assert.strictEqual(exported.length, 3);
assert.strictEqual(exported[0]!.athleteName, "Mendoza, Valeria");
assert.strictEqual(exported[0]!.baseClubName, "J Swim Club Lara");
assert.ok(exported[1]!.representedLabel.includes("ADAEL"));
assert.ok(exported[1]!.representedLabel.includes("Asociación"));
assert.strictEqual(exported[1]!.baseClubName, "J Swim Club Lara");
assert.ok(exported[2]!.representedLabel.includes("Lara"));
assert.ok(exported[2]!.representedLabel.includes("Estado"));
assert.strictEqual(exported[2]!.baseClubName, "J Swim Club Lara");

console.log("\n✅ TODOS LOS TESTS DE REPRESENTACIÓN Y FILTROS PASARON (0 fallos)");

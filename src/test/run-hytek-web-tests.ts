/**
 * Script de validación directa para el motor HY-TEK Web Scraper / Parser.
 * Ejecuta validaciones estrictas y genera el JSON representativo para revisión.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import assert from "node:assert";
import { fileURLToPath } from "node:url";
import {
  parseHyTekEventPage,
  parseHyTekMeetHeader,
  decodeHyTekHtml,
  isBotChallengeOrProxyError,
} from "../lib/hytek-web/parser.ts";
import {
  discoverSessionsAndLinks,
  parseHyTekPagesFromRecords,
  parseHyTekDirectInput,
  buildBrowserExtractorScript,
  extraerResultadosHyTek,
} from "../lib/hytek-web/crawler.ts";
import {
  crawlResultToParsedFile,
  buildWebImportPreview,
} from "../lib/hytek-web/importer-bridge.ts";
import type { HyTekWebCrawlResult } from "../lib/hytek-web/types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(__dirname, "fixtures", "hytek-web");

function loadFixture(filename: string): string {
  const filePath = path.join(fixturesDir, filename);
  return fs.readFileSync(filePath, "utf-8");
}

console.log("=== INICIANDO VALIDACIÓN HY-TEK WEB SCRAPER & PARSER ===\n");

// 1. Prueba de velocidad (50m Espalda)
console.log("-> 1. Validando prueba de velocidad (50m Espalda: sprint-50-back.htm)...");
const sprintHtml = loadFixture("sprint-50-back.htm");
const sprintEvt = parseHyTekEventPage(sprintHtml);
assert(sprintEvt !== null, "Debe parsear el evento de velocidad");
assert.strictEqual(sprintEvt.eventNumber, "33");
assert.strictEqual(sprintEvt.distance, 50);
assert.strictEqual(sprintEvt.stroke, 2); // 2 = Espalda
assert.strictEqual(sprintEvt.gender, "F");
assert.strictEqual(sprintEvt.course, "LCM");

// Caracteres en español
const sprintNames = sprintEvt.results.map((r) => r.swimmerName);
assert(sprintNames.includes("Mejías, María J"), "Debe preservar acentos en Mejías, María J");
assert(sprintNames.includes("Peña, Magerlin"), "Debe preservar 'ñ' en Peña, Magerlin");
assert(sprintNames.includes("Briceño, Anabella"), "Debe preservar 'ñ' en Briceño, Anabella");
assert(sprintNames.includes("Briceño, Miranda"), "Debe preservar 'ñ' en Briceño, Miranda");
assert(sprintNames.includes("Jaramillo, Lucía"), "Debe preservar 'í' en Jaramillo, Lucía");
assert(sprintNames.includes("Pérez, Karla S"), "Debe preservar 'é' en Pérez, Karla S");

// Empates y tiempos de reacción
const winnerSprint = sprintEvt.results[0]!;
assert.strictEqual(winnerSprint.reactionTime, "r:+0.68");
assert.strictEqual(winnerSprint.finalMs, 39140);
const ties = sprintEvt.results.filter((r) => r.isEqual);
assert.strictEqual(ties.length, 2, "Debe detectar los 2 empates en el 5to puesto");
assert.strictEqual(ties[0]!.place, 5);
assert.strictEqual(ties[1]!.place, 5);

// Estados DQ, NS, SCR
const dqRes = sprintEvt.results.find((r) => r.status === "DQ");
assert(dqRes && dqRes.isDq && dqRes.finalMs === null, "DQ debe marcarse sin romper tiempo final");
const nsRes = sprintEvt.results.find((r) => r.status === "NS");
assert(nsRes && nsRes.finalMs === null, "NS debe marcarse correctamente");
const scrRes = sprintEvt.results.find((r) => r.status === "SCR");
assert(scrRes && scrRes.finalMs === null, "SCR debe marcarse correctamente");
console.log("   [OK] Velocidad, tildes/ñ, empates y estados de no participación verificados.");

// 2. Prueba de fondo con parciales (400m Libre)
console.log("\n-> 2. Validando prueba de fondo con parciales (400m Libre: distance-400-splits.htm)...");
const distHtml = loadFixture("distance-400-splits.htm");
const distEvt = parseHyTekEventPage(distHtml);
assert(distEvt !== null, "Debe parsear el evento de fondo");
assert.strictEqual(distEvt.distance, 400);
assert.strictEqual(distEvt.stroke, 1); // Libre
const winnerDist = distEvt.results[0]!;
assert.strictEqual(winnerDist.swimmerName, "Martínez, Sofía");
assert.strictEqual(winnerDist.finalMs, 268450); // 4:28.45
assert.strictEqual(winnerDist.reactionTime, "r:+0.72");
assert.strictEqual(winnerDist.splits.length, 8, "400m debe tener 8 parciales de 50m");

// Comprobación matemática de parciales vs tiempo final
const lastSplitDist = winnerDist.splits[winnerDist.splits.length - 1]!;
assert.strictEqual(lastSplitDist.distance, 400);
assert.strictEqual(
  lastSplitDist.cumulativeMs,
  winnerDist.finalMs,
  "El último parcial acumulado debe coincidir exactamente con el tiempo final (268450 ms)"
);
console.log("   [OK] Fondo y coincidencia exacta de parciales verificados.");

// 3. Prueba de relevo (4x100 Libre)
console.log("\n-> 3. Validando prueba de relevos (4x100 Libre: relay-4x100-free.htm)...");
const relayHtml = loadFixture("relay-4x100-free.htm");
const relayEvt = parseHyTekEventPage(relayHtml);
assert(relayEvt !== null, "Debe parsear el evento de relevos");
assert.strictEqual(relayEvt.isRelay, true);
assert.strictEqual(relayEvt.distance, 400);
assert.strictEqual(relayEvt.stroke, 6); // Relevo Libre
assert.strictEqual(relayEvt.relayResults.length, 3);

// Equipo 1: HOCAL 'A'
const hocal = relayEvt.relayResults[0]!;
assert.strictEqual(hocal.teamName, "HOCAL");
assert.strictEqual(hocal.relayLetter, "A");
assert.strictEqual(hocal.finalMs, 270260); // 4:30.26
assert.strictEqual(hocal.swimmers.length, 4, "Debe contener los 4 nadadores del relevo");
assert.strictEqual(hocal.swimmers[0]!.order, 1);
assert.strictEqual(hocal.swimmers[0]!.firstName, "Marcelo");
assert.strictEqual(hocal.swimmers[0]!.lastName, "Hong");
assert.strictEqual(hocal.swimmers[2]!.reactionTime, "r:+0.42");
assert.strictEqual(hocal.swimmers[3]!.reactionTime, "r:+0.38");

// Comprobación de parciales del relevo
const lastRelaySplit = hocal.splits[hocal.splits.length - 1]!;
assert.strictEqual(lastRelaySplit.distance, 400);
assert.strictEqual(
  lastRelaySplit.cumulativeMs,
  hocal.finalMs,
  "El último parcial acumulado del relevo debe coincidir exactamente con 4:30.26 (270260 ms)"
);

// Relevo DQ: JSWIM 'B'
const jswim = relayEvt.relayResults.find((r) => r.teamName === "JSWIM")!;
assert.strictEqual(jswim.isDq, true);
assert.strictEqual(jswim.status, "DQ");
assert.strictEqual(jswim.finalMs, null);
const jswimSwimmer2 = jswim.swimmers.find((s) => s.order === 2)!;
assert.strictEqual(jswimSwimmer2.reactionTime, "r:-0.05", "Debe registrar salida en falso (-0.05)");
assert.strictEqual(jswimSwimmer2.lastName, "Cabré");
console.log("   [OK] Relevos, 4 integrantes, despegues, parciales y DQ verificados.");

// 4. Descubridor de sesiones e índice (Crawler)
console.log("\n-> 4. Validando descubridor de sesiones y filtrado de enlaces (index-evtindex.htm)...");
const indexHtml = loadFixture("index-evtindex.htm");
const discovered = discoverSessionsAndLinks(indexHtml, "https://feveda.org/2026/jdnj/evtindex.htm");
assert.strictEqual(discovered.sessions.length, 2, "Debe detectar 2 sesiones");
assert(
  !discovered.allEventUrls.some((u) => u.includes("meet-mobile") || u.includes("lastevt")),
  "No debe incluir enlaces de Meet Mobile ni lastevt"
);
assert.strictEqual(discovered.allEventUrls.length, 9);
console.log("   [OK] Sesiones y filtro de enlaces externos/no-eventos verificados.");

// 5. Integración con SwimLaneCoach (Puente Canónico e Idempotencia)
console.log("\n-> 5. Validando puente de integración canónica (crawlResultToParsedFile)...");
const mockCrawl: HyTekWebCrawlResult = {
  meet: {
    name: "XXII Juegos Deportivos Nacionales Juveniles 2026",
    startDate: "2026-11-17",
    endDate: "2026-11-20",
    location: "Complejo de Piscinas La Isabelica, Valencia",
    course: "LCM",
    host: "FEVEDA Swim Team",
  },
  sessions: discovered.sessions,
  events: [sprintEvt, distEvt, relayEvt],
  warnings: [],
  stats: {
    totalEvents: 3,
    individualSwims: sprintEvt.results.length + distEvt.results.length,
    relaySwims: relayEvt.relayResults.length,
    totalSplits: 0,
    totalAthletes: 0,
    totalTeams: 0,
  },
  sourceUrl: "https://feveda.org/2026/jdnj/evtindex.htm",
  crawledAt: new Date().toISOString(),
};

const preview = buildWebImportPreview(mockCrawl);
assert.strictEqual(preview.totalEvents, 3);
assert.strictEqual(preview.individualResultsCount, sprintEvt.results.length + distEvt.results.length);
assert.strictEqual(preview.relayResultsCount, relayEvt.relayResults.length);

const parsedFile = crawlResultToParsedFile(mockCrawl);
assert.strictEqual(parsedFile.format, "PDF");
assert(parsedFile.athletes.length > 10, "Debe registrar a los atletas de velocidad, fondo y relevos");

// Verificar Lead-Off individual
const leadOffResult = parsedFile.results.find((r) => r.eventNumber?.endsWith("-L1"));
assert(leadOffResult !== undefined, "Debe registrar marca individual oficial para el 1er relevista");
assert.strictEqual(leadOffResult!.distance, 100);
assert.strictEqual(leadOffResult!.finalMs, 64200); // 1:04.20
console.log("   [OK] Puente canónico ParsedFile y Lead-Off verificado.");

// 6. Paquete JSON de Extracción Directa y Filtro Antibot/Proxy
console.log("\n-> 6. Validando paquete JSON de navegador directo y detección antibot...");
const bundleJson = JSON.stringify({
  type: "SWIMLANE_HYTEK_BUNDLE",
  meetUrl: "https://feveda.org/2026/jdnj/evtindex.htm",
  indexHtml,
  pages: [
    { url: "https://feveda.org/2026/jdnj/261117F033.htm", html: sprintHtml },
    { url: "https://feveda.org/2026/jdnj/261117F007.htm", html: distHtml },
    { url: "https://feveda.org/2026/jdnj/261117F026.htm", html: relayHtml },
  ],
});
const bundleCrawl = parseHyTekDirectInput(bundleJson, "JDNJ 2026");
assert(bundleCrawl !== null, "Debe parsear el paquete JSON exportado desde el navegador");
assert.strictEqual(bundleCrawl!.events.length, 3);
assert.strictEqual(bundleCrawl!.sessions.length, 2);

const extractorScript = buildBrowserExtractorScript();
assert(extractorScript.includes("SWIMLANE_HYTEK_BUNDLE"), "El script extractor debe emitir SWIMLANE_HYTEK_BUNDLE");

assert.strictEqual(isBotChallengeOrProxyError("error code: 522"), true);
assert.strictEqual(isBotChallengeOrProxyError('{"error":"A valid API key is required"}'), true);
assert.strictEqual(isBotChallengeOrProxyError("<title>Just a moment...</title><script>window._cf_chl_opt={}</script>"), true);
assert.strictEqual(isBotChallengeOrProxyError("<title>One moment, please...</title>"), true);
assert.strictEqual(isBotChallengeOrProxyError(sprintHtml), false, "HTML real de prueba no debe marcarse como desafío antibot");
console.log("   [OK] Paquete JSON, script extractor y filtro antibot/proxy verificados.");

// 7. Formato FEVEDA JDNJ ("Evento X ... CL Metro Estilo de Pecho" + Preliminar + DFS/NT/exhibición)
console.log("\n-> 7. Validando formato FEVEDA JDNJ (CL Metro Estilo de Pecho, Preliminar, DFS, NT)...");
const jdnjSampleHtml = `
<html><body><pre>
 FEVEDA Swim Team
     XXII Juegos Deportivos Nacionales Juveniles - 17/11/2026 to 20/11/2026
<b> Evento 3  Femenino 14-18 100 CL Metro Estilo de Pecho</b>
Preliminar
==================================================================
    Nombre               Edad Equipo            Sembrado   Prelim
==================================================================
  1 Pérez, María           16 CARAB              1:15.20   1:14.05
         34.12   1:14.05 (39.93)
  2 Gómez, Ana             15 MIRAN                   NT   1:16.50
  3 Díaz, Carla               LAR                1:19.00  x1:17.20
 -- López, Sofía           17 DISTR              1:20.00       DFS
</pre></body></html>`;
const jdnjEvt = parseHyTekEventPage(jdnjSampleHtml, { sourceUrl: "https://feveda.org/2026/jdnj/261117P003.htm" });
assert(jdnjEvt !== null, "Debe parsear el formato Evento X CL Metro Estilo de Pecho");
assert.strictEqual(jdnjEvt!.eventNumber, "3");
assert.strictEqual(jdnjEvt!.distance, 100);
assert.strictEqual(jdnjEvt!.stroke, 3, "Estilo de Pecho debe mapearse a stroke 3");
assert.strictEqual(jdnjEvt!.course, "LCM");
assert.strictEqual(jdnjEvt!.round, "P", "Debe detectar ronda Preliminar");
assert.strictEqual(jdnjEvt!.results.length, 4);
assert.strictEqual(jdnjEvt!.results[0]!.finalMs, 74050);
assert.strictEqual(jdnjEvt!.results[0]!.splits.length, 2);
assert.strictEqual(jdnjEvt!.results[0]!.splits[1]!.cumulativeMs, 74050);
assert.strictEqual(jdnjEvt!.results[1]!.teamCode, "MIRAN");
assert.strictEqual(jdnjEvt!.results[1]!.seedMs, null);
assert.strictEqual(jdnjEvt!.results[2]!.age, null);
assert.strictEqual(jdnjEvt!.results[2]!.finalMs, 77200);
assert.strictEqual(jdnjEvt!.results[3]!.status, "DFS");
console.log("   [OK] Formato FEVEDA JDNJ (CL Metro, Preliminar, splits, NT, DFS, exhibición) verificado.");

// 8. API simplificada extraerResultadosHyTek (sin cheerio)
console.log("\n-> 8. Validando extraerResultadosHyTek (wrapper sin cheerio)...");
const flatMockMap: Record<string, string> = {
  "https://feveda.org/2026/jdnj/": indexHtml,
  "https://feveda.org/2026/jdnj/evtindex.htm": indexHtml,
  "https://feveda.org/2026/jdnj/261117P033.htm": sprintHtml,
  "https://feveda.org/2026/jdnj/261117P007.htm": distHtml,
  "https://feveda.org/2026/jdnj/261117F033.htm": sprintHtml,
  "https://feveda.org/2026/jdnj/261117F007.htm": distHtml,
};
const flatResults = await extraerResultadosHyTek("https://feveda.org/2026/jdnj/", {
  fetchFn: async (u) => {
    if (flatMockMap[u]) return flatMockMap[u]!;
    throw new Error("404");
  },
});
assert(flatResults.length > 0, "extraerResultadosHyTek debe extraer resultados planos con splits");
assert(flatResults.some((r) => r.nadador === "Martínez, Sofía" && r.parciales.length === 8));
console.log("   [OK] extraerResultadosHyTek verificado.");

console.log("\n========================================================");
console.log("TODAS LAS PRUEBAS UNITARIAS PASARON EXITOSAMENTE (8/8)");
console.log("========================================================\n");

// Extraer JSON solicitado por el usuario
console.log("=== JSON RESUMEN: 1 PRUEBA INDIVIDUAL CON PARCIALES ===");
console.log(
  JSON.stringify(
    {
      eventNumber: distEvt.eventNumber,
      title: distEvt.title,
      distance: distEvt.distance,
      stroke: distEvt.strokeName,
      gender: distEvt.gender,
      course: distEvt.course,
      sampleResult: distEvt.results[0],
    },
    null,
    2
  )
);

console.log("\n=== JSON RESUMEN: 1 RELEVO COMPLETO CON ATLETAS Y PARCIALES ===");
console.log(
  JSON.stringify(
    {
      eventNumber: relayEvt.eventNumber,
      title: relayEvt.title,
      distance: relayEvt.distance,
      stroke: relayEvt.strokeName,
      gender: relayEvt.gender,
      sampleRelayWinner: relayEvt.relayResults[0],
      sampleRelayDq: relayEvt.relayResults[2],
    },
    null,
    2
  )
);

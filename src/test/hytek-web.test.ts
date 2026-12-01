import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  parseHyTekEventPage,
  parseHyTekMeetHeader,
  parseSplitLine,
  parseRelaySwimmers,
  decodeHyTekHtml,
  isBotChallengeOrProxyError,
} from "../lib/hytek-web/parser.ts";
import {
  discoverSessionsAndLinks,
  parseHyTekDirectInput,
  buildBrowserExtractorScript,
} from "../lib/hytek-web/crawler.ts";
import {
  crawlResultToParsedFile,
  buildWebImportPreview,
} from "../lib/hytek-web/importer-bridge.ts";
import type { HyTekWebCrawlResult } from "../lib/hytek-web/types.ts";

const fixturesDir = path.join(__dirname, "fixtures", "hytek-web");

function loadFixture(filename: string): string {
  const filePath = path.join(fixturesDir, filename);
  return fs.readFileSync(filePath, "utf-8");
}

describe("HY-TEK Web Results Scraper & Parser", () => {
  describe("1. Prueba individual de velocidad (50m Espalda)", () => {
    const html = loadFixture("sprint-50-back.htm");

    it("extrae correctamente los metadatos de la prueba y la categoría", () => {
      const event = parseHyTekEventPage(html);
      expect(event).not.toBeNull();
      expect(event?.eventNumber).toBe("33");
      expect(event?.distance).toBe(50);
      expect(event?.stroke).toBe(2); // 2 = Espalda
      expect(event?.strokeName).toBe("Espalda");
      expect(event?.gender).toBe("F");
      expect(event?.minAge).toBe(10);
      expect(event?.maxAge).toBe(11);
      expect(event?.isRelay).toBe(false);
      expect(event?.course).toBe("LCM");
    });

    it("preserva caracteres en español (á, é, í, ó, ú, ñ) sin corrupción", () => {
      const event = parseHyTekEventPage(html);
      const names = event?.results.map((r) => r.swimmerName) || [];
      expect(names).toContain("Mejías, María J");
      expect(names).toContain("Yépez, Luciana V");
      expect(names).toContain("Peña, Magerlin");
      expect(names).toContain("Briceño, Anabella");
      expect(names).toContain("Briceño, Miranda");
      expect(names).toContain("Jaramillo, Lucía");
      expect(names).toContain("Pérez, Karla S");
      expect(names).toContain("Rodríguez, Elena");
    });

    it("maneja empates (=) y tiempos de reacción (r:+0.xx)", () => {
      const event = parseHyTekEventPage(html);
      const winner = event?.results[0];
      expect(winner?.place).toBe(1);
      expect(winner?.reactionTime).toBe("r:+0.68");
      expect(winner?.finalMs).toBe(39140);
      expect(winner?.finalTime).toBe("39.14");

      // Empates en el 5to puesto (5=)
      const ties = event?.results.filter((r) => r.isEqual);
      expect(ties?.length).toBe(2);
      expect(ties?.[0]?.place).toBe(5);
      expect(ties?.[0]?.isEqual).toBe(true);
      expect(ties?.[1]?.place).toBe(5);
      expect(ties?.[1]?.isEqual).toBe(true);
      expect(ties?.[0]?.finalMs).toBe(ties?.[1]?.finalMs);
    });

    it("procesa estados DQ, NS, SCR sin romper el parser", () => {
      const event = parseHyTekEventPage(html);
      const dqResult = event?.results.find((r) => r.status === "DQ");
      expect(dqResult).toBeDefined();
      expect(dqResult?.isDq).toBe(true);
      expect(dqResult?.finalMs).toBeNull();
      expect(dqResult?.place).toBeNull();
      expect(dqResult?.swimmerName).toBe("Pérez, Karla S");

      const nsResult = event?.results.find((r) => r.status === "NS");
      expect(nsResult).toBeDefined();
      expect(nsResult?.status).toBe("NS");
      expect(nsResult?.finalMs).toBeNull();

      const scrResult = event?.results.find((r) => r.status === "SCR");
      expect(scrResult).toBeDefined();
      expect(scrResult?.status).toBe("SCR");
      expect(scrResult?.finalMs).toBeNull();
    });
  });

  describe("2. Prueba individual de fondo con múltiples parciales (400m Libre)", () => {
    const html = loadFixture("distance-400-splits.htm");

    it("extrae la prueba de 400m Libre y sus marcas", () => {
      const event = parseHyTekEventPage(html);
      expect(event).not.toBeNull();
      expect(event?.eventNumber).toBe("7");
      expect(event?.distance).toBe(400);
      expect(event?.stroke).toBe(1); // 1 = Libre
      expect(event?.gender).toBe("F");
      expect(event?.minAge).toBe(12);
      expect(event?.maxAge).toBe(13);
      expect(event?.results.length).toBe(6);
    });

    it("todos los parciales (splits) de fondo coinciden exactamente con el tiempo final", () => {
      const event = parseHyTekEventPage(html);
      const winner = event?.results[0]!;
      expect(winner.swimmerName).toBe("Martínez, Sofía");
      expect(winner.finalMs).toBe(268450); // 4:28.45
      expect(winner.splits.length).toBe(8);

      // Verificación estricta de parciales
      const lastSplit = winner.splits[winner.splits.length - 1]!;
      expect(lastSplit.distance).toBe(400);
      expect(lastSplit.cumulativeMs).toBe(winner.finalMs);
      expect(lastSplit.cumulativeMs).toBe(268450);

      // Verificación del parcial a los 100m
      const split100 = winner.splits[1]!;
      expect(split100.distance).toBe(100);
      expect(split100.cumulativeMs).toBe(64200); // 1:04.20
      expect(split100.lapMs).toBe(33400); // lap 33.40

      // Segundo lugar
      const second = event?.results[1]!;
      expect(second.swimmerName).toBe("Gómez, Valentina");
      expect(second.finalMs).toBe(271100); // 4:31.10
      const secondLastSplit = second.splits[second.splits.length - 1]!;
      expect(secondLastSplit.distance).toBe(400);
      expect(secondLastSplit.cumulativeMs).toBe(second.finalMs);
    });

    it("extrae el tiempo de reacción r:+0.72 del primer tramo", () => {
      const event = parseHyTekEventPage(html);
      expect(event?.results[0]?.reactionTime).toBe("r:+0.72");
      expect(event?.results[1]?.reactionTime).toBe("r:+0.68");
      expect(event?.results[2]?.reactionTime).toBe("r:+0.75");
    });
  });

  describe("3. Prueba de relevo (4x100 Libre)", () => {
    const html = loadFixture("relay-4x100-free.htm");

    it("reconoce la prueba como relevo de 400m y estilo libre", () => {
      const event = parseHyTekEventPage(html);
      expect(event).not.toBeNull();
      expect(event?.isRelay).toBe(true);
      expect(event?.distance).toBe(400);
      expect(event?.stroke).toBe(6); // 6 = Relevo Libre
      expect(event?.strokeName).toBe("Relevo Libre");
      expect(event?.relayResults.length).toBe(3);
    });

    it("parsea el equipo, letra del relevo, los 4 integrantes con orden y edades", () => {
      const event = parseHyTekEventPage(html);
      const winnerRelay = event?.relayResults[0]!;
      expect(winnerRelay.teamName).toBe("HOCAL");
      expect(winnerRelay.relayLetter).toBe("A");
      expect(winnerRelay.place).toBe(1);
      expect(winnerRelay.finalMs).toBe(270260); // 4:30.26
      expect(winnerRelay.status).toBe("OK");

      expect(winnerRelay.swimmers.length).toBe(4);
      expect(winnerRelay.swimmers[0]).toMatchObject({
        order: 1,
        name: "Hong, Marcelo 15",
        lastName: "Hong",
        firstName: "Marcelo",
        age: 15,
      });
      expect(winnerRelay.swimmers[1]).toMatchObject({
        order: 2,
        name: "Barrios, Cristian 14",
        lastName: "Barrios",
        firstName: "Cristian",
        age: 14,
      });
      expect(winnerRelay.swimmers[2]).toMatchObject({
        order: 3,
        reactionTime: "r:+0.42",
        lastName: "Oyalbis",
        firstName: "Juan",
        age: 15,
      });
      expect(winnerRelay.swimmers[3]).toMatchObject({
        order: 4,
        reactionTime: "r:+0.38",
        lastName: "Ritter",
        firstName: "Lucio",
        age: 15,
      });
    });

    it("todos los parciales del relevo coinciden con el tiempo final acumulado", () => {
      const event = parseHyTekEventPage(html);
      const winner = event?.relayResults[0]!;
      expect(winner.splits.length).toBeGreaterThanOrEqual(4);

      const lastSplit = winner.splits[winner.splits.length - 1]!;
      expect(lastSplit.distance).toBe(400);
      expect(lastSplit.cumulativeMs).toBe(winner.finalMs);
      expect(lastSplit.cumulativeMs).toBe(270260);

      // Verificación del segundo relevo (PIBOL 'A')
      const pibol = event?.relayResults[1]!;
      expect(pibol.finalMs).toBe(295580); // 4:55.58
      const pibolLast = pibol.splits[pibol.splits.length - 1]!;
      expect(pibolLast.cumulativeMs).toBe(pibol.finalMs);
      expect(pibolLast.cumulativeMs).toBe(295580);
    });

    it("maneja relevos descalificados (DQ) y tiempos de reacción anticipada (r:-0.05)", () => {
      const event = parseHyTekEventPage(html);
      const dqRelay = event?.relayResults.find((r) => r.status === "DQ")!;
      expect(dqRelay).toBeDefined();
      expect(dqRelay.teamName).toBe("JSWIM");
      expect(dqRelay.relayLetter).toBe("B");
      expect(dqRelay.isDq).toBe(true);
      expect(dqRelay.finalMs).toBeNull();

      // Nadador 2 con salida en falso: r:-0.05
      const swimmer2 = dqRelay.swimmers.find((s) => s.order === 2)!;
      expect(swimmer2.reactionTime).toBe("r:-0.05");
      expect(swimmer2.lastName).toBe("Cabré");
      expect(swimmer2.firstName).toBe("Manuel A");
    });
  });

  describe("4. Descubrimiento de Jornadas y Sesiones (Crawler Index)", () => {
    const html = loadFixture("index-evtindex.htm");

    it("descubre las sesiones y eventos sin duplicados ni enlaces externos", () => {
      const { sessions, allEventUrls } = discoverSessionsAndLinks(
        html,
        "https://feveda.org/2026/jdnj/evtindex.htm"
      );

      expect(sessions.length).toBe(2);
      expect(sessions[0]?.name).toContain("Session 1");
      expect(sessions[1]?.name).toContain("Session 2");

      // No debe contener Meet Mobile ni lastevt.htm
      for (const url of allEventUrls) {
        expect(url).not.toContain("meet-mobile");
        expect(url).not.toContain("lastevt.htm");
      }

      expect(allEventUrls.length).toBe(9);
    });
  });

  describe("5. Integración con SwimLaneCoach (Puente Canónico e Idempotencia)", () => {
    it("convierte un resultado rastreado en ParsedFile de forma idempotente", () => {
      const sprintHtml = loadFixture("sprint-50-back.htm");
      const distanceHtml = loadFixture("distance-400-splits.htm");
      const relayHtml = loadFixture("relay-4x100-free.htm");

      const ev1 = parseHyTekEventPage(sprintHtml)!;
      const ev2 = parseHyTekEventPage(distanceHtml)!;
      const ev3 = parseHyTekEventPage(relayHtml)!;

      const mockCrawl: HyTekWebCrawlResult = {
        meet: {
          name: "II Campeonato Estadal ADAEL 2026",
          startDate: "2026-08-13",
          endDate: "2026-08-15",
          location: "Piscinas La Isabelica, Valencia",
          course: "LCM",
          host: "FEVEDA Swim Team",
        },
        sessions: [],
        events: [ev1, ev2, ev3],
        warnings: [],
        stats: {
          totalEvents: 3,
          individualSwims: ev1.results.length + ev2.results.length,
          relaySwims: ev3.relayResults.length,
          totalSplits: 0,
          totalAthletes: 0,
          totalTeams: 0,
        },
        sourceUrl: "http://www.adael.com.ve/2doEstadalADAEL2026/evtindex.htm",
        crawledAt: new Date().toISOString(),
      };

      const preview = buildWebImportPreview(mockCrawl);
      expect(preview.meetName).toBe("II Campeonato Estadal ADAEL 2026");
      expect(preview.totalEvents).toBe(3);
      expect(preview.individualResultsCount).toBe(ev1.results.length + ev2.results.length);
      expect(preview.relayResultsCount).toBe(ev3.relayResults.length);

      const parsed = crawlResultToParsedFile(mockCrawl);
      expect(parsed.format).toBe("PDF");
      expect(parsed.results.length).toBeGreaterThanOrEqual(ev1.results.length + ev2.results.length);

      // Verificación de Lead-Off en el relevo
      const leadOffResult = parsed.results.find((r) => r.eventNumber?.endsWith("-L1"));
      expect(leadOffResult).toBeDefined();
      expect(leadOffResult?.distance).toBe(100);
      expect(leadOffResult?.stroke).toBe(1); // 1 = Libre
      expect(leadOffResult?.finalMs).toBe(64200); // 1:04.20
    });
  });

  describe("6. Extracción directa por navegador y filtro antibot/proxy", () => {
    it("detecta desafíos Cloudflare/Imunify360 y errores de proxy sin confundir resultados reales", () => {
      expect(isBotChallengeOrProxyError("error code: 522")).toBe(true);
      expect(isBotChallengeOrProxyError('{"error":"A valid API key is required"}')).toBe(true);
      expect(isBotChallengeOrProxyError("<title>Just a moment...</title><script>window._cf_chl_opt={}</script>")).toBe(true);
      expect(isBotChallengeOrProxyError("<title>One moment, please...</title>")).toBe(true);
      expect(isBotChallengeOrProxyError(loadFixture("sprint-50-back.htm"))).toBe(false);
    });

    it("procesa paquetes JSON completos del extractor en navegador", () => {
      const indexHtml = loadFixture("index-evtindex.htm");
      const sprintHtml = loadFixture("sprint-50-back.htm");
      const distHtml = loadFixture("distance-400-splits.htm");
      const relayHtml = loadFixture("relay-4x100-free.htm");

      const bundle = JSON.stringify({
        type: "SWIMLANE_HYTEK_BUNDLE",
        meetUrl: "https://feveda.org/2026/jdnj/evtindex.htm",
        indexHtml,
        pages: [
          { url: "https://feveda.org/2026/jdnj/261117F033.htm", html: sprintHtml },
          { url: "https://feveda.org/2026/jdnj/261117F007.htm", html: distHtml },
          { url: "https://feveda.org/2026/jdnj/261117F026.htm", html: relayHtml },
        ],
      });

      const crawl = parseHyTekDirectInput(bundle, "JDNJ 2026");
      expect(crawl).not.toBeNull();
      expect(crawl?.events).toHaveLength(3);
      expect(crawl?.sessions).toHaveLength(2);
      expect(buildBrowserExtractorScript()).toContain("SWIMLANE_HYTEK_BUNDLE");
    });

    it("soporta formato español FEVEDA JDNJ (Evento X CL Metro Estilo de Pecho, Preliminar, NT, DFS)", () => {
      const html = `<pre>
<b> Evento 3  Femenino 14-18 100 CL Metro Estilo de Pecho</b>
Preliminar
  1 Pérez, María           16 CARAB              1:15.20   1:14.05
         34.12   1:14.05 (39.93)
  2 Gómez, Ana             15 MIRAN                   NT   1:16.50
  3 Díaz, Carla               LAR                1:19.00  x1:17.20
 -- López, Sofía           17 DISTR              1:20.00       DFS
</pre>`;
      const evt = parseHyTekEventPage(html, { sourceUrl: "https://feveda.org/2026/jdnj/261117P003.htm" });
      expect(evt).not.toBeNull();
      expect(evt?.stroke).toBe(3);
      expect(evt?.round).toBe("P");
      expect(evt?.results).toHaveLength(4);
      expect(evt?.results[0]?.splits).toHaveLength(2);
      expect(evt?.results[1]?.teamCode).toBe("MIRAN");
      expect(evt?.results[1]?.seedMs).toBeNull();
      expect(evt?.results[2]?.finalMs).toBe(77200);
      expect(evt?.results[3]?.status).toBe("DFS");
    });
  });
});

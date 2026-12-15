import { describe, expect, it } from "vitest";
import { filterToRoster, healDamagedName, isFramesetHtml, type RosterAthlete } from "@/lib/results-link";
import { detectIndexFrameUrl } from "@/lib/hytek-web/crawler";
import { cumulativeSplits, isBotChallengeOrProxyError } from "@/lib/hytek-web/parser";
import type { ParsedFile } from "@/lib/hytek/types";

const rendered = '<html><head><title>Meet Results: X</title></head><div cols="250,*" data-original-tag="frameset"><div name="index" src="cid:frame-1@mhtml.blink" data-original-tag="frame"></div></div></html>';
const split = (ms: number, i: number) => ({ distance: 0, cumulativeMs: ms, lapMs: null, formatted: "", splitIndex: i + 1 });

describe("protected Meet Manager links", () => {
  it("finds the event index of a browser-rendered frameset", () => {
    expect(isFramesetHtml(rendered)).toBe(true);
    expect(detectIndexFrameUrl(rendered, "https://feveda.org/2026/pasionacuatica/")).toBe("https://feveda.org/2026/pasionacuatica/evtindex.htm");
    expect(isFramesetHtml("<html><body><pre>Evento 1</pre></body></html>")).toBe(false);
  });

  it("does not mistake a real page carrying Cloudflare's injected script for a challenge", () => {
    const real = `<html><head><title>Index Page</title></head><body><a href="261208F001.htm">#1 Mujeres 400 Libre</a><script>d.innerHTML="window.__CF$cv$params={r:'a6a6'};var a=document.createElement('script');a.src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';"</script></body></html>`;
    expect(isBotChallengeOrProxyError(real)).toBe(false);
    expect(isBotChallengeOrProxyError("<title>Just a moment...</title><script>window._cf_chl_opt={}</script><script src='/cdn-cgi/challenge-platform/h/b/orchestrate'></script>")).toBe(true);
  });

  it("turns lap-only splits into running totals that end at the final time", () => {
    const laps = [69370, 74880, 75760, 74850].map(split);
    expect(cumulativeSplits(laps, 294860).map((s) => s.cumulativeMs)).toEqual([69370, 144250, 220010, 294860]);
    const totals = [30000, 62000, 95000, 128000].map(split);
    expect(cumulativeSplits(totals, 128000).map((s) => s.cumulativeMs)).toEqual([30000, 62000, 95000, 128000]);
  });

  it("matches a registered athlete from a web result that only prints the age", () => {
    const roster: RosterAthlete[] = [{ id: "1", first_name: "Arlisnith", last_name: "Peñalver", birth_date: "2011-06-20", gender: "F", federation_id: null, tm_athlete_id: null }];
    const parsed = (birthDate: string): ParsedFile => ({
      format: "PDF", meet: { name: "N", location: null, startDate: null, endDate: null, course: "LCM" }, teams: [], warnings: [],
      athletes: [{ key: "web:ADABO|pe\uFFFDalver|arlisnith", tmId: null, federationId: null, firstName: "Arlisnith", lastName: "Pe\uFFFDalver", birthDate, gender: "F", teamCode: "ADABO" }],
      results: [{ athleteKey: "web:ADABO|pe\uFFFDalver|arlisnith", eventNumber: "19", distance: 100, stroke: 3, gender: "F", minAge: 14, maxAge: 15, seedMs: null, finalMs: 90510, course: "LCM", place: 15, isDq: false, round: "F", splits: [] }],
    });
    expect(healDamagedName("Pe\uFFFDalver", "Peñalver")).toBe("Peñalver");
    expect(filterToRoster(parsed("2011-01-01"), roster).found).toBe(1);
    expect(filterToRoster(parsed("2012-01-01"), roster).found).toBe(1);
    expect(filterToRoster(parsed("2008-01-01"), roster).found).toBe(0);
  });
});

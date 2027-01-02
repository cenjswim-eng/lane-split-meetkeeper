import { describe, it, expect } from "vitest";
import { qualificationReport, categoryBounds } from "@/lib/standard-rules";
const std = (t: number, course = "LCM") => ({ id: "s", season_year: 2026, ...categoryBounds("Juvenil A"), gender: "M", distance: 100, stroke: 1, course, qualifying_time_ms: t });
const res = (t: number, course = "LCM", date = "2026-05-01") => ({ athlete_id: "a", final_time_ms: t, is_dq: false, course, meets: { name: "X", start_date: date }, events: { distance: 100, stroke: 1, is_relay: false }, athletes: { first_name: "Juan", last_name: "P", gender: "M", birth_date: "2011-03-01" } });
describe("qualificationReport", () => {
  it("marks met with best season swim", () => { const r = qualificationReport([std(60000)], [res(61000), res(59000)], 2026); expect(r[0]?.met).toBe(true); expect(r[0]?.time_ms).toBe(59000); });
  it("marks not met", () => { expect(qualificationReport([std(60000)], [res(61000)], 2026)[0]?.met).toBe(false); });
  it("does not mix 25 m swims with 50 m standards", () => { expect(qualificationReport([std(60000)], [res(50000, "SCM")], 2026)).toHaveLength(0); });
  it("ignores other years", () => { expect(qualificationReport([std(60000)], [res(50000, "LCM", "2025-05-01")], 2026)).toHaveLength(0); });
  it("counts swims of the last nine months toward the next year's minimums, with next year's category", () => {
    const next = { ...std(60000), season_year: 2027 };
    const now = new Date("2027-01-02T00:00:00Z");
    const young = (t: number, date: string) => ({ ...res(t, "LCM", date), athlete_id: "b", athletes: { first_name: "Luis", last_name: "Q", gender: "M", birth_date: "2012-03-01" } });
    const rows = qualificationReport([next], [young(59000, "2026-12-08"), young(58000, "2026-03-01")], 2027, now);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ met: true, time_ms: 59000 });
    // Juvenil A in 2026 but 16 on Dec 31, 2027: no longer in that category.
    expect(qualificationReport([next], [res(59000, "LCM", "2026-12-08")], 2027, now)).toHaveLength(0);
  });
  it("keeps a swim in its own year when that year has minimums, and never carries a swim back", () => {
    const now = new Date("2027-01-02T00:00:00Z");
    expect(qualificationReport([std(60000), { ...std(60000), season_year: 2027 }], [res(59000, "LCM", "2026-12-08")], 2027, now)).toHaveLength(0);
    expect(qualificationReport([std(60000), { ...std(60000), season_year: 2027 }], [res(59000, "LCM", "2026-12-08")], 2026, now)).toHaveLength(1);
    expect(qualificationReport([std(60000)], [res(59000, "LCM", "2027-01-01")], 2026, now)).toHaveLength(0);
  });
});

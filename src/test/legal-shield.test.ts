import { describe, expect, it } from "vitest";
import { validateImportFile, IMPORT_MAX_BYTES } from "@/lib/import-file-guard";
import { clearSensitiveClientStorage } from "@/lib/clear-client-storage";
import { LEGAL_CONTACT_EMAIL, LEGAL_LAST_UPDATED, LEGAL_VERSIONS } from "@/lib/legal";

function makeMemoryStorage() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (idx: number) => Array.from(data.keys())[idx] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
    clear: () => {
      data.clear();
    },
  };
}

describe("Security & legal shield utilities", () => {
  it("exposes centralized legal version metadata", () => {
    expect(LEGAL_VERSIONS.terms).toBe("2027-01-v1");
    expect(LEGAL_VERSIONS.privacy).toBe("2027-01-v1");
    expect(LEGAL_VERSIONS.parental_consent).toBe("2027-01-v1");
    expect(LEGAL_LAST_UPDATED).toBe("2027-01-01");
    expect(LEGAL_CONTACT_EMAIL).toContain("@");
  });

  it("enforces file extension and size caps in validateImportFile", () => {
    expect(
      validateImportFile({ name: "meet.mdb", size: 8192 }, { allowedExtensions: [".mdb"] })
    ).toBe(".mdb");
    expect(() =>
      validateImportFile({ name: "script.js", size: 1024 }, { allowedExtensions: [".hy3", ".zip"] })
    ).toThrow(/Formato no permitido/);
    expect(() =>
      validateImportFile({ name: "empty.zip", size: 0 }, { allowedExtensions: [".zip"] })
    ).toThrow(/vacío/);
    expect(() =>
      validateImportFile(
        { name: "huge.mdb", size: IMPORT_MAX_BYTES.archiveOrDb + 10 },
        { allowedExtensions: [".mdb"] }
      )
    ).toThrow(/límite máximo/);
  });

  it("clears sensitive athlete caches from localStorage and sessionStorage on sign out", () => {
    const ls = makeMemoryStorage();
    const ss = makeMemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: ls, sessionStorage: ss },
      configurable: true,
    });

    ls.setItem("swim_lane_coach_attendance_queue_v1", "[{\"athlete_id\":\"a1\"}]");
    ls.setItem("swim_lane_coach_attendance_draft_v1:club1:2027-01-01:morning", "{}");
    ls.setItem("swim_lane_coach_offline_timing_queue", "[{\"meetId\":\"m1\"}]");
    ls.setItem("adael_athletes_2026_store", "[{\"name\":\"Ana\"}]");
    ls.setItem("swim-filters-user1", "{\"season\":\"2026\"}");
    ss.setItem("slc-campaign", "{\"utm_source\":\"ig\"}");

    clearSensitiveClientStorage();

    expect(ls.getItem("swim_lane_coach_attendance_queue_v1")).toBeNull();
    expect(ls.getItem("swim_lane_coach_attendance_draft_v1:club1:2027-01-01:morning")).toBeNull();
    expect(ls.getItem("swim_lane_coach_offline_timing_queue")).toBeNull();
    expect(ls.getItem("adael_athletes_2026_store")).toBeNull();
    expect(ls.getItem("swim-filters-user1")).toBeNull();
    expect(ss.getItem("slc-campaign")).toBeNull();
  });
});

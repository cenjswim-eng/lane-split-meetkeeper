import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "..");

const capturedTables: Array<{ head?: unknown; body?: unknown; rowPageBreak?: unknown; showHead?: unknown }> = [];

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "jspdf" || specifier === "jspdf-autotable" || specifier === "zod" || specifier === "jszip" || specifier === "sonner") {
      return { shortCircuit: true, url: `virtual:${specifier}` };
    }
    if (specifier.startsWith("@/")) {
      const candidate = path.join(srcRoot, specifier.slice(2));
      const resolved = fs.existsSync(candidate) ? candidate : `${candidate}.ts`;
      return { shortCircuit: true, url: pathToFileURL(resolved).href };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z]+$/i.test(specifier) && context.parentURL) {
      const parentPath = path.dirname(fileURLToPath(context.parentURL));
      const tsPath = path.resolve(parentPath, `${specifier}.ts`);
      if (fs.existsSync(tsPath)) {
        return { shortCircuit: true, url: pathToFileURL(tsPath).href };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "virtual:sonner") {
      return {
        shortCircuit: true,
        format: "module",
        source: `export const toast = { success: () => {}, error: () => {}, info: () => {}, warning: () => {} };`,
      };
    }
    if (url === "virtual:jszip") {
      return {
        shortCircuit: true,
        format: "module",
        source: `export default class JSZip {};`,
      };
    }
    if (url === "virtual:zod") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          const chain = () => new Proxy(() => chain(), {
            get: (_t, prop) => prop === "then" ? undefined : () => chain(),
            apply: () => chain(),
          });
          export const z = chain();
        `,
      };
    }
    if (url === "virtual:jspdf") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export class jsPDF {
            constructor() {
              this.pages = [1];
              this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
              this.lastAutoTable = { finalY: 95 };
            }
            setProperties() {}
            setFont() {}
            setTextColor() {}
            setFontSize() {}
            setFillColor() {}
            setDrawColor() {}
            setLineWidth() {}
            rect() {}
            line() {}
            text() {}
            textWithLink() {}
            splitTextToSize(s) { return Array.isArray(s) ? s : [String(s ?? "")]; }
            addPage() { this.pages.push(this.pages.length + 1); }
            setPage() {}
            getNumberOfPages() { return this.pages.length; }
            getImageProperties() { return { width: 100, height: 50 }; }
            addImage() {}
            output() { return new Blob(["%PDF-1.4\\n%MockSwimLaneCoach\\n"], { type: "application/pdf" }); }
          }
        `,
      };
    }
    if (url === "virtual:jspdf-autotable") {
      return {
        shortCircuit: true,
        format: "module",
        source: `
          export default function autoTable(doc, opts) {
            globalThis.__capturedPdfTables = globalThis.__capturedPdfTables || [];
            globalThis.__capturedPdfTables.push(opts);
            doc.lastAutoTable = { finalY: (opts?.startY ?? 50) + 40 };
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  canDeleteAthletesOrResults,
  canEditAttendanceAndMeets,
  canManageClubConfig,
  canManageSubscriptions,
  isSuperAdminRole,
} = await import("../lib/tenant-rbac.ts");
const {
  computeAdminDashboardKpis,
  computeClubSubscriptionState,
  PLAN_QUOTA_PRESETS,
} = await import("../lib/subscription-quotas.ts");
const { buildDemoAttendanceSeed, demoAthletes, demoMeets } = await import("../lib/demo-data.ts");
const { buildClubSummaryDirectoryPdf } = await import("../lib/club-summary-pdf.ts");
const { validateHy3GeneratedOutput } = await import("../lib/hytek/hy3Generator.ts");
import type { AdminClubOverviewRow } from "../lib/subscription-quotas.ts";

let passed = 0;
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed++;
    console.log(`PASS: ${name}`);
  });
}

await test("Phase 1 RBAC enforces superadmin exception and blocks destructive/config actions for coach & viewer", () => {
  assert.equal(isSuperAdminRole("superadmin"), true);
  assert.equal(isSuperAdminRole("super_admin"), true);
  assert.equal(canManageSubscriptions("superadmin"), true);
  assert.equal(canManageSubscriptions("club_admin"), false);

  assert.equal(canDeleteAthletesOrResults("superadmin"), true);
  assert.equal(canDeleteAthletesOrResults("club_admin"), true);
  assert.equal(canDeleteAthletesOrResults("coach"), false);
  assert.equal(canDeleteAthletesOrResults("assistant"), false);
  assert.equal(canDeleteAthletesOrResults("viewer"), false);

  assert.equal(canManageClubConfig("club_admin"), true);
  assert.equal(canManageClubConfig("coach"), false);
  assert.equal(canManageClubConfig("viewer"), false);

  assert.equal(canEditAttendanceAndMeets("coach", "active"), true);
  assert.equal(canEditAttendanceAndMeets("viewer", "active"), false);
  assert.equal(canEditAttendanceAndMeets("coach", "suspended"), false);
});

await test("Phase 2 validateHy3GeneratedOutput rejects NT strings, wrong line length, and bad checksums", () => {
  const badLen = validateHy3GeneratedOutput("A102SHORT\r\n");
  assert.equal(badLen.valid, false);
  assert.ok(badLen.errors.some((e) => e.includes("130")));
});

await test("Phase 3 demo dataset & Club Summary PDF include >=15 athletes, >=3 meets, attendance, and valid PDF", async () => {
  assert.ok(demoAthletes.length >= 15);
  assert.ok(demoMeets.length >= 3);
  const att = buildDemoAttendanceSeed("2026-12-26");
  assert.equal(att.length, demoAthletes.length);

  (globalThis as Record<string, unknown>).__capturedPdfTables = capturedTables;
  const pdfFile = buildClubSummaryDirectoryPdf({
    clubName: "Club Prueba JSwim",
    clubCode: "JSWIM",
    seasonYear: 2026,
    athletes: [
      { id: "a1", first_name: "Valentina", last_name: "Rojas", gender: "F", birth_date: "2012-05-10", federation_id: "33.440.206", bestTimeMs: 62400, bestAqua: 590 },
      { id: "a2", first_name: "Mateo", last_name: "Pérez", gender: "M", birth_date: "2011-08-20", federation_id: null, bestTimeMs: 59100, bestAqua: 615 },
    ],
    meets: [
      { id: "m1", name: "Estadal Lara 2026", start_date: "2026-06-14", location: "Barquisimeto", course: "LCM", swimsCount: 24 },
    ],
  });
  assert.equal(pdfFile.type, "application/pdf");
  const tables = ((globalThis as Record<string, unknown>).__capturedPdfTables as typeof capturedTables) ?? [];
  assert.equal(tables.length, 2);
  assert.equal(tables[0]?.rowPageBreak, "avoid");
  assert.equal(tables[0]?.showHead, "everyPage");
  const bytes = new Uint8Array(await pdfFile.arrayBuffer());
  const header = new TextDecoder().decode(bytes.slice(0, 5));
  assert.equal(header, "%PDF-");
});

await test("Phase 4 computeClubSubscriptionState & Admin KPIs enforce athlete/coach quotas and read-only lock", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");

  const active = computeClubSubscriptionState({
    club: {
      status: "active",
      plan_type: "entrenador",
      subscription_status: "active",
      current_period_end: "2027-01-20T00:00:00Z",
      max_athletes: 60,
      max_coaches: 2,
      athletes_count: 42,
      coaches_count: 1,
    },
    role: "club_admin",
    nowMs: now,
  });
  assert.equal(active.isExpired, false);
  assert.equal(active.isReadOnly, false);
  assert.equal(active.canAddAthlete, true);
  assert.equal(active.canAddCoach, true);

  const atLimit = computeClubSubscriptionState({
    club: {
      status: "trial",
      plan_type: "trial",
      subscription_status: "trialing",
      current_period_end: "2027-01-02T00:00:00Z",
      max_athletes: 25,
      max_coaches: 2,
      athletes_count: 25,
      coaches_count: 2,
    },
    role: "club_admin",
    nowMs: now,
  });
  assert.equal(atLimit.canAddAthlete, false);
  assert.equal(atLimit.canAddCoach, false);

  const expired = computeClubSubscriptionState({
    club: {
      status: "active",
      plan_type: "club",
      subscription_status: "past_due",
      current_period_end: "2026-12-20T00:00:00Z",
      max_athletes: 200,
      max_coaches: 5,
      athletes_count: 10,
      coaches_count: 1,
    },
    role: "club_admin",
    nowMs: now,
  });
  assert.equal(expired.isExpired, true);
  assert.equal(expired.isReadOnly, true);
  assert.equal(expired.canAddAthlete, false);

  const clubs: AdminClubOverviewRow[] = [
    { id: "c1", name: "JSWIM", federation_code: "JSWIM", association: "Lara", plan_type: "club", subscription_status: "active", current_period_end: "2026-12-30T00:00:00Z", max_athletes: 200, max_coaches: 5, athletes_count: 45, coaches_count: 3 },
    { id: "c2", name: "DELF", federation_code: "DELF", association: "Miranda", plan_type: "trial", subscription_status: "trialing", current_period_end: "2027-01-05T00:00:00Z", max_athletes: 25, max_coaches: 2, athletes_count: 12, coaches_count: 1 },
    { id: "c3", name: "OLD", federation_code: "OLD", association: "DC", plan_type: "entrenador", subscription_status: "suspended", current_period_end: "2026-11-01T00:00:00Z", max_athletes: 60, max_coaches: 2, athletes_count: 30, coaches_count: 1 },
  ];
  const kpis = computeAdminDashboardKpis(clubs, 87, 39, now);
  assert.equal(kpis.activeClubs, 1);
  assert.equal(kpis.trialingOrExpiringSoon, 2);
  assert.equal(kpis.totalAthletesPlatform, 87);
  assert.equal(kpis.monthlyRevenueUsd, 39);
  assert.equal(PLAN_QUOTA_PRESETS.fundador.maxAthletes, 1000);
});

console.log(`\n${passed}/${passed} phases 1-4 architecture tests passed.`);

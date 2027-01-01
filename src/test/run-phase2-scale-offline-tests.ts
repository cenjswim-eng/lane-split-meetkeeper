import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`PASS: ${name}`))
    .catch((err) => {
      console.error(`FAIL: ${name}`);
      console.error(err);
      process.exitCode = 1;
    });
}

// Simulación mínima de localStorage en Node para pruebas determinísticas sin DOM completo
const memStore = new Map<string, string>();
const mockWindow = {
  localStorage: {
    getItem: (k: string) => memStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStore.set(k, String(v));
    },
    removeItem: (k: string) => {
      memStore.delete(k);
    },
  },
};
(globalThis as unknown as { window: typeof mockWindow }).window = mockWindow;

const {
  loadAttendanceDraft,
  saveAttendanceDraft,
  clearAttendanceDraft,
  enqueueOfflineAttendance,
  getOfflineAttendanceQueue,
  drainOfflineAttendanceQueue,
} = await import("../lib/attendance-offline.ts");

await test("attendance-offline persists drafts across reload and clears cleanly", () => {
  memStore.clear();
  saveAttendanceDraft("club-1", "2026-12-30", "afternoon", {
    "ath-1": { status: "present", notes: "Serie rápida" },
    "ath-2": { status: "late", notes: "" },
  });
  const loaded = loadAttendanceDraft("club-1", "2026-12-30", "afternoon");
  assert.equal(loaded["ath-1"]?.status, "present");
  assert.equal(loaded["ath-2"]?.status, "late");

  clearAttendanceDraft("club-1", "2026-12-30", "afternoon");
  assert.deepEqual(loadAttendanceDraft("club-1", "2026-12-30", "afternoon"), {});
});

await test("attendance-offline merges same date/session batches idempotently and drains reliably", async () => {
  memStore.clear();
  enqueueOfflineAttendance({
    clubKey: "club-1",
    date: "2026-12-30",
    session: "morning",
    rows: [
      { athlete_id: "ath-1", status: "absent", notes: "" },
      { athlete_id: "ath-2", status: "present", notes: "" },
    ],
  });
  // Segundo envío offline de la misma sesión actualiza ath-1 idempotente sin duplicar el lote
  enqueueOfflineAttendance({
    clubKey: "club-1",
    date: "2026-12-30",
    session: "morning",
    rows: [{ athlete_id: "ath-1", status: "present", notes: "Confirmado" }],
  });

  const queue = getOfflineAttendanceQueue();
  assert.equal(queue.length, 1);
  assert.equal(queue[0]!.rows.length, 2);
  assert.equal(queue[0]!.rows.find((r) => r.athlete_id === "ath-1")?.status, "present");

  let calls = 0;
  const res = await drainOfflineAttendanceQueue(async (batch) => {
    calls++;
    assert.equal(batch.rows.length, 2);
  });
  assert.equal(calls, 1);
  assert.equal(res.syncedCount, 1);
  assert.equal(res.remainingCount, 0);
  assert.equal(getOfflineAttendanceQueue().length, 0);
});

await test("0059 & 0060 migrations define Multi-Club RPCs, hytek RLS, quota triggers, composite indexes & payment idempotency", () => {
  const m0059 = fs.readFileSync(
    path.join(repoRoot, "drizzle/migrations/0059_critical_multiclub_rls_quotas.sql"),
    "utf8"
  );
  assert.ok(m0059.includes("CREATE OR REPLACE FUNCTION public.import_meet_payload"));
  assert.ok(m0059.includes("CREATE OR REPLACE FUNCTION public.save_training_attendance"));
  assert.ok(m0059.includes("CREATE OR REPLACE FUNCTION public.save_run_heat"));
  assert.ok(m0059.includes("CREATE OR REPLACE FUNCTION public.recalculate_run_event"));
  assert.ok(m0059.includes("CREATE OR REPLACE FUNCTION public.enforce_club_plan_quotas"));
  assert.ok(m0059.includes("trg_z_enforce_club_plan_quotas"));
  assert.ok(m0059.includes("hytek.teams"));
  assert.ok(m0059.includes("hytek.athletes"));

  const m0060 = fs.readFileSync(
    path.join(repoRoot, "drizzle/migrations/0060_scale_indexes_and_payment_idempotency.sql"),
    "utf8"
  );
  for (const idx of [
    "idx_results_club_meet",
    "idx_results_club_athlete_event",
    "idx_training_attendance_club_date_session",
    "idx_athletes_club_last_name_id",
    "idx_meet_entries_club_meet",
    "idx_subscription_payments_club_idempotency_key",
    "idx_subscription_payments_club_reference_unique",
  ]) {
    assert.ok(m0060.includes(idx), `Missing index ${idx}`);
  }
  assert.ok(m0060.includes("p_idempotency_key"));
  assert.ok(m0060.includes("idempotent_replay"));
});

await test("Service Worker bypasses Supabase API routes and vercel.json configures /sw.js and regional Sentry CSP", () => {
  const sw = fs.readFileSync(path.join(repoRoot, "public/sw.js"), "utf8");
  assert.ok(sw.includes("shouldBypassCache"));
  assert.ok(sw.includes('"/rest/"'));
  assert.ok(sw.includes('"/auth/"'));
  assert.ok(sw.includes('"/storage/"'));

  const vercel = JSON.parse(fs.readFileSync(path.join(repoRoot, "vercel.json"), "utf8")) as {
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };
  const csp = vercel.headers[0]!.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
  assert.ok(csp.includes("https://*.ingest.sentry.io"));
  assert.ok(csp.includes("https://*.ingest.us.sentry.io"));
  assert.ok(vercel.headers.some((h) => h.source === "/sw.js"));
});

await test("private-clubs.integration.test.ts verifies club_members + hytek.* cross-tenant isolation", () => {
  const src = fs.readFileSync(
    path.join(repoRoot, "src/test/private-clubs.integration.test.ts"),
    "utf8"
  );
  assert.ok(src.includes("provisionMultiTenantClubAccount"));
  assert.ok(src.includes(".schema('hytek').from('teams')"));
  assert.ok(src.includes(".schema('hytek').from('athletes')"));
  assert.ok(src.includes(".schema('hytek').from('meets')"));
  assert.ok(src.includes(".schema('hytek').from('meet_entries')"));
});

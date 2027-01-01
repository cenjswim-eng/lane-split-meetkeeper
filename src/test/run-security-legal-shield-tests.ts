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

// Simular localStorage y sessionStorage antes de importar clearSensitiveClientStorage
const localMem = new Map<string, string>();
const sessionMem = new Map<string, string>();
const storageShim = (store: Map<string, string>) => ({
  get length() {
    return store.size;
  },
  key: (idx: number) => Array.from(store.keys())[idx] ?? null,
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => store.clear(),
});

(globalThis as unknown as { window: Record<string, unknown> }).window = {
  localStorage: storageShim(localMem),
  sessionStorage: storageShim(sessionMem),
};

const { validateImportFile, IMPORT_MAX_BYTES } = await import("../lib/import-file-guard.ts");

await test("0062 SQL crea legal_acceptances inmutable (sin UPDATE/DELETE) y forget_athlete_permanently", () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, "drizzle/migrations/0062_legal_acceptances_and_forget_rpc.sql"),
    "utf8"
  );
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS public.legal_acceptances"));
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("REVOKE UPDATE, DELETE ON public.legal_acceptances FROM authenticated"));
  assert.ok(sql.includes("FOR SELECT"));
  assert.ok(sql.includes("FOR INSERT"));
  assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.forget_athlete_permanently"));
});

await test("terminos.tsx y privacidad.tsx exponen versionado y cobertura legal integral (IP, responsabilidad, respaldos, jurisdicción)", () => {
  const term = fs.readFileSync(path.join(repoRoot, "src/routes/terminos.tsx"), "utf8");
  const priv = fs.readFileSync(path.join(repoRoot, "src/routes/privacidad.tsx"), "utf8");
  const legal = fs.readFileSync(path.join(repoRoot, "src/lib/legal.ts"), "utf8");

  assert.ok(legal.includes("LEGAL_VERSIONS"));
  assert.ok(legal.includes("2027-01-v1"));
  assert.ok(term.includes("LEGAL_VERSIONS.terms"));
  assert.ok(term.includes("Propiedad de los datos y propiedad intelectual"));
  assert.ok(term.includes("Limitación de responsabilidad deportiva"));
  assert.ok(term.includes("Disponibilidad, respaldos y terceros"));
  assert.ok(term.includes("LEGAL_CONTACT_EMAIL"));

  assert.ok(priv.includes("LEGAL_VERSIONS.privacy"));
  assert.ok(priv.includes("Propiedad de los datos, respaldos y subprocesadores"));
  assert.ok(priv.includes("LEGAL_CONTACT_EMAIL"));
});

await test("_authenticated/route.tsx exige re-aceptación bloqueante y limpia almacenamiento al cerrar sesión", () => {
  const routeSrc = fs.readFileSync(
    path.join(repoRoot, "src/routes/_authenticated/route.tsx"),
    "utf8"
  );
  const modalSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/legal/LegalReacceptanceModal.tsx"),
    "utf8"
  );
  assert.ok(routeSrc.includes("checkPendingLegalAcceptances"));
  assert.ok(routeSrc.includes("LegalReacceptanceModal"));
  assert.ok(routeSrc.includes("clearSensitiveClientStorage()"));
  assert.ok(modalSrc.includes("onEscapeKeyDown"));
});

await test("validateImportFile bloquea extensiones peligrosas, archivos vacíos y tamaños excesivos", () => {
  assert.equal(
    validateImportFile({ name: "torneo.hy3", size: 1024 }, { allowedExtensions: [".hy3", ".zip"] }),
    ".hy3"
  );
  assert.throws(
    () => validateImportFile({ name: "malware.exe", size: 512 }, { allowedExtensions: [".hy3", ".zip"] }),
    /Formato no permitido/
  );
  assert.throws(
    () => validateImportFile({ name: "vacio.hy3", size: 0 }, { allowedExtensions: [".hy3"] }),
    /está vacío/
  );
  assert.throws(
    () =>
      validateImportFile(
        { name: "gigante.hy3", size: IMPORT_MAX_BYTES.textSwim + 1 },
        { allowedExtensions: [".hy3"] }
      ),
    /supera el límite máximo/
  );
});

await test("vercel.json mantiene las 6 cabeceras de seguridad y no existen secretos VITE_ en src/", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(repoRoot, "vercel.json"), "utf8")) as {
    headers: Array<{ headers: Array<{ key: string; value: string }> }>;
  };
  const globalHeaders = vercel.headers[0]?.headers ?? [];
  const keys = new Set(globalHeaders.map((h) => h.key));

  for (const required of [
    "Content-Security-Policy",
    "Strict-Transport-Security",
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
  ]) {
    assert.ok(keys.has(required), `Falta cabecera ${required} en vercel.json`);
  }

  // Verificar ausencia de VITE_SUPABASE_SERVICE_ROLE_KEY en src/ (excluyendo archivos de test)
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "test") return [];
        return walk(full);
      }
      return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
    });
  for (const file of walk(path.join(repoRoot, "src"))) {
    const content = fs.readFileSync(file, "utf8");
    assert.ok(
      !/VITE_[A-Z0-9_]*(SERVICE_ROLE|RESEND_API_KEY|CRON_SECRET)/i.test(content),
      `Exposición prohibida de secreto VITE_ en ${file}`
    );
  }
});

await test("delete-athlete.tsx invoca forget_athlete_permanently y sentry.ts enmascara fechas/IDs", () => {
  const delSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/delete-athlete.tsx"),
    "utf8"
  );
  const sentrySrc = fs.readFileSync(path.join(repoRoot, "src/lib/sentry.ts"), "utf8");

  assert.ok(delSrc.includes("forget_athlete_permanently"));
  assert.ok(sentrySrc.includes("[fecha]"));
  assert.ok(sentrySrc.includes("[id]"));
});

await test("clear-client-storage.ts define limpieza de borradores de asistencia, cronómetro, ADAEL y filtros", () => {
  const clearSrc = fs.readFileSync(
    path.join(repoRoot, "src/lib/clear-client-storage.ts"),
    "utf8"
  );
  assert.ok(clearSrc.includes("swim_lane_coach_attendance_queue_v1"));
  assert.ok(clearSrc.includes("swim_lane_coach_attendance_draft_v1"));
  assert.ok(clearSrc.includes("swim_lane_coach_offline_timing_queue"));
  assert.ok(clearSrc.includes("adael_athletes_2026_store"));
  assert.ok(clearSrc.includes("swim-filters-"));
  assert.ok(clearSrc.includes("slc-campaign"));
});

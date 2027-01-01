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

await test("privacidad.tsx y terminos.tsx cubren LOPNNA, COPPA, GDPR-K, roles SaaS y datos sensibles", () => {
  const priv = fs.readFileSync(path.join(repoRoot, "src/routes/privacidad.tsx"), "utf8");
  const term = fs.readFileSync(path.join(repoRoot, "src/routes/terminos.tsx"), "utf8");

  assert.ok(priv.includes("Responsable del Tratamiento"));
  assert.ok(priv.includes("Encargado / Procesador de Datos"));
  assert.ok(priv.includes("LOPNNA"));
  assert.ok(priv.includes("COPPA"));
  assert.ok(priv.includes("GDPR-K"));
  assert.ok(priv.includes("para_classification"));
  assert.ok(priv.includes("no es un sistema de historias clínicas"));
  assert.ok(priv.includes("padres, madres o representantes legales"));

  assert.ok(term.includes("LOPNNA"));
  assert.ok(term.includes("menor de 18 años"));
  assert.ok(term.includes("diagnósticos médicos"));
  assert.ok(term.includes("indemne"));
});

await test("demo-data.ts reemplaza ejemplos médicos por etiquetas administrativas neutras", () => {
  const demo = fs.readFileSync(path.join(repoRoot, "src/lib/demo-data.ts"), "utf8");
  assert.ok(!/Reposo m[eé]dico/i.test(demo));
  assert.ok(demo.includes("Ausencia justificada"));
});

await test("attendance.tsx muestra placeholder y ayuda prohibiendo diagnósticos médicos", () => {
  const att = fs.readFileSync(path.join(repoRoot, "src/routes/_authenticated/attendance.tsx"), "utf8");
  assert.ok(att.includes("ATTENDANCE_NOTES_PLACEHOLDER"));
  const rules = fs.readFileSync(path.join(repoRoot, "src/lib/roster-rules.ts"), "utf8");
  assert.ok(
    rules.includes(
      "Solo notas administrativas breves (ej. Ausencia justificada). No ingreses diagnósticos médicos ni datos clínicos sensibles."
    )
  );
});

await test("formularios de atletas y migración 0061 implementan consentimiento parental", () => {
  const m0061 = fs.readFileSync(
    path.join(repoRoot, "drizzle/migrations/0061_minor_parental_consent.sql"),
    "utf8"
  );
  assert.ok(m0061.includes("parental_consent_confirmed boolean NOT NULL DEFAULT false"));
  assert.ok(m0061.includes("parental_consent_at timestamptz NULL"));

  for (const rel of [
    "src/components/new-athlete.tsx",
    "src/routes/_authenticated/athletes.$id.tsx",
    "src/components/quick-athlete-entry.tsx",
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.ok(src.includes("isMinorBirthDate"), `${rel} debe detectar menores de 18 años`);
    assert.ok(src.includes("PARENTAL_CONSENT_DECLARATION"), `${rel} debe mostrar la declaración parental`);
    assert.ok(src.includes("parental_consent_confirmed"), `${rel} debe persistir parental_consent_confirmed`);
  }
});

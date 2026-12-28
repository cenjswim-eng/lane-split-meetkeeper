import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const srcRoot = path.resolve(__dirname, "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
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
});

const { sanitizeImportedText, toSafeImportErrorMessage } = await import("../lib/hytek/hytekImportShield.ts");
const { parseHy3 } = await import("../lib/hytek/hy3.ts");

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("sanitizeImportedText strips XSS scripts, HTML tags, event handlers, control chars, and prototype keys", () => {
  assert.equal(sanitizeImportedText("<script>alert(1)</script>Juan Perez"), "Juan Perez");
  assert.equal(sanitizeImportedText("<img src=x onerror=alert(1)>Club Lara"), "Club Lara");
  assert.equal(sanitizeImportedText("javascript:alert(1)Ana"), "alert(1)Ana");
  assert.equal(sanitizeImportedText("Pedro\x00\x07\r\nRojas"), "Pedro Rojas");
  assert.equal(sanitizeImportedText("__proto__"), "");
  assert.equal(sanitizeImportedText("constructor"), "");
});

test("toSafeImportErrorMessage scrubs local filesystem paths and stack traces", () => {
  const err = new Error("ENOENT C:\\Users\\admin\\secret\\file.hy3\n    at Object.read (/Users/dev/app/index.ts:44)");
  const safe = toSafeImportErrorMessage(err);
  assert.equal(safe.includes("C:\\Users"), false);
  assert.equal(safe.includes("/Users/"), false);
  assert.equal(safe.includes("\n"), false);
  assert.ok(safe.includes("[ruta]"));
});

test("parseHy3 sanitizes XSS payloads embedded inside B1/C1/D1 records", () => {
  const b1 = ("B1<script>x</script>Estadal 2026".padEnd(47, " ") + "Piscina<img src=x>".padEnd(45, " ") + "0615202606172026").padEnd(128, " ") + "00";
  const c1 = "C1JSWIM<b>Club JSwim</b>".padEnd(128, " ") + "00";
  const d1 = ("D1M    1" + "Perez<script>".padEnd(20, " ") + "Juan<b>".padEnd(20, " ")).padEnd(88, " ") + "05142010".padEnd(40, " ") + "00";
  const parsed = parseHy3(`${b1}\r\n${c1}\r\n${d1}\r\n`);
  assert.equal(parsed.meet.name, "Estadal 2026");
  assert.equal(parsed.meet.location, "Piscina");
  assert.equal(parsed.athletes[0]?.lastName, "Perez");
  assert.equal(parsed.athletes[0]?.firstName, "Juan");
});

test("vercel.json, public/_redirects, .gitignore, .env.example, and Edge Function CORS pass AppSec checks", () => {
  const vercelRaw = fs.readFileSync(path.join(repoRoot, "vercel.json"), "utf8");
  const vercel = JSON.parse(vercelRaw) as {
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    rewrites: Array<{ source: string; destination: string }>;
  };
  const hdrs = Object.fromEntries(vercel.headers[0]!.headers.map((h) => [h.key, h.value]));
  assert.equal(hdrs["X-Frame-Options"], "DENY");
  assert.equal(hdrs["X-Content-Type-Options"], "nosniff");
  assert.equal(hdrs["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.ok(hdrs["Strict-Transport-Security"]?.includes("max-age=63072000"));
  assert.ok(hdrs["Permissions-Policy"]?.includes("camera=()"));
  assert.equal(hdrs["Content-Security-Policy"]?.includes("*.supabase.co"), false);
  assert.ok(
    hdrs["Content-Security-Policy"]?.includes(
      "https://c--7d9d2da2-a270-4bae-bf7a-ae81808eb021-prod.lovable.cloud"
    )
  );
  assert.ok(
    hdrs["Content-Security-Policy"]?.includes(
      "wss://c--7d9d2da2-a270-4bae-bf7a-ae81808eb021-prod.lovable.cloud"
    )
  );
  assert.ok(hdrs["Content-Security-Policy"]?.includes("blob:"));
  assert.ok(hdrs["Content-Security-Policy"]?.includes("https://fonts.googleapis.com"));
  assert.ok(hdrs["Content-Security-Policy"]?.includes("https://fonts.gstatic.com"));
  assert.ok(hdrs["Content-Security-Policy"]?.includes("https://*.ingest.sentry.io"));
  assert.equal(vercel.rewrites[0]?.source, "/(.*)");
  assert.equal(vercel.rewrites[0]?.destination, "/index.html");

  const redirects = fs.readFileSync(path.join(repoRoot, "public", "_redirects"), "utf8").trim();
  assert.equal(redirects, "/* /index.html 200");

  const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
  assert.ok(gitignore.includes(".env.*"));
  assert.ok(gitignore.includes("!.env.example"));

  const envExample = fs.readFileSync(path.join(repoRoot, ".env.example"), "utf8");
  assert.ok(envExample.includes("VITE_SENTRY_DSN="));
  assert.equal(/SUPABASE_SERVICE_ROLE_KEY\s*=/.test(envExample), false);

  const edgeFn = fs.readFileSync(
    path.join(repoRoot, "supabase", "functions", "check-expiring-subscriptions", "index.ts"),
    "utf8"
  );
  assert.equal(edgeFn.includes('"Access-Control-Allow-Origin": "*"'), false);
  assert.ok(edgeFn.includes("https://swimlanecoach.app"));
  assert.ok(edgeFn.includes("safeCompareSecret"));
});

console.log(`\n${passed}/${passed} AppSec shield unit tests passed.`);

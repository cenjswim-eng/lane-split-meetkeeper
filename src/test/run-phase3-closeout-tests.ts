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

await test("router.tsx configures controlled QueryClient retries without retrying 4xx", () => {
  const src = fs.readFileSync(path.join(repoRoot, "src/router.tsx"), "utf8");
  assert.ok(src.includes("defaultOptions"));
  assert.ok(src.includes("shouldRetryQueryError"));
  assert.ok(src.includes("status >= 400 && status < 500"));
  assert.ok(src.includes("failureCount < 2"));
  assert.ok(src.includes("mutations: {"));
  assert.ok(src.includes("retry: 0"));
});

await test("supabase client.ts applies AbortSignal.timeout in fetch wrapper", () => {
  const src = fs.readFileSync(path.join(repoRoot, "src/integrations/supabase/client.ts"), "utf8");
  assert.ok(src.includes("AbortSignal.timeout"));
  assert.ok(src.includes("DEFAULT_SUPABASE_FETCH_TIMEOUT_MS"));
  assert.ok(src.includes("LONG_SUPABASE_FETCH_TIMEOUT_MS"));
  assert.ok(src.includes("buildRequestSignal"));
});

await test("demo includes simulated multi-lane stopwatch and Hy-Tek dry-run importer with zero Supabase writes", () => {
  const demoSrc = fs.readFileSync(path.join(repoRoot, "src/routes/demo.tsx"), "utf8");
  const toolsSrc = fs.readFileSync(path.join(repoRoot, "src/components/demo-pool-tools.tsx"), "utf8");

  assert.ok(demoSrc.includes("DemoMultiLaneStopwatch"));
  assert.ok(demoSrc.includes("DemoHytekDryRunImporter"));
  assert.ok(!demoSrc.includes("supabase"));
  assert.ok(!toolsSrc.includes("supabase.from"));
  assert.ok(!toolsSrc.includes("supabase.rpc"));
  assert.ok(toolsSrc.includes("parseUniversalHytekPackage"));
  assert.ok(toolsSrc.includes("exportToHy3"));
});

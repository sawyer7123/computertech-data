import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handle } from "../src/index.js";
import { summarizeBench, summarizeFixes, trim } from "../src/stats.js";

// Minimal D1 look-alike over node:sqlite
function d1() {
  const db = new DatabaseSync(":memory:"); db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  return { prepare: (sql) => { const st = db.prepare(sql); return { bind: (...a) => ({
    run: async () => { const r = st.run(...a); return { meta: { changes: Number(r.changes) } }; },
    first: async () => st.get(...a) ?? null,
    all: async () => ({ results: st.all(...a) }) }) }; }, _db: db };
}
const ORIGIN = "https://computertech.co";
const call = (env, path, body, { ip = "1.1.1.1", origin = ORIGIN, method = "POST", now = 1_800_000_000 } = {}) =>
  handle(new Request("https://api.test" + path, { method, headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...(origin ? { origin } : {}) }, body: body && JSON.stringify(body) }), env, now);
const good = { gpu: "RTX 3060", model: "SmolLM2-360M-Instruct-q4f16_1-MLC", tps: 120, os: "Windows", browser: "Chrome", vendor: "nvidia", arch: "ampere" };

test("stores a valid benchmark and rejects bad input", async () => {
  const env = { DB: d1(), SALT: "s" };
  assert.equal((await call(env, "/v1/bench", good)).status, 200);
  assert.equal((await call(env, "/v1/bench", { ...good, gpu: "Fake GPU 9000" }, { ip: "2.2.2.2" })).status, 422);
  assert.equal((await call(env, "/v1/bench", { ...good, tps: 99999 }, { ip: "3.3.3.3" })).status, 422);
  assert.equal((await call(env, "/v1/bench", { ...good, model: "Llama" }, { ip: "4.4.4.4" })).status, 422);
  assert.equal((await call(env, "/v1/bench", good, { ip: "5.5.5.5", origin: "https://evil.example" })).status, 403);
  assert.equal((await call(env, "/v1/bench", good, { ip: "6.6.6.6", origin: null })).status, 403);
});

test("same visitor cannot submit the same card twice in a day", async () => {
  const env = { DB: d1(), SALT: "s" };
  assert.equal((await call(env, "/v1/bench", good)).status, 200);
  assert.equal((await call(env, "/v1/bench", good)).status, 409);
  assert.equal((await call(env, "/v1/bench", good, { now: 1_800_000_000 + 86400 })).status, 200);
});

test("rate limit: 30 writes per hour per visitor", async () => {
  const env = { DB: d1(), SALT: "s" };
  const names = ["RTX 3060", "RTX 3070", "RTX 3080", "RTX 3090", "RTX 4060", "RTX 4070"];
  let last; for (let i = 0; i < 31; i++) last = await call(env, "/v1/fix", { errorId: "gpu-cuda-out-of-memory", worked: true, source: "agent" }, { origin: null, now: 1_800_000_000 + i });
  // dedupe hits first (409) after the first vote, but the counter still climbs to the limit
  assert.equal(last.status, 429); void names;
});

test("outlier is rejected once there are 5+ samples", async () => {
  const env = { DB: d1(), SALT: "s" };
  for (let i = 0; i < 6; i++) assert.equal((await call(env, "/v1/bench", { ...good, tps: 100 + i }, { ip: "9.9.9." + i })).status, 200);
  assert.equal((await call(env, "/v1/bench", { ...good, tps: 700 }, { ip: "8.8.8.8" })).status, 422);
  assert.equal((await call(env, "/v1/bench", { ...good, tps: 5 }, { ip: "8.8.8.9" })).status, 422);
  assert.equal((await call(env, "/v1/bench", { ...good, tps: 110 }, { ip: "8.8.8.10" })).status, 200);
});

test("fix feedback: validates id, accepts agents without Origin, no IP stored", async () => {
  const env = { DB: d1(), SALT: "s" };
  assert.equal((await call(env, "/v1/fix", { errorId: "nope", worked: true })).status, 422);
  assert.equal((await call(env, "/v1/fix", { errorId: "gpu-cuda-out-of-memory", worked: "yes" })).status, 422);
  assert.equal((await call(env, "/v1/fix", { errorId: "gpu-cuda-out-of-memory", worked: false, os: "Linux", gpuFamily: "nvidia-rtx-30", step: 2, source: "agent" }, { origin: null })).status, 200);
  const rows = env.DB._db.prepare("SELECT * FROM fixfb").all(); assert.equal(rows.length, 1);
  const dump = JSON.stringify(env.DB._db.prepare("SELECT * FROM seen").all()) + JSON.stringify(rows);
  assert.ok(!dump.includes("1.1.1.1"));
});

test("export aggregates", async () => {
  const env = { DB: d1(), SALT: "s" };
  for (let i = 0; i < 4; i++) await call(env, "/v1/bench", { ...good, tps: 100 + i * 10 }, { ip: "7.7.7." + i });
  for (let i = 0; i < 5; i++) await call(env, "/v1/fix", { errorId: "gpu-cuda-out-of-memory", worked: i < 4, os: "Windows", gpuFamily: "nvidia-rtx-30" }, { ip: "6.6.6." + i, origin: ORIGIN });
  const r = await (await call(env, "/v1/export", null, { method: "GET", origin: null })).json();
  assert.equal(r.benchmarks[0].samples, 4); assert.equal(r.benchmarks[0].tokensPerSec.median, 115);
  assert.equal(r.fixes[0].votes, 5); assert.equal(r.fixes[0].rate, 0.8); assert.equal(r.fixes[0].byOs.Windows.votes, 5);
});

test("stats: trim and wilson", () => {
  assert.deepEqual(trim([100, 101, 99, 100, 102, 5000]).includes(5000), false);
  const f = summarizeFixes([{ error_id: "a", worked: 1, os: "x", gpu_family: "y", step: null, source: "web", ts: 1 }, { error_id: "a", worked: 1, os: "x", gpu_family: "y", step: null, source: "web", ts: 1 }]);
  assert.ok(f[0].rateLowerBound < 0.5 && f[0].rate === 1);
  assert.equal(summarizeBench([]).length, 0);
});

test("Local AI Lab models need a valid, fresh, single-use run nonce", async () => {
  const env = { DB: d1(), SALT: "s" }, model = "Llama-3.2-3B-Instruct-q4f16_1-MLC", T = 1_800_000_000;
  const n = await (await call(env, "/v1/nonce?model=" + model, null, { method: "GET", now: T })).json();
  assert.match(n.nonce, /^\d+\.[0-9a-f]{18}\.[0-9a-f]{32}$/);
  const run = { ...good, model, tps: 50, nonce: n.nonce, tokens: 256, e2e: 6.12, ttft: 1, gpuSource: "auto" };
  assert.equal((await call(env, "/v1/bench", { ...run, nonce: undefined }, { ip: "7.0.0.1", now: T + 60 })).status, 422);
  assert.equal((await call(env, "/v1/bench", { ...run, nonce: n.nonce.slice(0, -1) + "0" }, { ip: "7.0.0.2", now: T + 60 })).status, 422);
  assert.equal((await call(env, "/v1/bench", run, { ip: "7.0.0.3", now: T + 3 })).status, 422, "faster than the run itself");
  assert.equal((await call(env, "/v1/bench", { ...run, tps: 200 }, { ip: "7.0.0.4", now: T + 60 })).status, 422, "tps inconsistent with tokens/time");
  assert.equal((await call(env, "/v1/bench", run, { ip: "7.0.0.5", now: T + 4 * 3600 })).status, 422, "expired");
  assert.equal((await call(env, "/v1/bench", { ...run, model: "Llama-3.1-8B-Instruct-q4f16_1-MLC" }, { ip: "7.0.0.6", now: T + 60 })).status, 422, "nonce bound to model");
  assert.equal((await call(env, "/v1/bench", run, { ip: "7.0.0.7", now: T + 60 })).status, 200);
  assert.equal((await call(env, "/v1/bench", run, { ip: "7.0.0.8", now: T + 61 })).status, 409, "nonce reused");
  assert.equal((await call(env, "/v1/nonce?model=Nope", null, { method: "GET", now: T })).status, 422);
});

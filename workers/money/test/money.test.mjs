import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { handle } from "../src/index.js";
import { summary } from "../src/summary.js";
import { getRate } from "../src/fx.js";
import { checkLink } from "../src/linkcheck.js";
import {
  normalizeAwin, normalizeImpact, normalizePartnerStack, normalizeFirstPromoter,
  collectImpact, collectPartnerStack
} from "../src/collectors.js";

function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  return { prepare: (sql) => { const st = db.prepare(sql); return { bind: (...a) => ({
    run: async () => { const r = st.run(...a); return { meta: { changes: Number(r.changes) } }; },
    first: async () => st.get(...a) ?? null,
    all: async () => ({ results: st.all(...a) }) }) }; }, _db: db };
}

const now = Date.parse("2026-07-14T18:00:00Z");
const ts = Math.floor(now / 1000);
const setup = () => ({ DB: d1(), CLICK_KEY: "test-click", ADMIN_TOKEN: "test-write", DASH_TOKEN: "test-read" });
const earning = { network: "direct", program: "Pictory", external_id: "sale-1",
  ts, amount: 25, currency: "CAD", status: "pending" };

function request(env, path, data, key, time = now) {
  const headers = {};
  if (key) {
    if (path === "/v1/click") headers["x-ct-key"] = key;
    else headers.Authorization = `Bearer ${key}`;
  }
  return handle(new Request(`https://example.test${path}`, {
    method: data === undefined ? "GET" : "POST", headers,
    body: data === undefined ? undefined : JSON.stringify(data)
  }), env, time);
}

function stub(t, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  t.after(() => { globalThis.fetch = original; });
}

test("click authentication, validation, privacy and bot counts", async () => {
  const env = setup();
  const click = (r, key = env.CLICK_KEY) => request(env, "/v1/click", r, key);
  const data = { slug: "pictory", page: "/review/?secret=1#fragment", verified: 1 };
  assert.equal((await click(data, "bad")).status, 401);
  assert.equal((await click({ ...data, slug: "INVALID" })).status, 400);
  assert.equal((await click({ ...data, page: "https://elsewhere.test" })).status, 400);
  assert.equal((await click({ ...data, page: "/" + "a".repeat(1100) })).status, 413);
  assert.equal((await click(data)).status, 204);
  assert.equal((await click({ ...data, bot: 1 })).status, 204);
  assert.equal(env.DB._db.prepare("SELECT page FROM clicks").get().page, "/review/");
  const s = await summary(env.DB, now);
  assert.equal(s.clicks.d30, 1);
  assert.equal(s.clicks.bots_filtered_30d, 1);
  assert.equal(s.by_page[0].clicks_30d, 1);
  assert.ok(!s.idle_links.includes("pictory"));
});

test("separate admin credentials, missing secrets fail closed", async () => {
  const env = setup();
  for (const path of ["/admin/summary", "/admin/export.csv"]) {
    assert.equal((await request(env, path, undefined, env.ADMIN_TOKEN)).status, 401);
    assert.equal((await request(env, path, undefined, env.DASH_TOKEN)).status, 200);
  }
  assert.equal((await request(env, "/admin/earning", earning, env.DASH_TOKEN)).status, 401);
  delete env.DASH_TOKEN;
  assert.equal((await request(env, "/admin/summary", undefined, "undefined")).status, 401);
  assert.equal((await request(env, "/unknown")).status, 404);
  assert.equal((await request(env, "/v1/links")).headers.get("cache-control"), "public, max-age=3600");
});

test("upsert updates status, rejects invalid batches and exports safe CSV", async () => {
  const env = setup();
  const write = data => request(env, "/admin/earning", data, env.ADMIN_TOKEN);
  assert.equal((await write([earning, { ...earning, status: "invalid" }])).status, 400);
  assert.equal((await write(earning)).status, 200);
  assert.equal((await write({ ...earning, status: "paid", amount: 30, note: "=SUM(1,2)" })).status, 200);
  const rows = env.DB._db.prepare("SELECT * FROM earnings").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "paid");
  assert.equal(rows[0].amount_cad, 30);
  const csv = await (await request(env, "/admin/export.csv", undefined, env.DASH_TOKEN)).text();
  assert.match(csv, /"'\=SUM\(1,2\)"/);
});

test("network normalizers", () => {
  const date = new Date(now).toISOString();
  const awin = normalizeAwin({ id: 8, advertiserId: 42, commissionStatus: "approved",
    commissionAmount: { amount: "12.34", currency: "USD" }, transactionDate: date,
    clickRefs: { clickRef: "hosting" }, paidToPublisher: true }, { 42: "DigitalOcean" });
  assert.equal(awin.status, "paid");
  assert.equal(awin.program, "DigitalOcean");
  assert.equal(awin.page, "hosting");
  assert.equal(awin.amount, 12.34);
  const impact = normalizeImpact({ Id: "A", CampaignName: "Symphony", Payout: "9.50",
    Currency: "USD", State: "REVERSED", EventDate: date, SubId1: "review" });
  assert.equal(impact.status, "reversed");
  assert.equal(impact.amount, 9.5);
  assert.equal(impact.page, "review");
  const ps = normalizePartnerStack({ key: "r1", amount: 1205, currency: "usd",
    status: "approved", created_at: now, partnership: { company: { name: "RunPod" } } });
  assert.equal(ps.amount, 12.05);
  assert.equal(ps.program, "RunPod");
  assert.equal(ps.ts, ts);
  const fp = normalizeFirstPromoter({ id: 8, amount: 1500, currency: "USD",
    status: "denied", created_at: date }, "higgsfield");
  assert.equal(fp.amount, 15);
  assert.equal(fp.external_id, "higgsfield:8");
  assert.equal(fp.status, "reversed");
});

test("Impact and PartnerStack pagination", async t => {
  let n = 0;
  stub(t, async url => {
    n++;
    const u = new URL(url);
    if (u.hostname === "api.impact.com") return Response.json({
      Actions: [{ Id: String(n), CampaignName: "Symphony", Payout: "1",
        Currency: "CAD", State: "APPROVED", EventDate: new Date(now).toISOString() }],
      "@nextpageuri": n === 1 ? "/Mediapartners/acct/Actions?Page=2" : ""
    });
    if (n === 4) assert.equal(u.searchParams.get("starting_after"), "3");
    return Response.json({ data: { items: [{ key: String(n), amount: 100,
      currency: "CAD", status: "paid", created_at: now }], has_more: n === 3 } });
  });
  assert.equal((await collectImpact({ IMPACT_SID: "acct", IMPACT_TOKEN: "test" }, now)).length, 2);
  assert.equal((await collectPartnerStack({ PARTNERSTACK_KEY: "test" }, now)).length, 2);
});

test("FX uses prior business day, caches and handles CAD locally", async t => {
  const db = d1();
  let calls = 0;
  stub(t, async () => {
    calls++;
    return Response.json({ observations: [
      { d: "2026-07-09", FXUSDCAD: { v: "1.33" } },
      { d: "2026-07-10", FXUSDCAD: { v: "1.36" } },
      { d: "2026-07-13", FXUSDCAD: { v: "1.38" } }
    ] });
  });
  assert.equal(await getRate(db, "CAD", "2026-07-12"), 1);
  assert.equal(await getRate(db, "USD", "2026-07-12"), 1.36);
  assert.equal(await getRate(db, "USD", "2026-07-12"), 1.36);
  assert.equal(calls, 1);
});

test("Edmonton summer and winter boundaries, reversals and page tags", async () => {
  const env = setup();
  const sale = (id, date, amount, status = "approved") => ({
    ...earning, external_id: id, ts: Date.parse(date) / 1000, amount, status, page: "ai-review"
  });
  const rows = [
    sale("a", "2026-07-01T05:59:59Z", 10),
    sale("b", "2026-07-01T06:00:00Z", 20, "paid"),
    sale("c", "2026-07-02T00:00:00Z", 100, "reversed"),
    sale("d", "2026-01-01T06:59:59Z", 40),
    sale("e", "2026-01-01T07:00:00Z", 5, "pending")
  ];
  await request(env, "/admin/earning", rows, env.ADMIN_TOKEN);
  await request(env, "/v1/click", { slug: "pictory", page: "/ai-review/", verified: 1 }, env.CLICK_KEY);
  const s = await summary(env.DB, now);
  assert.deepEqual({ ...s.totals }, { month_cad: 20, last_month_cad: 10,
    ytd_cad: 35, pending_cad: 5, paid_cad: 20, all_time_cad: 75 });
  assert.equal(s.monthly.length, 12);
  assert.equal(s.monthly.at(-1).cad, 20);
  assert.equal(s.by_page[0].earnings_cad_90d, 30);
});

test("scheduled continues after a failed collector and never logs its secret", async t => {
  const env = { ...setup(), AWIN_TOKEN: "sensitive-test-token", AWIN_PUBLISHER_ID: "9",
    PARTNERSTACK_KEY: "test" };
  stub(t, async url => {
    const host = new URL(url).hostname;
    if (host === "api.awin.com") throw new Error(env.AWIN_TOKEN);
    if (host === "api.partnerstack.com") return Response.json({ items: [{
      key: "r", amount: 500, currency: "CAD", created_at: now,
      status: "paid", company: { name: "RunPod" }
    }] });
    return new Response("OK");
  });
  await worker.scheduled({ scheduledTime: now }, env, { waitUntil() {} });
  const runs = env.DB._db.prepare("SELECT * FROM runs").all();
  assert.equal(runs.find(r => r.job === "awin").ok, 0);
  assert.equal(runs.find(r => r.job === "partnerstack").ok, 1);
  assert.equal(runs.find(r => r.job === "impact").detail, "skipped: no key");
  assert.ok(runs.some(r => r.job === "prune"));
  assert.ok(!JSON.stringify(runs).includes(env.AWIN_TOKEN));
  assert.equal(env.DB._db.prepare("SELECT amount_cad FROM earnings").get().amount_cad, 5);
});

test("link checker rejects an unrelated redirect without attribution", async t => {
  stub(t, async () => ({ status: 200, url: "https://unrelated.test/" }));
  const result = await checkLink({ url: "https://brand.test/?via=abc" });
  assert.equal(result.ok, 0);
});

test("verified clicks lead; raw hits and bots are counted apart", async () => {
  const env = setup();
  const click = r => request(env, "/v1/click", r, env.CLICK_KEY);
  await click({ slug: "pictory", page: "/pictory-ai-review/", verified: 1 });
  await click({ slug: "pictory", page: "/(external)" });
  await click({ slug: "pictory", page: "/fake-page/" });
  await click({ slug: "byword", page: "/(external)", bot: 1, verified: 1 });
  assert.equal((await click({ slug: "byword", page: "/x/", verified: "yes" })).status, 400);
  const s = await summary(env.DB, now);
  assert.deepEqual([s.clicks.today, s.clicks.d7, s.clicks.d30], [1, 1, 1]);
  assert.equal(s.clicks.raw_d30, 2);
  assert.equal(s.clicks.bots_filtered_30d, 1);
  assert.equal(env.DB._db.prepare("SELECT verified FROM clicks WHERE bot=1").get().verified, 0);
  assert.deepEqual(s.by_page.map(p => p.page), ["/pictory-ai-review/"]);
  const pictory = s.by_program.find(p => p.program === "Pictory");
  assert.equal(pictory.clicks_30d, 1);
  assert.equal(pictory.raw_30d, 2);
  assert.ok(s.idle_links.includes("byword"));
});

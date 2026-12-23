import links from "../links.json" with { type: "json" };

const DAY = 86400;
// Page recorded when a click has no computertech.co referrer (see wp/ct-money.php).
export const EXTERNAL = "/(external)";
const zone = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton", year: "numeric", month: "2-digit",
  day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  hourCycle: "h23"
});

function parts(ms) {
  return Object.fromEntries(zone.formatToParts(ms)
    .filter(x => x.type !== "literal").map(x => [x.type, Number(x.value)]));
}

// Resolve local midnight using the offset at the boundary, including DST.
function midnight(year, month, day = 1) {
  const target = Date.UTC(year, month - 1, day);
  let ms = target;
  for (let i = 0; i < 2; i++) {
    const p = parts(ms);
    ms += target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return ms / 1000;
}

const money = n => Math.round((Number(n) || 0) * 100) / 100;
export const tag = path => String(path).toLowerCase().replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "home";

export async function summary(db, now = Date.now()) {
  const ts = Math.floor(now / 1000);
  const { year, month, day } = parts(now);
  const today = midnight(year, month, day);
  const current = midnight(year, month);
  const previous = midnight(year, month - 1);
  const january = midnight(year, 1);
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
  const first = (sql, ...args) => db.prepare(sql).bind(...args).first();

  const totals = await first(`SELECT
    sum(CASE WHEN ts>=? THEN amount_cad END) month_cad,
    sum(CASE WHEN ts>=? AND ts<? THEN amount_cad END) last_month_cad,
    sum(CASE WHEN ts>=? THEN amount_cad END) ytd_cad,
    sum(CASE WHEN status='pending' THEN amount_cad END) pending_cad,
    sum(CASE WHEN status='paid' THEN amount_cad END) paid_cad,
    sum(amount_cad) all_time_cad
    FROM earnings WHERE status!='reversed' AND ts<=?`,
    current, previous, current, january, ts);
  for (const k in totals) totals[k] = money(totals[k]);

  const clicks = await first(`SELECT
    count(CASE WHEN bot=0 AND ts>=? THEN 1 END) today,
    count(CASE WHEN bot=0 AND ts>=? THEN 1 END) d7,
    count(CASE WHEN bot=0 THEN 1 END) d30,
    count(CASE WHEN bot=0 AND page!=? AND ts>=? THEN 1 END) own_today,
    count(CASE WHEN bot=0 AND page!=? AND ts>=? THEN 1 END) own_d7,
    count(CASE WHEN bot=0 AND page!=? THEN 1 END) own_d30,
    count(CASE WHEN bot=0 AND page=? THEN 1 END) unknown_d30,
    count(CASE WHEN bot=1 THEN 1 END) bots_filtered_30d
    FROM clicks WHERE ts BETWEEN ? AND ?`, today, ts - 7 * DAY,
    EXTERNAL, today, EXTERNAL, ts - 7 * DAY, EXTERNAL, EXTERNAL, ts - 30 * DAY, ts);

  const programs = new Map(), pages = new Map();
  function program(name, network) {
    const link = links.find(l => l.slug === tag(name) || tag(l.brand) === tag(name));
    const slug = link?.slug ?? tag(name);
    const key = `${network}:${slug}`;
    if (!programs.has(key)) programs.set(key, {
      program: link?.brand ?? name, network, month_cad: 0, ytd_cad: 0,
      pending_cad: 0, clicks_30d: 0, clicks_own_30d: 0, earnings_count: 0
    });
    return programs.get(key);
  }
  function page(path) {
    const key = tag(path);
    if (!pages.has(key)) pages.set(key, {
      page: path, clicks_30d: 0, earnings_cad_90d: 0
    });
    return pages.get(key);
  }

  const active = new Set();
  for (const l of links.filter(l => l.status === "live")) program(l.brand, l.network);
  for (const c of await all(`SELECT slug,page,count(*) n FROM clicks
    WHERE bot=0 AND ts BETWEEN ? AND ? GROUP BY slug,page`, ts - 30 * DAY, ts)) {
    const l = links.find(l => l.slug === c.slug);
    active.add(c.slug);
    const p = program(c.slug, l?.network ?? "direct");
    p.clicks_30d += c.n;
    if (c.page !== EXTERNAL) { p.clicks_own_30d += c.n; page(c.page).clicks_30d += c.n; }
  }

  for (const r of await all(`SELECT program,network,count(*) n,
    sum(CASE WHEN ts>=? THEN amount_cad END) m,
    sum(CASE WHEN ts>=? THEN amount_cad END) y,
    sum(CASE WHEN status='pending' THEN amount_cad END) p
    FROM earnings WHERE status!='reversed' AND ts<=? GROUP BY program,network`,
    current, january, ts)) {
    const p = program(r.program, r.network);
    p.month_cad = money(p.month_cad + r.m);
    p.ytd_cad = money(p.ytd_cad + r.y);
    p.pending_cad = money(p.pending_cad + r.p);
    p.earnings_count += r.n;
  }

  for (const r of await all(`SELECT page,sum(amount_cad) cad FROM earnings
    WHERE status!='reversed' AND page IS NOT NULL AND ts BETWEEN ? AND ?
    GROUP BY page`, ts - 90 * DAY, ts)) {
    const p = page(r.page);
    p.earnings_cad_90d = money(p.earnings_cad_90d + r.cad);
  }

  const months = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 12 + i, 1));
    return { month: date.toISOString().slice(0, 7), start: midnight(year, month - 11 + i) };
  });
  const cases = months.map((_, i) => `WHEN ts>=? THEN ${i}`).reverse().join(" ");
  const sums = await all(`SELECT CASE ${cases} END AS bucket,sum(amount_cad) cad
    FROM earnings WHERE ts BETWEEN ? AND ? AND status!='reversed' GROUP BY bucket`,
    ...months.map(m => m.start).reverse(), months[0].start, ts);
  const monthly = months.map((m, i) => ({
    month: m.month, cad: money(sums.find(s => s.bucket === i)?.cad)
  }));
  const live = links.filter(l => l.status === "live").map(l => l.slug);
  const broken = await all("SELECT slug,status_code,final_url,note FROM linkcheck WHERE ok=0");
  const last_runs = await all(`SELECT job,ts,ok,detail FROM runs
    WHERE id IN (SELECT max(id) FROM runs GROUP BY job) ORDER BY id DESC`);
  const missing = await first(`SELECT count(*) n FROM earnings
    WHERE amount_cad IS NULL AND status!='reversed' AND ts<=?`, ts);
  if (missing.n) last_runs.unshift({
    job: "CAD conversion", ts, ok: 0, detail: `${missing.n} earnings awaiting exchange rates`
  });

  return {
    updated: new Date(now).toISOString(), currency: "CAD", totals, clicks, monthly,
    by_program: [...programs.values()].sort((a, b) => b.month_cad - a.month_cad || b.clicks_own_30d - a.clicks_own_30d),
    by_page: [...pages.values()].sort((a, b) =>
      b.clicks_30d - a.clicks_30d || b.earnings_cad_90d - a.earnings_cad_90d).slice(0, 25),
    idle_links: live.filter(slug => !active.has(slug)),
    broken_links: broken.filter(r => live.includes(r.slug)), last_runs,
    programs: links
  };
}

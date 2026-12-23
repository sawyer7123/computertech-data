const DAY = 86400000;
const iso = ms => new Date(ms).toISOString();
const day = ms => iso(ms).slice(0, 10);

function status(value) {
  switch (String(value).toLowerCase()) {
    case "approved": case "locked": return "approved";
    case "paid": case "paid_out": return "paid";
    case "declined": case "denied": case "deleted": case "reversed":
    case "rejected": case "cancelled": case "canceled": return "reversed";
    default: return "pending";
  }
}

function number(value) {
  if (!["string", "number"].includes(typeof value) || !String(value).trim())
    throw new Error("Missing amount");
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error("Invalid amount");
  return n;
}

function row(network, program, id, date, amount, currency, state, page) {
  return {
    network, program, external_id: id == null ? "" : String(id),
    ts: Math.floor((typeof date === "number" ? date : Date.parse(date)) / 1000),
    amount: number(amount), currency: String(currency ?? "").toUpperCase(),
    status: status(state), page: page || null
  };
}

export function normalizeAwin(x, advertisers = {}) {
  const state = status(x.commissionStatus);
  return row("awin", advertisers[x.advertiserId] ?? `awin-${x.advertiserId}`,
    x.id, x.transactionDate, x.commissionAmount.amount, x.commissionAmount.currency,
    x.paidToPublisher === true && state !== "reversed" ? "paid" : state,
    x.clickRefs?.clickRef);
}

export function normalizeImpact(x) {
  return row("impact", x.CampaignName, x.Id, x.EventDate, x.Payout,
    x.Currency, x.State, x.SubId1);
}

export function normalizePartnerStack(x) {
  const cents = number(x.amount);
  if (!Number.isSafeInteger(cents)) throw new Error("Invalid cents");
  return row("partnerstack",
    x.company?.name || x.partnership?.company?.name || x.description || "PartnerStack",
    x.key, number(x.created_at), cents / 100, x.currency, x.status,
    x.sid ?? x.sub_id);
}

export function normalizeFirstPromoter(x, program) {
  // v2 integer amount and amount_cents are assumed to be minor units.
  // Decimal amount and commission_amount are assumed to be major units.
  const cents = x.amount_cents != null || Number.isInteger(x.amount);
  const amount = number(x.amount_cents ?? x.amount ?? x.commission_amount);
  return row("firstpromoter", program, x.id == null ? null : `${program}:${x.id}`,
    x.created_at, cents ? amount / 100 : amount, x.currency ?? x.currency_code,
    x.status, x.sub_id);
}

async function get(url, authorization) {
  const res = await globalThis.fetch(url, {
    headers: { Authorization: authorization, Accept: "application/json" },
    redirect: "error", signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function list(items) {
  if (!Array.isArray(items)) throw new Error("Unexpected response");
  return items;
}

export async function collectAwin(env, now) {
  const publisher = encodeURIComponent(env.AWIN_PUBLISHER_ID);
  const url = new URL(`https://api.awin.com/publishers/${publisher}/transactions/`);
  url.search = new URLSearchParams({
    startDate: `${day(now - 29 * DAY)}T00:00:00`,
    endDate: `${day(now)}T23:59:59`, timezone: "UTC"
  });
  const advertisers = JSON.parse(env.AWIN_ADVERTISERS || "{}");
  const data = await get(url, `Bearer ${env.AWIN_TOKEN}`);
  return list(data).map(x => normalizeAwin(x, advertisers));
}

export async function collectImpact(env, now) {
  const origin = "https://api.impact.com";
  const path = `/Mediapartners/${encodeURIComponent(env.IMPACT_SID)}/Actions`;
  let url = new URL(path, origin);
  url.search = new URLSearchParams({
    ActionDateStart: iso(now - 30 * DAY), ActionDateEnd: iso(now), PageSize: "1000"
  });
  const auth = `Basic ${btoa(`${env.IMPACT_SID}:${env.IMPACT_TOKEN}`)}`;
  const rows = [], seen = new Set();
  while (url) {
    if (url.origin !== origin || url.pathname !== path || seen.has(url.href))
      throw new Error("Invalid pagination");
    seen.add(url.href);
    const data = await get(url, auth);
    rows.push(...list(data.Actions).map(normalizeImpact));
    url = data["@nextpageuri"] ? new URL(data["@nextpageuri"], origin) : null;
  }
  return rows;
}

export async function collectPartnerStack(env, now) {
  const url = new URL("https://api.partnerstack.com/api/v2/rewards");
  url.search = new URLSearchParams({ limit: "250", min_created: String(now - 30 * DAY) });
  const rows = [], seen = new Set();
  for (;;) {
    const data = await get(url, `Bearer ${env.PARTNERSTACK_KEY}`);
    const body = data.data ?? data;
    const items = list(body.items);
    rows.push(...items.map(normalizePartnerStack));
    if (!body.has_more) return rows;
    const cursor = items.at(-1)?.key;
    if (!cursor || seen.has(cursor)) throw new Error("Invalid cursor");
    seen.add(cursor);
    url.searchParams.set("starting_after", cursor);
  }
}

export async function collectFirstPromoter(key, program, now) {
  const rows = [], seen = new Set();
  const cutoff = Math.floor((now - 30 * DAY) / 1000);
  for (let page = 1; ; page++) {
    const url = `https://api.firstpromoter.com/api/v2/affiliate/commissions?per_page=100&page=${page}`;
    const data = await get(url, `Bearer ${key}`);
    const items = list(data.data ?? data);
    if (!items.length) return rows;
    if (seen.has(items[0].id)) throw new Error("Repeated page");
    seen.add(items[0].id);
    const batch = items.map(x => normalizeFirstPromoter(x, program));
    rows.push(...batch.filter(x => !(x.ts < cutoff)));
    // Assumes newest-first pagination.
    if (items.length < 100 || batch.every(x => x.ts < cutoff)) return rows;
  }
}

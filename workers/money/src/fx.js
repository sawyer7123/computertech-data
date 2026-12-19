const date = ms => new Date(ms).toISOString().slice(0, 10);

export async function getRate(db, currency, day) {
  if (currency === "CAD") return 1;
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Invalid currency");
  const cached = await db.prepare("SELECT cad FROM fx WHERE day=? AND currency=?")
    .bind(day, currency).first();
  if (cached) return cached.cad;

  const series = `FX${currency}CAD`;
  const start = date(Date.parse(day) - 7 * 86400000);
  const url = `https://www.bankofcanada.ca/valet/observations/${series}/json?start_date=${start}&end_date=${day}`;
  const res = await globalThis.fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error("FX unavailable");

  const { observations } = await res.json();
  const latest = observations.filter(o => o.d <= day && o.d >= start &&
    Number.isFinite(Number(o[series]?.v)) && Number(o[series].v) > 0)
    .sort((a, b) => b.d.localeCompare(a.d))[0];
  if (!latest) throw new Error("No FX observation");
  const rate = Number(latest[series].v);
  await db.prepare("INSERT OR REPLACE INTO fx(day,currency,cad) VALUES(?,?,?)")
    .bind(day, currency, rate).run();
  return rate;
}

export async function fillCAD(db, limit = 10) {
  const { results } = await db.prepare(`
    SELECT DISTINCT currency,date(ts,'unixepoch') AS day
    FROM earnings WHERE amount_cad IS NULL
    ORDER BY day DESC LIMIT ?`).bind(limit).all();
  let filled = 0, failed = 0;
  for (const { currency, day } of results) {
    try {
      const rate = await getRate(db, currency, day);
      const result = await db.prepare(`
        UPDATE earnings SET fx_rate=?,amount_cad=round(amount*?,2)
        WHERE amount_cad IS NULL AND currency=? AND date(ts,'unixepoch')=?`)
        .bind(rate, rate, currency, day).run();
      filled += result.meta.changes;
    } catch { failed++; }
  }
  return { filled, failed };
}

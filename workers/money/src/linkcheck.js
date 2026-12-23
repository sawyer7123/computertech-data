import links from "../links.json" with { type: "json" };

export async function checkLink(link) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const original = new URL(link.url);
    const res = await globalThis.fetch(original, {
      redirect: "follow", signal: controller.signal,
      headers: { "User-Agent": "ComputerTech-LinkCheck/1.0" }
    });
    const final = new URL(res.url || original.href);
    const host = original.hostname.replace(/^www\./, "");
    const branded = final.hostname === host || final.hostname.endsWith(`.${host}`);
    const tags = [...original.searchParams];
    const retained = tags.length > 0 &&
      tags.every(([key, value]) => final.searchParams.getAll(key).includes(value));
    const ok = res.status < 400 && (branded || retained);
    await res.body?.cancel().catch(() => {});
    return {
      ok: Number(ok), status_code: res.status, final_url: final.href,
      note: res.status >= 400 ? `HTTP ${res.status}` :
        !ok ? "Unexpected destination or missing tag" :
        tags.length && !retained ? "Brand host retained, tag consumed" : null
    };
  } catch {
    return { ok: 0, status_code: null, final_url: null,
      note: controller.signal.aborted ? "Timeout" : "Request failed" };
  } finally { clearTimeout(timer); }
}

export async function checkLinks(db, ts) {
  const live = links.filter(x => x.status === "live");
  let broken = 0;
  for (const link of live) {
    const r = await checkLink(link);
    if (!r.ok) broken++;
    await db.prepare(`INSERT OR REPLACE INTO linkcheck
      (slug,ts,ok,status_code,final_url,note) VALUES(?,?,?,?,?,?)`)
      .bind(link.slug, ts, r.ok, r.status_code, r.final_url, r.note).run();
  }
  return `${live.length} checked, ${broken} broken`;
}

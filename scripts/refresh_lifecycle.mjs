// Daily: cross-checks data/model-lifecycle.json against OpenRouter's public model list.
// - fills `listed` and `expirationDate` for curated entries that have an openrouterId
// - writes data/lifecycle-candidates.json: OpenRouter models with an announced expiration_date that are not curated yet (human review)
import { readFileSync, writeFileSync } from "node:fs";
const f = "data/model-lifecycle.json";
const lc = JSON.parse(readFileSync(f, "utf8"));
const r = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(20000) });
if (!r.ok) { console.error("openrouter", r.status); process.exit(0); }
const or = (await r.json()).data;
const byId = new Map(or.map((m) => [m.id, m]));
for (const e of lc.models) {
  if (!e.openrouterId) continue;
  const m = byId.get(e.openrouterId);
  e.listed = !!m;
  if (m?.expiration_date) e.expirationDate = m.expiration_date;
}
lc.updated = new Date().toISOString();
writeFileSync(f, JSON.stringify(lc, null, 1));
const known = new Set(lc.models.flatMap((e) => [e.openrouterId, e.id, ...(e.aliases || [])]));
const cand = or.filter((m) => m.expiration_date && !known.has(m.id)).map((m) => ({ openrouterId: m.id, name: m.name, expirationDate: m.expiration_date }));
writeFileSync("data/lifecycle-candidates.json", JSON.stringify({ updated: lc.updated, candidates: cand }, null, 1));
console.log("curated", lc.models.length, "candidates", cand.length);

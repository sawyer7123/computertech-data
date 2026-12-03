// Daily: builds data/trust.json (risk grades) for every directory entry with an npm package or repo. Free APIs only.
import { readFileSync, writeFileSync } from "node:fs";
import { checkLive } from "../packages/data/src/trust.js";
const dir = JSON.parse(readFileSync("data/directory.json", "utf8")).entries.filter((e) => e.npm || e.repo);
const out = {};
for (const e of dir) {
  const r = await checkLive({ npmPackage: e.npm, repo: e.repo, publisher: e.publisher });
  out[e.id] = { ...r, permissions: e.permissions || null, publisher: e.publisher || "community" };
  console.log(e.id, r.risk.grade, r.risk.score);
}
writeFileSync("data/trust.json", JSON.stringify({ updated: new Date().toISOString(), entries: out }, null, 1));

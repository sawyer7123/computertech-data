// Pulls daily aggregates from the crowd Worker and writes data/measured-speeds.json + data/fix-feedback.json.
// Needs CROWD_API_URL (repo variable). Skips quietly if it is not set yet.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const api = (process.env.CROWD_API_URL || "").replace(/\/$/, "");
if (!api) { console.log("CROWD_API_URL not set, skipping"); process.exit(0); }
const res = await fetch(api + "/v1/export", { signal: AbortSignal.timeout(20000) });
if (!res.ok) throw new Error("export failed " + res.status);
const d = await res.json();
if (!Array.isArray(d.benchmarks) || !Array.isArray(d.fixes)) throw new Error("unexpected export shape");
const day = new Date().toISOString().slice(0, 10);
function put(file, key, rows) {
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  if (JSON.stringify(old[key]) === JSON.stringify(rows)) return console.log(file, "unchanged");
  writeFileSync(file, JSON.stringify({ ...old, updated: day, [key]: rows }, null, 1) + "\n");
  console.log(file, "updated:", rows.length, "rows");
}
put("data/measured-speeds.json", "benchmarks", d.benchmarks);
put("data/fix-feedback.json", "fixes", d.fixes);

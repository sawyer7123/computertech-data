// Copies the canonical data/*.json into the npm package so it works offline.
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("packages/data/data", { recursive: true });
for (const f of ["models.json", "gpus.json", "local-models.json", "directory.json", "directory-health.json", "model-lifecycle.json", "trust.json", "lifecycle-candidates.json", "measured-speeds.json", "fix-feedback.json", "error-fixes.json", "crowd.json"])
  copyFileSync(`data/${f}`, `packages/data/data/${f}`);
// Static API for GitHub Pages / computertech.co/api
mkdirSync("site/api", { recursive: true });
for (const f of ["models.json", "gpus.json", "local-models.json", "directory.json", "directory-health.json", "model-lifecycle.json", "trust.json", "lifecycle-candidates.json", "measured-speeds.json", "fix-feedback.json", "error-fixes.json", "crowd.json"])
  copyFileSync(`data/${f}`, `site/api/${f}`);
console.log("synced");

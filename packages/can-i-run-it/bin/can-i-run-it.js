#!/usr/bin/env node
// can-i-run-it: by computertech.co. Web version: https://computertech.co/can-my-pc-run-it/
import { loadGpus, loadLocalModels, findByName, rig, fit, whatCanRun } from "computertech-ai-data";

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); if (i < 0) return null; return args.splice(i, 2)[1]; };
const ram = Number(flag("--ram") || 32);
const json = args.includes("--json") && args.splice(args.indexOf("--json"), 1);
const [cmd, ...rest] = args;
const help = `can-i-run-it by computertech.co

  can-i-run-it gpu "RTX 3060"                     what can this GPU run?
  can-i-run-it check "RTX 3060" "Llama 3.1 70B"   one GPU, one model
  can-i-run-it gpus [filter]                      list GPUs
  can-i-run-it models                             list models

Options: --ram <GB> (default 32; for Apple chips this is unified memory)  --json
More: https://computertech.co/can-my-pc-run-it/`;
const icon = { gpu: "\x1b[32m✔ runs on GPU\x1b[0m", offload: "\x1b[33m~ slow (RAM/CPU)\x1b[0m", no: "\x1b[31m✘ too big\x1b[0m" };
const out = (o, pretty) => console.log(json ? JSON.stringify(o, null, 2) : pretty);

const { gpus } = await loadGpus({ live: true });
const { models } = await loadLocalModels({ live: true });
const die = (m) => { console.error(m); process.exit(1); };

if (cmd === "gpu" && rest[0]) {
  const g = findByName(gpus, rest.join(" ")) || die(`GPU not found: ${rest.join(" ")} (try: can-i-run-it gpus)`);
  const res = whatCanRun(g, models, ram);
  out({ gpu: g.name, ramGB: ram, results: res }, `${g.name} (${g.vramGB || "unified"} GB VRAM, ${ram} GB RAM)\n\n` +
    res.map((r) => `${icon[r.verdict]}  ${r.model.padEnd(24)} ${r.quant ?? ""} ${r.tokensPerSec ? `~${r.tokensPerSec} tok/s` : r.note ?? ""}`).join("\n") + "\n\n— computertech.co");
} else if (cmd === "check" && rest.length >= 2) {
  const g = findByName(gpus, rest[0]) || die(`GPU not found: ${rest[0]}`);
  const m = findByName(models, rest.slice(1).join(" ")) || die(`Model not found: ${rest.slice(1).join(" ")}`);
  const r = fit(m, rig(g, ram));
  out({ gpu: g.name, model: m.name, ramGB: ram, ...r }, `${g.name} + ${m.name}: ${icon[r.verdict]} ${r.quant ?? ""} needs ~${r.neededGB} GB ${r.tokensPerSec ? `~${r.tokensPerSec} tok/s` : r.note ?? ""}\n— computertech.co`);
} else if (cmd === "gpus") {
  const f = (rest[0] || "").toLowerCase();
  out(gpus, gpus.filter((g) => g.name.toLowerCase().includes(f)).map((g) => `${g.name.padEnd(24)} ${g.vramGB || "unified"} GB`).join("\n"));
} else if (cmd === "models") {
  out(models, models.map((m) => `${m.name.padEnd(24)} ${m.category}`).join("\n"));
} else console.log(help);

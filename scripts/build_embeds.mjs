// Builds embeddable price badges and the leaderboard widget data from data/models.json.
// Output (served on GitHub Pages): site/badge/<model-id>.svg (dark), <model-id>-light.svg, site/badge/index.json.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";

const data = JSON.parse(readFileSync("data/models.json", "utf8"));
const OUT = "site/badge";
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith(".svg")) rmSync(`${OUT}/${f}`);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (v) => (v >= 10 ? `$${Math.round(v * 10) / 10}` : v >= 1 ? `$${Math.round(v * 100) / 100}` : `$${Number(v.toPrecision(2))}`);
// Rough text width for Arial-like fonts, so the badge fits its text.
const width = (s, size) => [...s].reduce((w, c) => w + (/[il.,:'|! ]/.test(c) ? 0.3 : /[mwMW]/.test(c) ? 0.85 : /[A-Z0-9$]/.test(c) ? 0.64 : 0.54), 0) * size;

const THEMES = {
  dark: { bg: "#04070B", stroke: "#16323F", label: "#93AEB9", text: "#E8F7FC", accent: "#3FE0FF" },
  light: { bg: "#FFFFFF", stroke: "#C9D6DC", label: "#4A5E66", text: "#0B1418", accent: "#007A99" },
};

function badge(m, t) {
  const c = THEMES[t];
  const name = m.name;
  const price = `${money(m.priceIn)} in / ${money(m.priceOut)} out per 1M tokens`;
  const foot = `LIVE PRICE · DATA: COMPUTERTECH · ${data.updated}`;
  const w = Math.ceil(Math.max(width(name, 14), width(price, 12), foot.length * 5.6) + 30);
  const label = `${name}: ${price}. Data: ComputerTech, ${data.updated}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="58" viewBox="0 0 ${w} 58" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<rect x="0.5" y="0.5" width="${w - 1}" height="57" rx="6" fill="${c.bg}" stroke="${c.stroke}"/>
<rect x="0.5" y="0.5" width="5" height="57" rx="2" fill="${c.accent}"/>
<text x="16" y="20" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="14" fill="${c.text}">${esc(name)}</text>
<text x="16" y="37" font-family="Arial,Helvetica,sans-serif" font-size="12" fill="${c.text}">${esc(price)}</text>
<text x="16" y="50" font-family="Menlo,Consolas,monospace" font-size="8.5" letter-spacing=".5" fill="${c.label}">${esc(foot)}</text>
</svg>
`;
}

const index = [];
for (const m of data.models || []) {
  if (!m || !/^[a-z0-9][a-z0-9.-]*$/.test(m.id || "") || !(m.priceIn > 0) || !(m.priceOut > 0)) continue;
  writeFileSync(`${OUT}/${m.id}.svg`, badge(m, "dark"));
  writeFileSync(`${OUT}/${m.id}-light.svg`, badge(m, "light"));
  index.push({ id: m.id, name: m.name, lab: m.lab, priceIn: m.priceIn, priceOut: m.priceOut, quality: m.bench?.aaIndex ?? null });
}
index.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(`${OUT}/index.json`, JSON.stringify({ updated: data.updated, models: index }, null, 1) + "\n");
console.log(`badges: ${index.length} models`);

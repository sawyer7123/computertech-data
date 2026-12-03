// Trust / reputation signals for MCP servers and npm packages. Free public APIs only (npm, OSV.dev, GitHub).
const J = async (url, opts = {}) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), ...opts });
    return r.ok ? await r.json() : { __status: r.status };
  } catch (e) { return { __error: String(e.message || e) }; }
};
const bad = (x) => !x || x.__status || x.__error;
const days = (d) => (d ? Math.floor((Date.now() - new Date(d)) / 864e5) : null);

export async function npmSignals(pkg) {
  const reg = await J(`https://registry.npmjs.org/${pkg.replace("/", "%2F")}`);
  if (bad(reg)) return { found: false, ...(reg.__error || reg.__status >= 500 || reg.__status === 429 ? { lookupFailed: true } : {}) };
  const latest = reg["dist-tags"]?.latest, v = reg.versions?.[latest] || {};
  const dl = await J(`https://api.npmjs.org/downloads/point/last-week/${pkg}`);
  const osv = await J("https://api.osv.dev/v1/query", { method: "POST", body: JSON.stringify({ package: { name: pkg, ecosystem: "npm" }, version: latest }) });
  const scripts = ["preinstall", "install", "postinstall"].filter((s) => v.scripts?.[s]);
  return {
    found: true, latest, license: v.license || reg.license || null, deprecated: v.deprecated || null,
    maintainers: (reg.maintainers || []).map((m) => m.name), lastPublish: reg.time?.[latest] || reg.time?.modified || null,
    firstPublish: reg.time?.created || null, weeklyDownloads: dl.downloads ?? null, installScripts: scripts,
    dependencies: Object.keys(v.dependencies || {}).length,
    advisories: bad(osv) ? null : (osv.vulns || []).map((x) => ({ id: x.id, summary: x.summary })),
    repository: (v.repository?.url || reg.repository?.url || "").replace(/^git\+/, "").replace(/\.git$/, "") || null,
  };
}

export async function githubSignals(repo, token = (typeof process !== "undefined" && process.env.GITHUB_TOKEN) || "") {
  const r = await J(`https://api.github.com/repos/${repo}`, { headers: { "User-Agent": "computertech-trust", Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (bad(r)) return { found: false, ...(r.__error || r.__status >= 500 || r.__status === 403 || r.__status === 429 ? { lookupFailed: true } : {}) };
  return { found: true, stars: r.stargazers_count, license: r.license?.spdx_id || null, lastCommit: r.pushed_at, archived: r.archived, owner: r.owner?.login, ownerType: r.owner?.type, openIssues: r.open_issues_count, created: r.created_at };
}

/** Simple, explainable risk grade. Higher score = safer. Returns grade A-D plus the reasons. */
export function grade({ npm, gh, publisher, npmExpected = false }) {
  if (npm?.lookupFailed || gh?.lookupFailed) return { score: null, grade: "?", reasons: ["lookup failed or was rate limited; try again later"] };
  let s = 100; const why = [];
  const hit = (n, msg) => { s -= n; why.push(msg); };
  if (npm?.found) {
    if (npm.deprecated) hit(40, "npm package is marked deprecated");
    if (npm.installScripts?.length) hit(15, `runs install scripts (${npm.installScripts.join(", ")})`);
    if (npm.advisories?.length) hit(Math.min(30, 10 * npm.advisories.length), `${npm.advisories.length} known advisory(ies) on latest version`);
    if (!npm.license) hit(10, "no license on npm");
    if (npm.weeklyDownloads != null && npm.weeklyDownloads < 100) hit(10, "very few weekly downloads");
    const d = days(npm.lastPublish); if (d > 365) hit(25, "no npm release in over a year"); else if (d > 180) hit(10, "no npm release in 6+ months");
    if (days(npm.firstPublish) < 30) hit(10, "package is under 30 days old");
  } else if (npmExpected) hit(15, "npm package not found");
  if (gh?.found) {
    if (gh.archived) hit(50, "repository is archived");
    const d = days(gh.lastCommit); if (d > 365) hit(30, "no commits in over a year"); else if (d > 180) hit(15, "no commits in 6+ months");
    if (!gh.license && !npm?.license) hit(10, "no license");
    if (gh.stars < 10) hit(10, "fewer than 10 stars");
  } else hit(15, "source repository not found or not linked");
  if (publisher === "vendor") { s += 10; why.push("published by the product's own vendor"); }
  if (!npm?.found && !gh?.found) { s = Math.min(s, 40); why.push("nothing could be verified"); }
  s = Math.max(0, Math.min(100, s));
  return { score: s, grade: s >= 85 ? "A" : s >= 70 ? "B" : s >= 50 ? "C" : "D", reasons: why };
}

/** Live check for any npm package and/or GitHub repo (owner/name). */
export async function checkLive({ npmPackage, repo, publisher = "community" }) {
  const npm = npmPackage ? await npmSignals(npmPackage) : null;
  const repoSlug = repo || (npm?.repository?.match(/github\.com[/:]([^/]+\/[^/#]+)/)?.[1] ?? null);
  const gh = repoSlug ? await githubSignals(repoSlug) : null;
  return { npmPackage: npmPackage || null, repo: repoSlug, npm, github: gh, risk: grade({ npm, gh, publisher, npmExpected: !!npmPackage }), checkedAt: new Date().toISOString() };
}

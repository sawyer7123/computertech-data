# computertech.co first-to-publish: laptop signal scan (read-only).
# Runs Mon + Thu 5:00 AM via Windows Task Scheduler ("CT signals scan").
# X via twitter-cli on the burner account (cookies stay in %USERPROFILE%\.agent-reach\twitter.env),
# Reddit search JSON, and Google autocomplete for keyword wording.
# Writes C:\Users\sawye\clawd\signals\latest.json for the Mon/Thu Claude run. Never posts, likes or follows.

$ErrorActionPreference = "Continue"
$out = "C:\Users\sawye\clawd\signals"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$result = [ordered]@{ updated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); x = @(); reddit = @(); autocomplete = @(); log = @() }

# ---- X (burner, modest: 8 searches x 30 posts, 20 s apart)
$envFile = Join-Path $env:USERPROFILE ".agent-reach\twitter.env"
if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object { $k, $v = $_ -split '=', 2; if ($k) { Set-Item "env:$k" $v } }
  $xQueries = @(
    '"is there a tool" AI',
    '"is there an app" AI',
    '"I wish there was" AI',
    '"someone should build" AI',
    '"how do I fix" ollama OR comfyui OR cuda',
    '"can I run" model VRAM',
    'error ollama OR "llama.cpp" OR comfyui',
    '"price" OR "pricing" new model API'
  )
  foreach ($q in $xQueries) {
    try {
      $raw = & twitter search $q -t Latest --max 30 --exclude retweets --json 2>&1 | Out-String
      $result.x += [ordered]@{ query = $q; raw = $raw }
    } catch { $result.log += "x '$q': $_" }
    Start-Sleep -Seconds 20
  }
} else { $result.log += "x: no twitter.env, skipped" }

# ---- Reddit (public search JSON from a home connection)
$ua = @{ "User-Agent" = "computertech-signals/1.0 (personal research script)" }
$rQueries = @('"is there a tool" AI', '"is there an app" AI', 'ollama error', 'comfyui error', '"can I run" VRAM')
foreach ($q in $rQueries) {
  try {
    $u = "https://www.reddit.com/search.json?q=" + [uri]::EscapeDataString($q) + "&sort=new&t=week&limit=25"
    $r = Invoke-RestMethod -Uri $u -Headers $ua -TimeoutSec 30
    foreach ($c in $r.data.children) {
      $d = $c.data
      $result.reddit += [ordered]@{ query = $q; title = $d.title; sub = $d.subreddit; score = $d.score; comments = $d.num_comments; url = "https://www.reddit.com" + $d.permalink; created = $d.created_utc }
    }
  } catch { $result.log += "reddit '$q': $_" }
  Start-Sleep -Seconds 6
}

# ---- Google autocomplete: how people actually word it
$seeds = @("is there a tool to", "free ai tool to", "how to fix ollama", "comfyui error", "can i run", "llm for 8gb vram", "ai tool that can", "best local llm for")
foreach ($s in $seeds) {
  try {
    $u = "https://suggestqueries.google.com/complete/search?client=firefox&q=" + [uri]::EscapeDataString($s)
    $r = Invoke-RestMethod -Uri $u -Headers $ua -TimeoutSec 20
    $result.autocomplete += [ordered]@{ seed = $s; suggestions = $r[1] }
  } catch { $result.log += "autocomplete '$s': $_" }
  Start-Sleep -Seconds 3
}

$result | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 (Join-Path $out "latest.json")
"done: x=$($result.x.Count) reddit=$($result.reddit.Count) autocomplete=$($result.autocomplete.Count)"

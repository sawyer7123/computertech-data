-- ComputerTech crowd data. No IP addresses, accounts or device IDs are stored.
CREATE TABLE IF NOT EXISTS bench (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  gpu TEXT NOT NULL,        -- name from the public GPU list
  model TEXT NOT NULL,      -- benchmark model id
  tps REAL NOT NULL,        -- decode tokens/sec
  prefill REAL,             -- prompt tokens/sec (optional)
  os TEXT NOT NULL,         -- coarse: Windows, macOS, Linux, ChromeOS, Android, iOS, Other
  browser TEXT NOT NULL,    -- coarse: Chrome, Edge, Firefox, Safari, Other
  vendor TEXT,              -- WebGPU adapter vendor (nvidia, amd, intel, apple...)
  arch TEXT,                -- WebGPU adapter architecture (ampere, rdna-3...)
  src TEXT                  -- auto (detected card) or manual (picked by the visitor)
);
CREATE INDEX IF NOT EXISTS bench_gpu ON bench (gpu, model);
CREATE TABLE IF NOT EXISTS fixfb (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  error_id TEXT NOT NULL,
  worked INTEGER NOT NULL,  -- 1 worked, 0 did not
  os TEXT NOT NULL,
  gpu_family TEXT NOT NULL, -- coarse family, e.g. nvidia-rtx-30
  step INTEGER,             -- which numbered fix worked (optional)
  source TEXT NOT NULL      -- web or agent
);
CREATE INDEX IF NOT EXISTS fixfb_err ON fixfb (error_id);
-- Short-lived anti-spam keys (salted hashes, deleted after 2 days).
CREATE TABLE IF NOT EXISTS seen (k TEXT PRIMARY KEY, ts INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 1);

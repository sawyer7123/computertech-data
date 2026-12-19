CREATE TABLE IF NOT EXISTS tokens (
  id TEXT PRIMARY KEY,      -- L402 token id (hex)
  calls INTEGER NOT NULL,   -- calls used
  created INTEGER NOT NULL  -- unix seconds of first use
);
-- Free daily allowance per keyed, daily-rotating IP hash (no raw IPs stored)
CREATE TABLE IF NOT EXISTS free_usage (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  calls INTEGER NOT NULL
);
-- Prepaid keys (bought with MPP Lightning, x402 USDC, or later cards)
CREATE TABLE IF NOT EXISTS keys (
  id TEXT PRIMARY KEY,
  calls_left INTEGER NOT NULL,
  rail TEXT NOT NULL,
  created INTEGER NOT NULL
);
-- Every payment once (replay guard) with its CAD value at receipt for tax records
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,      -- Lightning payment hash or on-chain tx hash
  rail TEXT NOT NULL,       -- l402 | mpp-lightning | x402-base
  amount INTEGER NOT NULL,
  unit TEXT NOT NULL,       -- sat | usd_cents
  cad_value REAL,
  key_id TEXT,
  country TEXT,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS free_usage_day ON free_usage(day);

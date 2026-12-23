CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  slug TEXT NOT NULL,
  page TEXT NOT NULL CHECK(length(page) <= 200 AND substr(page,1,1) = '/'),
  placement TEXT,
  bot INTEGER NOT NULL DEFAULT 0 CHECK(bot IN (0,1)),
  country TEXT,
  -- 1 = a script on our page saw a real (trusted) click before the visit; 0 = raw hit (bots, previews, link checks, scripts)
  verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1))
);
CREATE INDEX IF NOT EXISTS clicks_ts ON clicks(ts);
CREATE INDEX IF NOT EXISTS clicks_slug_ts ON clicks(slug,ts);

CREATE TABLE IF NOT EXISTS earnings (
  id INTEGER PRIMARY KEY,
  network TEXT NOT NULL,
  program TEXT NOT NULL,
  external_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL,
  amount_cad REAL,
  fx_rate REAL,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','paid','reversed')),
  page TEXT,
  source TEXT NOT NULL CHECK(source IN ('api','email','manual')),
  note TEXT,
  updated INTEGER NOT NULL,
  UNIQUE(network,external_id)
);
CREATE INDEX IF NOT EXISTS earnings_ts ON earnings(ts);
CREATE INDEX IF NOT EXISTS earnings_program_ts ON earnings(program,ts);
CREATE INDEX IF NOT EXISTS earnings_missing ON earnings(ts) WHERE amount_cad IS NULL;

CREATE TABLE IF NOT EXISTS fx (
  day TEXT NOT NULL,
  currency TEXT NOT NULL,
  cad REAL NOT NULL CHECK(cad > 0),
  PRIMARY KEY(day,currency)
);

CREATE TABLE IF NOT EXISTS linkcheck (
  slug TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  ok INTEGER NOT NULL CHECK(ok IN (0,1)),
  status_code INTEGER,
  final_url TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  job TEXT NOT NULL,
  ok INTEGER NOT NULL CHECK(ok IN (0,1)),
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_ts ON runs(ts);

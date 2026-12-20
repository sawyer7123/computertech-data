CREATE TABLE IF NOT EXISTS tokens (
  id TEXT PRIMARY KEY,      -- L402 token id (hex)
  calls INTEGER NOT NULL,   -- calls used
  created INTEGER NOT NULL  -- unix seconds of first use
);

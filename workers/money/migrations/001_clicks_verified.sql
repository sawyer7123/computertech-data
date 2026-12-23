-- 2026-12-23: separate clicks a script on our page saw (verified) from raw /go/ hits. Existing rows stay as raw hits.
ALTER TABLE clicks ADD COLUMN verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1));

CREATE TABLE IF NOT EXISTS decisions (
  fingerprint TEXT PRIMARY KEY,
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'block', 'uncertain')),
  expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS expiry ON decisions(expires);

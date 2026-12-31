-- Mary Jane's Assistance - Cloudflare D1 schema
-- Apply locally:  npx wrangler d1 execute online --local --file=./schema.sql
-- Apply remotely: npx wrangler d1 execute online --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  pw TEXT NOT NULL,
  at INTEGER NOT NULL,
  token_ver INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS applications (
  ref TEXT PRIMARY KEY,
  u TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  upd INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_applications_at ON applications (at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

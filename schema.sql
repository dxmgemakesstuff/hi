CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE COLLATE NOCASE NOT NULL,
  email TEXT COLLATE NOCASE,
  pw TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'client',
  plan TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  type TEXT,
  name TEXT,
  email TEXT COLLATE NOCASE,
  project TEXT,
  link TEXT,
  about TEXT,
  plan TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_limits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status, created);
CREATE INDEX IF NOT EXISTS idx_rate_limits_bucket_created ON rate_limits(bucket, created);

CREATE TABLE IF NOT EXISTS releases (id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,external_id TEXT,title TEXT NOT NULL,artist TEXT NOT NULL,type TEXT NOT NULL DEFAULT 'single',release_date TEXT DEFAULT '',upc TEXT DEFAULT '',label TEXT DEFAULT '',genre TEXT DEFAULT '',artwork_url TEXT DEFAULT '',tracks TEXT NOT NULL DEFAULT '[]',stores TEXT NOT NULL DEFAULT '[]',status TEXT NOT NULL DEFAULT 'draft',note TEXT DEFAULT '',created TEXT NOT NULL,updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS rel_owner ON releases(user_id,external_id);
CREATE TABLE IF NOT EXISTS deliveries (release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,store TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',url TEXT DEFAULT '',message TEXT DEFAULT '',updated TEXT NOT NULL,PRIMARY KEY(release_id,store));
CREATE TABLE IF NOT EXISTS api_keys (id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT,prefix TEXT,hash TEXT UNIQUE NOT NULL,created TEXT NOT NULL,last_used TEXT,revoked INTEGER NOT NULL DEFAULT 0);

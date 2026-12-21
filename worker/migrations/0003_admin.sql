-- One-time invite links and live site settings managed from the Admin panel.
CREATE TABLE invites (
  code TEXT PRIMARY KEY,                  -- random hex token
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  used_at INTEGER
);

CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,                   -- 'signups' ('open'|'closed'), 'switches' (JSON)
  value TEXT NOT NULL
);

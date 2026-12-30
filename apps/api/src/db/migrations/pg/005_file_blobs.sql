CREATE TABLE IF NOT EXISTS file_blobs (
  storage_key TEXT PRIMARY KEY,
  data_base64 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

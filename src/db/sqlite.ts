import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type SqliteDb = DatabaseSync;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  session_token TEXT NOT NULL UNIQUE,
  recovery_code TEXT NOT NULL UNIQUE,
  display_label TEXT NOT NULL,
  specialization TEXT NOT NULL,
  experience_years INTEGER NOT NULL,
  experience_summary TEXT NOT NULL,
  goal_type TEXT NOT NULL,
  goal_preset_id TEXT,
  goal_description TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_skills (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  proficiency_level INTEGER NOT NULL CHECK (proficiency_level BETWEEN 1 AND 4),
  years_experience REAL NOT NULL DEFAULT 0,
  self_reported INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (profile_id, skill_id)
);

CREATE TABLE IF NOT EXISTS profile_target_competencies (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  target_level INTEGER NOT NULL CHECK (target_level BETWEEN 1 AND 4),
  source TEXT NOT NULL CHECK (source IN ('preset', 'custom')),
  rationale TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (profile_id, skill_id)
);

CREATE TABLE IF NOT EXISTS gap_snapshots (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  snapshot_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export function openDatabase(dbPath: string): SqliteDb {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec(SCHEMA_SQL);
  return db;
}

export function runInTransaction<T>(db: SqliteDb, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if transaction already aborted
    }
    throw error;
  }
}

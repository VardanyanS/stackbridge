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

CREATE TABLE IF NOT EXISTS learning_paths (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  path_json TEXT NOT NULL,
  last_change_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learning_step_completions (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  skill_id TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  target_level INTEGER NOT NULL CHECK (target_level BETWEEN 1 AND 4),
  requirement_hash TEXT NOT NULL,
  step_title TEXT NOT NULL,
  completion_condition TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'reopened')),
  self_reported INTEGER NOT NULL DEFAULT 1,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, step_key, requirement_hash)
);

CREATE TABLE IF NOT EXISTS ai_proposals (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  base_revision INTEGER NOT NULL,
  progress_fingerprint TEXT NOT NULL DEFAULT '',
  adaptation_mode TEXT NOT NULL,
  hours_per_week INTEGER,
  model_used TEXT NOT NULL,
  proposal_json TEXT NOT NULL,
  proposal_digest TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'dismissed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

interface TableInfoRow {
  name: string;
  pk: number;
}

function migrateLearningStepCompletionsIdentity(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(learning_step_completions);').all() as unknown as TableInfoRow[];
  const reqHashCol = columns.find((col) => col.name === 'requirement_hash');
  if (!reqHashCol || reqHashCol.pk > 0) {
    return;
  }

  // Upgrade legacy Build 2 schema from PRIMARY KEY (profile_id, step_key)
  // to PRIMARY KEY (profile_id, step_key, requirement_hash) without data loss.
  runInTransaction(db, () => {
    db.exec(`
      CREATE TABLE learning_step_completions_v2 (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        step_key TEXT NOT NULL,
        skill_id TEXT NOT NULL,
        skill_name TEXT NOT NULL,
        target_level INTEGER NOT NULL CHECK (target_level BETWEEN 1 AND 4),
        requirement_hash TEXT NOT NULL,
        step_title TEXT NOT NULL,
        completion_condition TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('completed', 'reopened')),
        self_reported INTEGER NOT NULL DEFAULT 1,
        completed_at TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (profile_id, step_key, requirement_hash)
      );
      INSERT INTO learning_step_completions_v2 (
        profile_id, step_key, skill_id, skill_name, target_level,
        requirement_hash, step_title, completion_condition, status,
        self_reported, completed_at, updated_at
      )
      SELECT
        profile_id, step_key, skill_id, skill_name, target_level,
        requirement_hash, step_title, completion_condition, status,
        self_reported, completed_at, updated_at
      FROM learning_step_completions;
      DROP TABLE learning_step_completions;
      ALTER TABLE learning_step_completions_v2 RENAME TO learning_step_completions;
    `);
  });
}

function migrateAiProposalsProgressFingerprint(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(ai_proposals);').all() as unknown as TableInfoRow[];
  const hasFingerprint = columns.some((col) => col.name === 'progress_fingerprint');
  if (hasFingerprint) {
    return;
  }

  runInTransaction(db, () => {
    db.exec(`ALTER TABLE ai_proposals ADD COLUMN progress_fingerprint TEXT NOT NULL DEFAULT '';`);
  });
}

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
  migrateLearningStepCompletionsIdentity(db);
  migrateAiProposalsProgressFingerprint(db);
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

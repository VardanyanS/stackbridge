import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/sqlite.js';
import type { StepTemplateResolver } from '../src/domain/path-engine.js';
import { resolveStepTemplate } from '../src/domain/task-templates.js';
import { loadTaxonomyFromFile } from '../src/domain/taxonomy.js';
import {
  BlockedStepError,
  LearningPathService,
  StalePathError
} from '../src/services/learning-path-service.js';
import {
  ProfileService,
  ValidationDomainError,
  generateSessionToken
} from '../src/services/profile-service.js';

const catalog = loadTaxonomyFromFile(path.resolve(process.cwd(), 'skills.json'), true);
const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stackbridge-m5-'));
  tempDirs.push(dir);
  return path.join(dir, 'm5-test.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Persistent learning paths, progress tracking, and revision preservation (M5)', () => {
  it('enforces prerequisite blocking, next-step selection, completion/reopening, and restart persistence', () => {
    const dbPath = createTempDbPath();
    const session = generateSessionToken();

    const db1 = openDatabase(dbPath);
    const profileSvc1 = new ProfileService(db1, catalog);
    const pathSvc1 = new LearningPathService(db1, catalog);

    const profile = profileSvc1.saveProfileForSession(session, {
      displayLabel: 'SQL Learner',
      specialization: 'backend',
      experienceYears: 1,
      experienceSummary: 'Getting started',
      goalType: 'project',
      goalPresetId: null,
      goalDescription: 'Build PostgreSQL backend',
      applyPreset: false,
      existingSkills: [],
      targetCompetencies: [
        { skillId: '14', targetLevel: 3, source: 'custom', rationale: 'Primary DB' } // PostgreSQL <- SQL (92)
      ]
    });

    const initial = pathSvc1.getLearningPathForProfile(profile);
    expect(initial.revision).toBe(1);
    expect(initial.steps.map((s) => s.skillId)).toEqual(['92', '14']); // SQL then PostgreSQL

    const sqlStep = initial.steps[0]!;
    const pgStep = initial.steps[1]!;

    expect(sqlStep.state).toBe('available');
    expect(pgStep.state).toBe('blocked');
    expect(pgStep.blockedBy.map((b) => b.skillId)).toEqual(['92']);
    expect(initial.nextRecommendedStep?.stepKey).toBe(sqlStep.stepKey);

    // Blocked step cannot be completed
    expect(() => pathSvc1.completeStep(profile, pgStep.stepKey, initial.revision)).toThrowError(
      BlockedStepError
    );

    // Complete SQL -> unlocks PostgreSQL as next recommended step
    const afterSql = pathSvc1.completeStep(profile, sqlStep.stepKey, initial.revision);
    expect(afterSql.progress.completedSteps).toBe(1);
    expect(afterSql.progress.completionPercent).toBe(50);
    expect(afterSql.steps[0]?.state).toBe('completed');
    expect(afterSql.steps[0]?.selfReported).toBe(true);
    expect(afterSql.steps[1]?.state).toBe('available');
    expect(afterSql.nextRecommendedStep?.stepKey).toBe(pgStep.stepKey);

    // Complete PostgreSQL
    const afterPg = pathSvc1.completeStep(profile, pgStep.stepKey, afterSql.revision);
    expect(afterPg.progress.completedSteps).toBe(2);
    expect(afterPg.progress.completionPercent).toBe(100);
    expect(afterPg.nextRecommendedStep).toBeNull();

    db1.close();

    // Reopen DB after restart -> completed progress and revision remain persisted
    const db2 = openDatabase(dbPath);
    const profileSvc2 = new ProfileService(db2, catalog);
    const pathSvc2 = new LearningPathService(db2, catalog);
    const reloadedProfile = profileSvc2.getProfileBySession(session)!;
    const reloadedPath = pathSvc2.getLearningPathForProfile(reloadedProfile);

    expect(reloadedPath.progress.completedSteps).toBe(2);
    expect(reloadedPath.steps.every((s) => s.state === 'completed')).toBe(true);

    // Reopen SQL -> cascades reopen to dependent PostgreSQL so invariants remain consistent
    const afterReopen = pathSvc2.reopenStep(reloadedProfile, sqlStep.stepKey, reloadedPath.revision);
    expect(afterReopen.cascadedCount).toBe(1);
    expect(afterReopen.view.steps[0]?.state).toBe('available');
    expect(afterReopen.view.steps[1]?.state).toBe('blocked');
    expect(afterReopen.view.progress.completedSteps).toBe(0);

    db2.close();
  });

  it('preserves semantically equivalent completions across reorders and retains history on removed or changed requirements', () => {
    const db = openDatabase(':memory:');
    const profileSvc = new ProfileService(db, catalog);
    const pathSvc = new LearningPathService(db, catalog);
    const session = generateSessionToken();

    const profile = profileSvc.saveProfileForSession(session, {
      displayLabel: 'Revision Tester',
      specialization: 'backend',
      experienceYears: 2,
      experienceSummary: 'Scripting',
      goalType: 'new_stack',
      goalPresetId: null,
      goalDescription: 'Learn Git and Docker',
      applyPreset: false,
      existingSkills: [],
      targetCompetencies: [
        { skillId: '233', targetLevel: 2, source: 'custom', rationale: 'Version control' }, // Git
        { skillId: '13', targetLevel: 2, source: 'custom', rationale: 'Containers' } // Docker
      ]
    });

    const rev1 = pathSvc.getLearningPathForProfile(profile);
    const gitStep = rev1.steps.find((s) => s.skillId === '233')!;
    const dockerStep = rev1.steps.find((s) => s.skillId === '13')!;

    pathSvc.completeStep(profile, gitStep.stepKey, rev1.revision);
    pathSvc.completeStep(profile, dockerStep.stepKey, rev1.revision);

    // Add Kubernetes (88): requires Docker (13) & Linux (204) -> reorders Docker earlier, preserves Git & Docker completion!
    profileSvc.addTargetSkill(session, {
      skillId: '88',
      targetLevel: 3,
      rationale: 'Container orchestration'
    });

    const afterAdd = pathSvc.getLearningPathForProfile(profileSvc.getProfileBySession(session)!);
    expect(afterAdd.revision).toBe(2);
    expect(afterAdd.lastChange.preservedCompletedCount).toBe(2);
    expect(afterAdd.steps.find((s) => s.skillId === '13')?.state).toBe('completed');
    expect(afterAdd.steps.find((s) => s.skillId === '233')?.state).toBe('completed');
    expect(afterAdd.steps.find((s) => s.skillId === '204')?.state).toBe('available'); // Linux prerequisite
    expect(afterAdd.steps.find((s) => s.skillId === '88')?.state).toBe('blocked'); // Kubernetes blocked on Linux

    // Materially change Docker target from L2 -> L3: old 13@L2 preserved in history, new 13@L3 NOT marked complete!
    profileSvc.updateTargetSkill(session, { skillId: '13', targetLevel: 3 });
    const afterMaterialChange = pathSvc.getLearningPathForProfile(profileSvc.getProfileBySession(session)!);
    expect(afterMaterialChange.revision).toBe(3);
    expect(afterMaterialChange.steps.find((s) => s.stepKey === '13@L3')?.state).toBe('available');
    expect(
      afterMaterialChange.historicalCompletions.some(
        (h) => h.stepKey === '13@L2' && h.reason === 'requirement_changed'
      )
    ).toBe(true);

    // Remove Git target -> removed from active steps, but historical completion record retained!
    profileSvc.removeTargetSkill(session, '233');
    const afterRemove = pathSvc.getLearningPathForProfile(profileSvc.getProfileBySession(session)!);
    expect(afterRemove.steps.some((s) => s.skillId === '233')).toBe(false);
    expect(
      afterRemove.historicalCompletions.some(
        (h) => h.stepKey === '233@L2' && h.reason === 'removed_or_satisfied'
      )
    ).toBe(true);

    // Updating existing skills on profile recalculates path cleanly
    profileSvc.saveProfileForSession(session, {
      displayLabel: 'Revision Tester',
      specialization: 'backend',
      experienceYears: 2,
      experienceSummary: 'Scripting',
      goalType: 'new_stack',
      goalPresetId: null,
      goalDescription: 'Learn Docker & Kubernetes',
      applyPreset: false,
      existingSkills: [
        { skillId: '204', level: 2, yearsExperience: 2 }, // Linux now met!
        { skillId: '13', level: 3, yearsExperience: 2 } // Docker now met!
      ]
    });
    const afterProfileSkillUpdate = pathSvc.getLearningPathForProfile(profileSvc.getProfileBySession(session)!);
    expect(afterProfileSkillUpdate.steps.map((s) => s.skillId)).toEqual(['88']);
    expect(afterProfileSkillUpdate.steps[0]?.state).toBe('available');

    db.close();
  });

  it('rejects stale revisions, unknown step keys, and cross-session access', () => {
    const db = openDatabase(':memory:');
    const profileSvc = new ProfileService(db, catalog);
    const pathSvc = new LearningPathService(db, catalog);
    const sessionA = generateSessionToken();
    const sessionB = generateSessionToken();

    const profileA = profileSvc.saveProfileForSession(sessionA, {
      displayLabel: 'User A',
      specialization: 'frontend',
      experienceYears: 2,
      experienceSummary: 'Web basics',
      goalType: 'role',
      goalPresetId: 'frontend-engineer-role',
      goalDescription: 'Frontend Engineer',
      applyPreset: true,
      existingSkills: []
    });

    const rev1 = pathSvc.getLearningPathForProfile(profileA);
    const firstStep = rev1.steps[0]!;

    expect(() => pathSvc.completeStep(profileA, firstStep.stepKey, 999)).toThrowError(StalePathError);
    expect(() => pathSvc.completeStep(profileA, '99999@L3', rev1.revision)).toThrowError(
      ValidationDomainError
    );

    // Session B has no profile and cannot inspect or mutate Session A's path
    expect(profileSvc.getProfileBySession(sessionB)).toBeNull();

    db.close();
  });

  it('B2-F01: preserves historical completion when completion condition changes for the same stepKey and survives reopening + restart', () => {
    const dbPath = createTempDbPath();
    const session = generateSessionToken();

    const db1 = openDatabase(dbPath);
    const profileSvc1 = new ProfileService(db1, catalog);
    const pathSvc1 = new LearningPathService(db1, catalog);

    const profile = profileSvc1.saveProfileForSession(session, {
      displayLabel: 'Condition Change Tester',
      specialization: 'backend',
      experienceYears: 2,
      experienceSummary: 'JS experience',
      goalType: 'new_stack',
      goalPresetId: null,
      goalDescription: 'Master strict TypeScript',
      applyPreset: false,
      existingSkills: [{ skillId: '7', level: 3, yearsExperience: 2 }], // JavaScript prereq met
      targetCompetencies: [{ skillId: '26', targetLevel: 3, source: 'custom', rationale: 'Strict TS' }]
    });

    // 1. Complete initial TypeScript step (26@L3)
    const rev1 = pathSvc1.getLearningPathForProfile(profile);
    expect(rev1.steps).toHaveLength(1);
    const originalStep = rev1.steps[0]!;
    expect(originalStep.stepKey).toBe('26@L3');

    const completedRev1 = pathSvc1.completeStep(profile, originalStep.stepKey, rev1.revision);
    expect(completedRev1.progress.completedSteps).toBe(1);
    db1.close();

    // 2. Change completion condition while retaining skillId ('26') and targetLevel (3)
    const revisedTemplateResolver: StepTemplateResolver = (skill, currentLevel, targetLevel) => {
      const base = resolveStepTemplate(skill, currentLevel, targetLevel);
      if (skill.id === '26') {
        return {
          ...base,
          completionCondition: 'Deliver strict TypeScript service with 100% Zod boundary coverage and passing Vitest suite.'
        };
      }
      return base;
    };

    const db2 = openDatabase(dbPath);
    const profileSvc2 = new ProfileService(db2, catalog);
    const pathSvc2 = new LearningPathService(db2, catalog, revisedTemplateResolver);
    const loadedProfile = profileSvc2.getProfileBySession(session)!;

    const rev2 = pathSvc2.recalculatePathForProfile(loadedProfile, completedRev1.revision);
    expect(rev2.steps).toHaveLength(1);
    const revisedStep = rev2.steps[0]!;
    expect(revisedStep.stepKey).toBe('26@L3');
    expect(revisedStep.requirementHash).not.toBe(originalStep.requirementHash);

    // 3. Revised requirement is NOT automatically completed
    expect(revisedStep.state).toBe('available');
    expect(rev2.progress.completedSteps).toBe(0);
    expect(rev2.historicalCompletions).toHaveLength(1);
    expect(rev2.historicalCompletions[0]?.stepKey).toBe('26@L3');
    expect(rev2.historicalCompletions[0]?.reason).toBe('requirement_changed');

    // 4. Complete the revised requirement
    const completedRev2 = pathSvc2.completeStep(loadedProfile, revisedStep.stepKey, rev2.revision);
    expect(completedRev2.progress.completedSteps).toBe(1);

    // 5 & 6. Both completion records remain persisted and original stays visible in history
    const rawRows = db2
      .prepare('SELECT step_key, requirement_hash, status FROM learning_step_completions WHERE profile_id = ?')
      .all(loadedProfile.id) as Array<{ step_key: string; requirement_hash: string; status: string }>;
    expect(rawRows).toHaveLength(2);
    expect(rawRows.map((r) => r.requirement_hash).sort()).toEqual(
      [originalStep.requirementHash, revisedStep.requirementHash].sort()
    );
    expect(rawRows.every((r) => r.status === 'completed')).toBe(true);
    expect(completedRev2.historicalCompletions).toHaveLength(1);
    expect(completedRev2.historicalCompletions[0]?.completionCondition).toBe(originalStep.completionCondition);

    // 7. Reopen active requirement -> historical record remains unaffected
    const afterReopen = pathSvc2.reopenStep(loadedProfile, revisedStep.stepKey, completedRev2.revision);
    expect(afterReopen.view.steps[0]?.state).toBe('available');
    expect(afterReopen.view.progress.completedSteps).toBe(0);
    expect(afterReopen.view.historicalCompletions).toHaveLength(1);
    expect(afterReopen.view.historicalCompletions[0]?.completionCondition).toBe(originalStep.completionCondition);

    const rowsAfterReopen = db2
      .prepare('SELECT requirement_hash, status FROM learning_step_completions WHERE profile_id = ?')
      .all(loadedProfile.id) as Array<{ requirement_hash: string; status: string }>;
    expect(rowsAfterReopen.find((r) => r.requirement_hash === originalStep.requirementHash)?.status).toBe('completed');
    expect(rowsAfterReopen.find((r) => r.requirement_hash === revisedStep.requirementHash)?.status).toBe('reopened');
    db2.close();

    // 8. Restart application and verify persistence
    const db3 = openDatabase(dbPath);
    const profileSvc3 = new ProfileService(db3, catalog);
    const pathSvc3 = new LearningPathService(db3, catalog, revisedTemplateResolver);
    const restartedProfile = profileSvc3.getProfileBySession(session)!;
    const restartedPath = pathSvc3.getLearningPathForProfile(restartedProfile);

    expect(restartedPath.steps[0]?.state).toBe('available');
    expect(restartedPath.progress.completedSteps).toBe(0);
    expect(restartedPath.historicalCompletions).toHaveLength(1);
    expect(restartedPath.historicalCompletions[0]?.completionCondition).toBe(originalStep.completionCondition);
    db3.close();
  });

  it('B2-F01: migrates legacy Build 2 completion primary key without losing existing data', () => {
    const dbPath = createTempDbPath();
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE profiles (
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
      CREATE TABLE profile_skills (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        skill_id TEXT NOT NULL,
        proficiency_level INTEGER NOT NULL,
        years_experience REAL NOT NULL DEFAULT 0,
        self_reported INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (profile_id, skill_id)
      );
      CREATE TABLE profile_target_competencies (
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        skill_id TEXT NOT NULL,
        target_level INTEGER NOT NULL,
        source TEXT NOT NULL,
        rationale TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (profile_id, skill_id)
      );
      CREATE TABLE gap_snapshots (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        snapshot_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE learning_paths (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL DEFAULT 1,
        path_json TEXT NOT NULL,
        last_change_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE learning_step_completions (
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
        PRIMARY KEY (profile_id, step_key)
      );
    `);

    const sessionToken = generateSessionToken();
    const now = '2026-12-06T09:00:00.000Z';
    legacyDb
      .prepare(
        `INSERT INTO profiles (id, session_token, recovery_code, display_label, specialization, experience_years, experience_summary, goal_type, goal_preset_id, goal_description, created_at, updated_at)
         VALUES ('prof-legacy', ?, 'SB-1111-2222-3333-4444', 'Legacy Builder', 'backend', 2, 'Scripting', 'project', NULL, 'Learn SQL', ?, ?)`
      )
      .run(sessionToken, now, now);
    legacyDb
      .prepare(
        `INSERT INTO profile_target_competencies (profile_id, skill_id, target_level, source, rationale)
         VALUES ('prof-legacy', '92', 2, 'custom', 'SQL queries')`
      )
      .run();
    legacyDb
      .prepare(
        `INSERT INTO learning_step_completions (profile_id, step_key, skill_id, skill_name, target_level, requirement_hash, step_title, completion_condition, status, self_reported, completed_at, updated_at)
         VALUES ('prof-legacy', '92@L2', '92', 'SQL', 2, 'legacyhash000001', 'SQL -> Working (2/4)', 'Legacy SQL condition', 'completed', 1, ?, ?)`
      )
      .run(now, now);
    legacyDb.close();

    // Opening with openDatabase upgrades PRIMARY KEY cleanly and preserves existing rows
    const migratedDb = openDatabase(dbPath);
    const cols = migratedDb.prepare('PRAGMA table_info(learning_step_completions);').all() as Array<{
      name: string;
      pk: number;
    }>;
    expect(cols.find((c) => c.name === 'profile_id')?.pk).toBe(1);
    expect(cols.find((c) => c.name === 'step_key')?.pk).toBe(2);
    expect(cols.find((c) => c.name === 'requirement_hash')?.pk).toBe(3);

    const profileSvc = new ProfileService(migratedDb, catalog);
    const pathSvc = new LearningPathService(migratedDb, catalog);
    const recoveredProfile = profileSvc.getProfileBySession(sessionToken);
    expect(recoveredProfile?.displayLabel).toBe('Legacy Builder');

    const pathView = pathSvc.getLearningPathForProfile(recoveredProfile!);
    expect(pathView.historicalCompletions).toHaveLength(1);
    expect(pathView.historicalCompletions[0]?.completionCondition).toBe('Legacy SQL condition');

    // Completing current SQL step adds a second row without overwriting legacy row
    const afterComplete = pathSvc.completeStep(recoveredProfile, '92@L2', pathView.revision);
    expect(afterComplete.progress.completedSteps).toBe(1);
    expect(afterComplete.historicalCompletions).toHaveLength(1);

    const totalRows = migratedDb
      .prepare('SELECT COUNT(*) AS count FROM learning_step_completions WHERE profile_id = ?')
      .get('prof-legacy') as { count: number };
    expect(totalRows.count).toBe(2);

    migratedDb.close();
  });

  it('computes roadmap stage depth, unlocks, live prerequisiteStatuses, and preserves completion history on template changes', () => {
    const db = openDatabase(':memory:');
    const profileSvc = new ProfileService(db, catalog);

    const legacyResolver: StepTemplateResolver = (skill, currentLevel, targetLevel) => ({
      ...resolveStepTemplate(skill, currentLevel, targetLevel),
      completionCondition: `Old template condition for ${skill.name}`
    });
    const legacyPathSvc = new LearningPathService(db, catalog, legacyResolver);
    const updatedPathSvc = new LearningPathService(db, catalog);
    const session = generateSessionToken();

    const profile = profileSvc.saveProfileForSession(session, {
      displayLabel: 'Roadmap Builder',
      specialization: 'backend',
      experienceYears: 1,
      experienceSummary: 'Scripting basics',
      goalType: 'project',
      goalPresetId: null,
      goalDescription: 'Build PostgreSQL backend',
      applyPreset: false,
      existingSkills: [],
      targetCompetencies: [{ skillId: '14', targetLevel: 3, source: 'custom', rationale: 'Primary DB' }]
    });

    const initial = legacyPathSvc.recalculatePathForProfile(profile);
    expect(initial.progress.stageCount).toBe(2);
    const sqlStep = initial.steps.find((s) => s.skillId === '92')!;
    const pgStep = initial.steps.find((s) => s.skillId === '14')!;
    expect(sqlStep.stage).toBe(1);
    expect(sqlStep.unlocks.map((u) => u.skillId)).toEqual(['14']);
    expect(pgStep.stage).toBe(2);
    expect(pgStep.prerequisiteStatuses[0]).toMatchObject({ skillId: '92', status: 'pending' });

    const afterSql = legacyPathSvc.completeStep(profile, sqlStep.stepKey, initial.revision);
    expect(afterSql.steps.find((s) => s.skillId === '14')?.prerequisiteStatuses[0]).toMatchObject({
      skillId: '92',
      status: 'completed'
    });

    // Recalculating with updated template changes SQL requirementHash, preserving old completion in history cleanly
    const refreshedProfile = profileSvc.getProfileBySession(session)!;
    const migratedView = updatedPathSvc.recalculatePathForProfile(refreshedProfile, afterSql.revision);
    expect(migratedView.steps.find((s) => s.skillId === '92')?.completionCondition).not.toBe(
      sqlStep.completionCondition
    );
    expect(sqlStep.requirementHash).not.toBe(migratedView.steps.find((s) => s.skillId === '92')?.requirementHash);
    expect(migratedView.historicalCompletions.map((h) => h.stepKey)).toContain(sqlStep.stepKey);
    expect(migratedView.steps.find((s) => s.skillId === '92')?.state).toBe('available');

    db.close();
  });
});

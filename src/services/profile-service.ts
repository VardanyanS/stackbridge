import crypto from 'node:crypto';
import { runInTransaction, type SqliteDb } from '../db/sqlite.js';
import { analyzeSkillGaps, InvalidSkillError } from '../domain/gap-engine.js';
import { getPresetById } from '../domain/presets.js';
import type {
  DeveloperProfile,
  ExistingSkillEntry,
  GapAnalysisResult,
  GoalType,
  ProficiencyLevel,
  SkillCatalog,
  Specialization,
  TargetCompetencyEntry
} from '../domain/types.js';
import type { ProfileUpsertInput, TargetSkillAddInput, TargetSkillUpdateInput } from '../validation/schemas.js';
import { LearningPathService } from './learning-path-service.js';

export class ProfileNotFoundError extends Error {
  constructor(message = 'No saved profile exists for the current session.') {
    super(message);
    this.name = 'ProfileNotFoundError';
  }
}

export class ValidationDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationDomainError';
  }
}

interface ProfileRow {
  id: string;
  session_token: string;
  recovery_code: string;
  display_label: string;
  specialization: Specialization;
  experience_years: number;
  experience_summary: string;
  goal_type: GoalType;
  goal_preset_id: string | null;
  goal_description: string;
  created_at: string;
  updated_at: string;
}

interface SkillRow {
  skill_id: string;
  proficiency_level: ProficiencyLevel;
  years_experience: number;
  self_reported: number;
}

interface TargetRow {
  skill_id: string;
  target_level: ProficiencyLevel;
  source: 'preset' | 'custom';
  rationale: string;
}

interface SnapshotRow {
  snapshot_json: string;
  updated_at: string;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function generateRecoveryCode(): string {
  const hex = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `SB-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export class ProfileService {
  private readonly pathService: LearningPathService;

  constructor(
    private readonly db: SqliteDb,
    private readonly catalog: SkillCatalog
  ) {
    this.pathService = new LearningPathService(db, catalog);
  }

  getProfileBySession(sessionToken: string): DeveloperProfile | null {
    if (!sessionToken) {
      return null;
    }

    const row = this.db
      .prepare(
        `SELECT id, session_token, recovery_code, display_label, specialization,
                experience_years, experience_summary, goal_type, goal_preset_id,
                goal_description, created_at, updated_at
         FROM profiles
         WHERE session_token = ?`
      )
      .get(sessionToken) as ProfileRow | undefined;

    if (!row) {
      return null;
    }

    return this.hydrateProfile(row);
  }

  saveProfileForSession(sessionToken: string, input: ProfileUpsertInput): DeveloperProfile {
    if (!sessionToken) {
      throw new ValidationDomainError('Session token is required.');
    }

    const dedupedExisting = this.validateAndDedupeExisting(input.existingSkills);
    const preset = input.goalPresetId && input.goalPresetId !== 'custom' ? getPresetById(input.goalPresetId) : undefined;
    if (input.goalPresetId && input.goalPresetId !== 'custom' && !preset) {
      throw new ValidationDomainError(`Unknown goal preset "${input.goalPresetId}".`);
    }

    const existingProfile = this.getProfileBySession(sessionToken);
    const now = new Date().toISOString();

    let resolvedTargets: TargetCompetencyEntry[];
    if (input.targetCompetencies !== undefined) {
      resolvedTargets = this.validateAndDedupeTargets(input.targetCompetencies);
    } else if (preset && (input.applyPreset || !existingProfile)) {
      const customExistingTargets =
        existingProfile?.targetCompetencies.filter((item) => item.source === 'custom') ?? [];
      const presetTargets: TargetCompetencyEntry[] = preset.competencies.map((comp) => ({
        skillId: comp.skillId,
        targetLevel: comp.targetLevel,
        source: 'preset',
        rationale: comp.rationale
      }));
      resolvedTargets = this.mergeTargets(presetTargets, customExistingTargets);
    } else if (existingProfile) {
      resolvedTargets = existingProfile.targetCompetencies;
    } else {
      resolvedTargets = [];
    }

    const profileId = existingProfile?.id ?? crypto.randomUUID();
    const recoveryCode = existingProfile?.recoveryCode ?? generateRecoveryCode();
    const createdAt = existingProfile?.createdAt ?? now;

    const saved = runInTransaction(this.db, () => {
      if (existingProfile) {
        this.db
          .prepare(
            `UPDATE profiles
             SET display_label = ?, specialization = ?, experience_years = ?,
                 experience_summary = ?, goal_type = ?, goal_preset_id = ?,
                 goal_description = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            input.displayLabel,
            input.specialization,
            input.experienceYears,
            input.experienceSummary,
            input.goalType,
            preset ? preset.id : null,
            input.goalDescription,
            now,
            profileId
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO profiles (
               id, session_token, recovery_code, display_label, specialization,
               experience_years, experience_summary, goal_type, goal_preset_id,
               goal_description, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            profileId,
            sessionToken,
            recoveryCode,
            input.displayLabel,
            input.specialization,
            input.experienceYears,
            input.experienceSummary,
            input.goalType,
            preset ? preset.id : null,
            input.goalDescription,
            createdAt,
            now
          );
      }

      this.replaceProfileSkills(profileId, dedupedExisting);
      this.replaceTargetCompetencies(profileId, resolvedTargets);

      const profile: DeveloperProfile = {
        id: profileId,
        recoveryCode,
        displayLabel: input.displayLabel,
        specialization: input.specialization,
        experienceYears: input.experienceYears,
        experienceSummary: input.experienceSummary,
        goalType: input.goalType,
        goalPresetId: preset ? preset.id : null,
        goalDescription: input.goalDescription,
        existingSkills: dedupedExisting,
        targetCompetencies: resolvedTargets,
        createdAt,
        updatedAt: now
      };

      this.persistGapSnapshot(profile, now);
      return profile;
    });

    return saved;
  }

  recoverProfileByCode(recoveryCode: string): { profile: DeveloperProfile; sessionToken: string } {
    const normalizedCode = recoveryCode.trim().toUpperCase();

    return runInTransaction(this.db, () => {
      const row = this.db
        .prepare(
          `SELECT id, session_token, recovery_code, display_label, specialization,
                  experience_years, experience_summary, goal_type, goal_preset_id,
                  goal_description, created_at, updated_at
           FROM profiles
           WHERE UPPER(recovery_code) = ?`
        )
        .get(normalizedCode) as ProfileRow | undefined;

      if (!row) {
        throw new ProfileNotFoundError('Recovery code not recognized. Verify the code and try again.');
      }

      const rotatedSessionToken = generateSessionToken();
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE profiles SET session_token = ?, updated_at = ? WHERE id = ?')
        .run(rotatedSessionToken, now, row.id);

      const updated = this.getProfileBySession(rotatedSessionToken);
      if (!updated) {
        throw new ProfileNotFoundError();
      }
      return { profile: updated, sessionToken: rotatedSessionToken };
    });
  }

  applyPresetToSession(sessionToken: string, presetId: string): GapAnalysisResult {
    const profile = this.getProfileBySession(sessionToken);
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    const preset = getPresetById(presetId);
    if (!preset) {
      throw new ValidationDomainError(`Unknown goal preset "${presetId}".`);
    }

    const customTargets = profile.targetCompetencies.filter((item) => item.source === 'custom');
    const presetTargets: TargetCompetencyEntry[] = preset.competencies.map((comp) => ({
      skillId: comp.skillId,
      targetLevel: comp.targetLevel,
      source: 'preset',
      rationale: comp.rationale
    }));
    const merged = this.mergeTargets(presetTargets, customTargets);
    const now = new Date().toISOString();

    return runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE profiles
           SET specialization = ?, goal_type = ?, goal_preset_id = ?, goal_description = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(preset.specialization, preset.goalType, preset.id, preset.summary, now, profile.id);

      this.replaceTargetCompetencies(profile.id, merged);
      const updatedProfile: DeveloperProfile = {
        ...profile,
        specialization: preset.specialization,
        goalType: preset.goalType,
        goalPresetId: preset.id,
        goalDescription: preset.summary,
        targetCompetencies: merged,
        updatedAt: now
      };
      return this.persistGapSnapshot(updatedProfile, now);
    });
  }

  addTargetSkill(sessionToken: string, input: TargetSkillAddInput): GapAnalysisResult {
    const profile = this.getProfileBySession(sessionToken);
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    this.assertKnownSkill(input.skillId);
    const now = new Date().toISOString();

    return runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO profile_target_competencies (profile_id, skill_id, target_level, source, rationale)
           VALUES (?, ?, ?, 'custom', ?)
           ON CONFLICT(profile_id, skill_id) DO UPDATE SET
             target_level = excluded.target_level,
             source = 'custom',
             rationale = CASE WHEN excluded.rationale <> '' THEN excluded.rationale ELSE profile_target_competencies.rationale END`
        )
        .run(profile.id, input.skillId, input.targetLevel, input.rationale);

      this.db.prepare('UPDATE profiles SET updated_at = ? WHERE id = ?').run(now, profile.id);
      const refreshed = this.getProfileBySession(sessionToken)!;
      return this.persistGapSnapshot(refreshed, now);
    });
  }

  updateTargetSkill(sessionToken: string, input: TargetSkillUpdateInput): GapAnalysisResult {
    const profile = this.getProfileBySession(sessionToken);
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    this.assertKnownSkill(input.skillId);
    const existing = profile.targetCompetencies.find((item) => item.skillId === input.skillId);
    if (!existing) {
      throw new ValidationDomainError(`Target skill "${input.skillId}" is not in your current goal.`);
    }

    const now = new Date().toISOString();
    return runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE profile_target_competencies
           SET target_level = ?, rationale = COALESCE(?, rationale)
           WHERE profile_id = ? AND skill_id = ?`
        )
        .run(input.targetLevel, input.rationale ?? null, profile.id, input.skillId);

      this.db.prepare('UPDATE profiles SET updated_at = ? WHERE id = ?').run(now, profile.id);
      const refreshed = this.getProfileBySession(sessionToken)!;
      return this.persistGapSnapshot(refreshed, now);
    });
  }

  removeTargetSkill(sessionToken: string, skillId: string): GapAnalysisResult {
    const profile = this.getProfileBySession(sessionToken);
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    this.assertKnownSkill(skillId);
    const now = new Date().toISOString();

    return runInTransaction(this.db, () => {
      const info = this.db
        .prepare('DELETE FROM profile_target_competencies WHERE profile_id = ? AND skill_id = ?')
        .run(profile.id, skillId);

      if (info.changes === 0) {
        throw new ValidationDomainError(`Target skill "${skillId}" is not in your current goal.`);
      }

      this.db.prepare('UPDATE profiles SET updated_at = ? WHERE id = ?').run(now, profile.id);
      const refreshed = this.getProfileBySession(sessionToken)!;
      return this.persistGapSnapshot(refreshed, now);
    });
  }

  getGapAnalysisForSession(sessionToken: string): GapAnalysisResult | null {
    const profile = this.getProfileBySession(sessionToken);
    if (!profile) {
      return null;
    }

    const snapshotRow = this.db
      .prepare('SELECT snapshot_json, updated_at FROM gap_snapshots WHERE profile_id = ?')
      .get(profile.id) as SnapshotRow | undefined;

    if (snapshotRow) {
      try {
        return JSON.parse(snapshotRow.snapshot_json) as GapAnalysisResult;
      } catch {
        // Recompute below if stored snapshot is unreadable
      }
    }

    return this.persistGapSnapshot(profile, new Date().toISOString());
  }

  private assertKnownSkill(skillId: string): void {
    if (!this.catalog.byId.has(skillId)) {
      throw new InvalidSkillError(skillId);
    }
  }

  private validateAndDedupeExisting(
    items: Array<{ skillId: string; level: ProficiencyLevel; yearsExperience: number }>
  ): ExistingSkillEntry[] {
    const byId = new Map<string, ExistingSkillEntry>();
    for (const item of items) {
      this.assertKnownSkill(item.skillId);
      byId.set(item.skillId, {
        skillId: item.skillId,
        level: item.level,
        yearsExperience: item.yearsExperience,
        selfReported: true
      });
    }
    return [...byId.values()];
  }

  private validateAndDedupeTargets(
    items: Array<{ skillId: string; targetLevel: ProficiencyLevel; source: 'preset' | 'custom'; rationale: string }>
  ): TargetCompetencyEntry[] {
    const byId = new Map<string, TargetCompetencyEntry>();
    for (const item of items) {
      this.assertKnownSkill(item.skillId);
      byId.set(item.skillId, {
        skillId: item.skillId,
        targetLevel: item.targetLevel,
        source: item.source,
        rationale: item.rationale
      });
    }
    return [...byId.values()];
  }

  private mergeTargets(
    presetTargets: TargetCompetencyEntry[],
    customTargets: TargetCompetencyEntry[]
  ): TargetCompetencyEntry[] {
    const byId = new Map<string, TargetCompetencyEntry>();
    for (const item of presetTargets) {
      byId.set(item.skillId, item);
    }
    for (const item of customTargets) {
      byId.set(item.skillId, item);
    }
    return [...byId.values()];
  }

  private replaceProfileSkills(profileId: string, skills: ExistingSkillEntry[]): void {
    this.db.prepare('DELETE FROM profile_skills WHERE profile_id = ?').run(profileId);
    const stmt = this.db.prepare(
      `INSERT INTO profile_skills (profile_id, skill_id, proficiency_level, years_experience, self_reported)
       VALUES (?, ?, ?, ?, 1)`
    );
    for (const skill of skills) {
      stmt.run(profileId, skill.skillId, skill.level, skill.yearsExperience);
    }
  }

  private replaceTargetCompetencies(profileId: string, targets: TargetCompetencyEntry[]): void {
    this.db.prepare('DELETE FROM profile_target_competencies WHERE profile_id = ?').run(profileId);
    const stmt = this.db.prepare(
      `INSERT INTO profile_target_competencies (profile_id, skill_id, target_level, source, rationale)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const target of targets) {
      stmt.run(profileId, target.skillId, target.targetLevel, target.source, target.rationale);
    }
  }

  private persistGapSnapshot(profile: DeveloperProfile, timestamp: string): GapAnalysisResult {
    const analysis = analyzeSkillGaps(profile, this.catalog);
    this.db
      .prepare(
        `INSERT INTO gap_snapshots (profile_id, snapshot_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           snapshot_json = excluded.snapshot_json,
           updated_at = excluded.updated_at`
      )
      .run(profile.id, JSON.stringify(analysis), timestamp);
    this.pathService.syncPathForProfile(profile, timestamp);
    return analysis;
  }

  private hydrateProfile(row: ProfileRow): DeveloperProfile {
    const skillRows = this.db
      .prepare(
        `SELECT skill_id, proficiency_level, years_experience, self_reported
         FROM profile_skills
         WHERE profile_id = ?`
      )
      .all(row.id) as unknown as SkillRow[];

    const targetRows = this.db
      .prepare(
        `SELECT skill_id, target_level, source, rationale
         FROM profile_target_competencies
         WHERE profile_id = ?`
      )
      .all(row.id) as unknown as TargetRow[];

    return {
      id: row.id,
      recoveryCode: row.recovery_code,
      displayLabel: row.display_label,
      specialization: row.specialization,
      experienceYears: row.experience_years,
      experienceSummary: row.experience_summary,
      goalType: row.goal_type,
      goalPresetId: row.goal_preset_id,
      goalDescription: row.goal_description,
      existingSkills: skillRows.map((s) => ({
        skillId: s.skill_id,
        level: s.proficiency_level,
        yearsExperience: s.years_experience,
        selfReported: true
      })),
      targetCompetencies: targetRows.map((t) => ({
        skillId: t.skill_id,
        targetLevel: t.target_level,
        source: t.source,
        rationale: t.rationale
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

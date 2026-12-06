import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/sqlite.js';
import { InvalidSkillError } from '../src/domain/gap-engine.js';
import { loadTaxonomyFromFile } from '../src/domain/taxonomy.js';
import {
  ProfileNotFoundError,
  ProfileService,
  ValidationDomainError,
  generateSessionToken
} from '../src/services/profile-service.js';

const catalog = loadTaxonomyFromFile(path.resolve(process.cwd(), 'skills.json'), true);
const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stackbridge-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Profile validation, isolation, and SQLite persistence', () => {
  it('creates, updates, isolates, and recovers profiles across application restarts', () => {
    const dbPath = createTempDbPath();
    const sessionA = generateSessionToken();
    const sessionB = generateSessionToken();

    // First application lifecycle
    const db1 = openDatabase(dbPath);
    const service1 = new ProfileService(db1, catalog);

    const createdA = service1.saveProfileForSession(sessionA, {
      displayLabel: 'AI Transitioner 01',
      specialization: 'ai_engineering',
      experienceYears: 4,
      experienceSummary: 'Backend APIs moving into AI systems',
      goalType: 'role',
      goalPresetId: 'ai-engineer-role',
      goalDescription: 'Build production LLM and RAG services',
      applyPreset: true,
      existingSkills: [
        { skillId: '75', level: 3, yearsExperience: 3 },
        { skillId: '377', level: 2, yearsExperience: 2 }
      ]
    });

    expect(createdA.specialization).toBe('ai_engineering');
    expect(createdA.existingSkills).toHaveLength(2);
    expect(createdA.existingSkills.every((s) => s.selfReported === true)).toBe(true);
    expect(createdA.targetCompetencies.length).toBeGreaterThanOrEqual(6);

    // Session isolation: sessionB cannot see sessionA
    expect(service1.getProfileBySession(sessionB)).toBeNull();
    expect(service1.getGapAnalysisForSession(sessionB)).toBeNull();

    // Add and remove target competencies persistently
    const afterAdd = service1.addTargetSkill(sessionA, {
      skillId: '13', // Docker
      targetLevel: 3,
      rationale: 'Containerize model inference'
    });
    expect(afterAdd.items.some((i) => i.skillId === '13' && i.status === 'missing')).toBe(true);

    const afterUpdate = service1.updateTargetSkill(sessionA, {
      skillId: '377', // REST API (currently level 2) -> bump target to 4
      targetLevel: 4
    });
    const restItem = afterUpdate.items.find((i) => i.skillId === '377');
    expect(restItem?.status).toBe('insufficient');
    expect(restItem?.levelDelta).toBe(2);

    const afterRemove = service1.removeTargetSkill(sessionA, '612'); // Remove LangChain
    expect(afterRemove.items.some((i) => i.skillId === '612')).toBe(false);

    db1.close();

    // Second application lifecycle (simulates process restart)
    const db2 = openDatabase(dbPath);
    const service2 = new ProfileService(db2, catalog);

    const reloadedA = service2.getProfileBySession(sessionA);
    expect(reloadedA).not.toBeNull();
    expect(reloadedA?.displayLabel).toBe('AI Transitioner 01');
    expect(reloadedA?.targetCompetencies.some((t) => t.skillId === '13')).toBe(true);
    expect(reloadedA?.targetCompetencies.some((t) => t.skillId === '612')).toBe(false);

    const reloadedGap = service2.getGapAnalysisForSession(sessionA);
    expect(reloadedGap?.items.find((i) => i.skillId === '377')?.targetLevel).toBe(4);

    // Recover using private recovery code and rotate to a fresh session token
    const recovered = service2.recoverProfileByCode(createdA.recoveryCode);
    expect(recovered.profile.id).toBe(createdA.id);
    expect(recovered.sessionToken).not.toBe(sessionA);
    expect(recovered.sessionToken).toMatch(/^[a-f0-9]{48}$/);
    expect(service2.getProfileBySession(sessionA)).toBeNull();
    expect(service2.getProfileBySession(recovered.sessionToken)?.id).toBe(createdA.id);

    db2.close();
  });

  it('rotates session token on recovery without colliding with another active profile', () => {
    const db = openDatabase(':memory:');
    const service = new ProfileService(db, catalog);
    const sessionA = generateSessionToken();
    const sessionB = generateSessionToken();

    const profileA = service.saveProfileForSession(sessionA, {
      displayLabel: 'Profile A',
      specialization: 'backend',
      experienceYears: 4,
      experienceSummary: 'Node services',
      goalType: 'role',
      goalPresetId: 'backend-engineer-role',
      goalDescription: 'Backend role',
      applyPreset: true,
      existingSkills: [{ skillId: '33', level: 3, yearsExperience: 3 }]
    });

    const profileB = service.saveProfileForSession(sessionB, {
      displayLabel: 'Profile B',
      specialization: 'frontend',
      experienceYears: 2,
      experienceSummary: 'UI components',
      goalType: 'role',
      goalPresetId: 'frontend-engineer-role',
      goalDescription: 'Frontend role',
      applyPreset: true,
      existingSkills: [{ skillId: '9', level: 2, yearsExperience: 1 }]
    });

    const recoveredB = service.recoverProfileByCode(profileB.recoveryCode);
    expect(recoveredB.profile.id).toBe(profileB.id);
    expect(recoveredB.sessionToken).not.toBe(sessionA);
    expect(recoveredB.sessionToken).not.toBe(sessionB);

    // Old session B token is invalidated; Profile A remains intact
    expect(service.getProfileBySession(sessionB)).toBeNull();
    expect(service.getProfileBySession(recoveredB.sessionToken)?.displayLabel).toBe('Profile B');
    expect(service.getProfileBySession(sessionA)?.id).toBe(profileA.id);
    expect(service.getProfileBySession(sessionA)?.existingSkills[0]?.skillId).toBe('33');

    // Invalid recovery code leaves both profiles untouched
    expect(() => service.recoverProfileByCode('SB-0000-0000-0000-0000')).toThrowError(ProfileNotFoundError);
    expect(service.getProfileBySession(sessionA)?.id).toBe(profileA.id);
    expect(service.getProfileBySession(recoveredB.sessionToken)?.id).toBe(profileB.id);

    db.close();
  });

  it('rejects unknown skill IDs, unknown presets, and invalid recovery codes', () => {
    const db = openDatabase(':memory:');
    const service = new ProfileService(db, catalog);
    const session = generateSessionToken();

    expect(() =>
      service.saveProfileForSession(session, {
        displayLabel: 'Tester',
        specialization: 'custom',
        experienceYears: 1,
        experienceSummary: '',
        goalType: 'project',
        goalPresetId: null,
        goalDescription: 'Build custom app',
        applyPreset: false,
        existingSkills: [{ skillId: 'not-a-skill', level: 2, yearsExperience: 1 }]
      })
    ).toThrowError(InvalidSkillError);

    expect(() =>
      service.saveProfileForSession(session, {
        displayLabel: 'Tester',
        specialization: 'backend',
        experienceYears: 1,
        experienceSummary: '',
        goalType: 'role',
        goalPresetId: 'non-existent-preset',
        goalDescription: 'Backend role',
        applyPreset: true,
        existingSkills: []
      })
    ).toThrowError(ValidationDomainError);

    expect(() => service.recoverProfileByCode('SB-INVALID-CODE')).toThrowError(ProfileNotFoundError);

    db.close();
  });
});

import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { InvalidSkillError, analyzeSkillGaps } from '../src/domain/gap-engine.js';
import { GOAL_PRESETS } from '../src/domain/presets.js';
import { loadTaxonomyFromFile } from '../src/domain/taxonomy.js';
import type { DeveloperProfile, Specialization } from '../src/domain/types.js';

const catalog = loadTaxonomyFromFile(path.resolve(process.cwd(), 'skills.json'), true);

function makeProfile(overrides: Partial<DeveloperProfile> = {}): DeveloperProfile {
  return {
    id: 'profile-1',
    recoveryCode: 'SB-0000-0000-0000-0001',
    displayLabel: 'Synthetic Learner',
    specialization: 'backend',
    experienceYears: 3,
    experienceSummary: 'Built web APIs',
    goalType: 'role',
    goalPresetId: 'backend-engineer-role',
    goalDescription: 'Backend Engineering role',
    existingSkills: [],
    targetCompetencies: [],
    createdAt: '2026-12-05T21:00:00.000Z',
    updatedAt: '2026-12-05T21:00:00.000Z',
    ...overrides
  };
}

describe('Shared gap-analysis engine', () => {
  it('identifies missing, insufficient, and satisfied skills with clear explanations', () => {
    const profile = makeProfile({
      existingSkills: [
        { skillId: '33', level: 2, yearsExperience: 1, selfReported: true }, // Node.js: target 3 -> insufficient
        { skillId: '233', level: 3, yearsExperience: 3, selfReported: true }, // Git: target 2 -> satisfied
        { skillId: '7', level: 3, yearsExperience: 3, selfReported: true } // JavaScript prereq met
      ],
      targetCompetencies: [
        { skillId: '33', targetLevel: 3, source: 'preset', rationale: 'Server runtime' },
        { skillId: '233', targetLevel: 2, source: 'preset', rationale: 'Version control' },
        { skillId: '14', targetLevel: 3, source: 'custom', rationale: 'Primary database' } // PostgreSQL: missing + unmet SQL prereq
      ]
    });

    const result = analyzeSkillGaps(profile, catalog);

    expect(result.summary).toEqual({
      totalTargets: 3,
      missingCount: 1,
      insufficientCount: 1,
      satisfiedCount: 1,
      readinessPercent: 50 // (0 + 2 + 2) / (3 + 2 + 3) = 4/8 = 50%
    });

    expect(result.missing[0]?.skillId).toBe('14');
    expect(result.missing[0]?.unmetPrerequisites.map((p) => p.skillId)).toEqual(['92']);
    expect(result.missing[0]?.explanation).toContain('Added as a custom target competency');
    expect(result.missing[0]?.explanation).toContain('Official taxonomy: SQL > PostgreSQL (#14)');
    expect(result.missing[0]?.explanation).toContain('SQL');

    expect(result.insufficient[0]?.skillId).toBe('33');
    expect(result.insufficient[0]?.levelDelta).toBe(1);
    expect(result.insufficient[0]?.currentLevelLabel).toContain('self-reported');

    expect(result.satisfied[0]?.skillId).toBe('233');
    expect(result.satisfied[0]?.levelDelta).toBe(0);
  });

  it('serves all supported specializations uniformly through one shared engine', () => {
    const specs: Specialization[] = [
      'ml_engineering',
      'ai_engineering',
      'frontend',
      'backend',
      'fullstack',
      'data_engineering',
      'devops'
    ];

    for (const spec of specs) {
      const preset = GOAL_PRESETS.find((p) => p.specialization === spec);
      expect(preset).toBeDefined();

      const profile = makeProfile({
        specialization: spec,
        goalType: preset!.goalType,
        goalPresetId: preset!.id,
        goalDescription: preset!.summary,
        existingSkills: [{ skillId: preset!.competencies[0]!.skillId, level: 4, yearsExperience: 4, selfReported: true }],
        targetCompetencies: preset!.competencies.map((c) => ({
          skillId: c.skillId,
          targetLevel: c.targetLevel,
          source: 'preset',
          rationale: c.rationale
        }))
      });

      const analysis = analyzeSkillGaps(profile, catalog);
      expect(analysis.specialization).toBe(spec);
      expect(analysis.summary.satisfiedCount).toBe(1);
      expect(analysis.summary.missingCount).toBe(preset!.competencies.length - 1);
    }
  });

  it('rejects unknown skill IDs cleanly', () => {
    const profile = makeProfile({
      targetCompetencies: [{ skillId: '999999', targetLevel: 3, source: 'custom', rationale: '' }]
    });

    expect(() => analyzeSkillGaps(profile, catalog)).toThrowError(InvalidSkillError);
  });

  it('returns 0 readinessPercent when no target competencies are configured', () => {
    const profile = makeProfile({
      existingSkills: [{ skillId: '75', level: 4, yearsExperience: 5, selfReported: true }],
      targetCompetencies: []
    });

    const result = analyzeSkillGaps(profile, catalog);
    expect(result.summary).toEqual({
      totalTargets: 0,
      missingCount: 0,
      insufficientCount: 0,
      satisfiedCount: 0,
      readinessPercent: 0
    });
  });
});

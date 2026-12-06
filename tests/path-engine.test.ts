import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LearningPathConfigError,
  generateLearningPath,
  validatePrerequisiteGraph
} from '../src/domain/path-engine.js';
import { APPLICATION_PREREQUISITES, getPresetById } from '../src/domain/presets.js';
import { resolveStepTemplate } from '../src/domain/task-templates.js';
import { loadTaxonomyFromFile } from '../src/domain/taxonomy.js';
import type { DeveloperProfile, PrerequisiteMap } from '../src/domain/types.js';

const catalog = loadTaxonomyFromFile(path.resolve(process.cwd(), 'skills.json'), true);

function makeProfile(overrides: Partial<DeveloperProfile> = {}): DeveloperProfile {
  return {
    id: 'profile-m4',
    recoveryCode: 'SB-0000-0000-0000-0002',
    displayLabel: 'Path Learner',
    specialization: 'backend',
    experienceYears: 2,
    experienceSummary: 'General coding',
    goalType: 'role',
    goalPresetId: null,
    goalDescription: 'Build backend skills',
    existingSkills: [],
    targetCompetencies: [],
    createdAt: '2026-12-06T09:00:00.000Z',
    updatedAt: '2026-12-06T09:00:00.000Z',
    ...overrides
  };
}

describe('Deterministic learning-path engine (M4)', () => {
  it('generates identical deterministic order across repeated calls', () => {
    const preset = getPresetById('backend-engineer-role')!;
    const profile = makeProfile({
      specialization: preset.specialization,
      goalPresetId: preset.id,
      goalDescription: preset.summary,
      targetCompetencies: preset.competencies.map((c) => ({
        skillId: c.skillId,
        targetLevel: c.targetLevel,
        source: 'preset',
        rationale: c.rationale
      }))
    });

    const run1 = generateLearningPath(profile, catalog);
    const run2 = generateLearningPath(profile, catalog);

    expect(run1.status).toBe('active');
    expect(run1.steps.map((s) => s.stepKey)).toEqual(run2.steps.map((s) => s.stepKey));
    expect(run1.steps.map((s) => s.requirementHash)).toEqual(run2.steps.map((s) => s.requirementHash));
  });

  it('includes missing transitive prerequisites without duplicating shared prerequisites', () => {
    // Next.js (113) -> React.js (9) & Node.js (33); React -> JS (7), HTML (21), CSS (22); Node -> JS (7)
    const profile = makeProfile({
      specialization: 'fullstack',
      goalDescription: 'Learn Next.js from scratch',
      targetCompetencies: [{ skillId: '113', targetLevel: 3, source: 'custom', rationale: 'Full-stack framework' }]
    });

    const plan = generateLearningPath(profile, catalog);
    const ids = plan.steps.map((s) => s.skillId);

    // No duplicates (JavaScript '7' appears once even though required by both React.js and Node.js)
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('7');
    expect(ids).toContain('21');
    expect(ids).toContain('22');
    expect(ids).toContain('9');
    expect(ids).toContain('33');
    expect(ids).toContain('113');

    const indexOf = (skillId: string): number => ids.indexOf(skillId);
    expect(indexOf('7')).toBeLessThan(indexOf('9'));
    expect(indexOf('7')).toBeLessThan(indexOf('33'));
    expect(indexOf('21')).toBeLessThan(indexOf('9'));
    expect(indexOf('22')).toBeLessThan(indexOf('9'));
    expect(indexOf('9')).toBeLessThan(indexOf('113'));
    expect(indexOf('33')).toBeLessThan(indexOf('113'));

    const jsStep = plan.steps.find((s) => s.skillId === '7')!;
    expect(jsStep.inclusionReason).toBe('prerequisite');
    expect(jsStep.whyNeeded).toContain('React.js');
    expect(jsStep.whyNeeded).toContain('Node.js');
  });

  it('distinguishes missing vs insufficient competencies and omits already-satisfied targets', () => {
    const profile = makeProfile({
      specialization: 'backend',
      existingSkills: [
        { skillId: '7', level: 3, yearsExperience: 3, selfReported: true }, // JavaScript satisfied
        { skillId: '33', level: 2, yearsExperience: 1, selfReported: true }, // Node.js insufficient (target 3)
        { skillId: '233', level: 4, yearsExperience: 4, selfReported: true } // Git satisfied (target 2)
      ],
      targetCompetencies: [
        { skillId: '33', targetLevel: 3, source: 'custom', rationale: 'Server runtime' },
        { skillId: '233', targetLevel: 2, source: 'custom', rationale: 'Version control' },
        { skillId: '14', targetLevel: 3, source: 'custom', rationale: 'Database' } // missing + unmet SQL (92) prereq
      ]
    });

    const plan = generateLearningPath(profile, catalog);
    const ids = plan.steps.map((s) => s.skillId);

    expect(ids).not.toContain('233'); // satisfied
    expect(ids).not.toContain('7'); // satisfied prerequisite
    expect(ids).toContain('92'); // missing SQL prerequisite
    expect(ids).toContain('14'); // missing PostgreSQL target
    expect(ids).toContain('33'); // insufficient Node.js target

    expect(ids.indexOf('92')).toBeLessThan(ids.indexOf('14'));
    const nodeStep = plan.steps.find((s) => s.skillId === '33')!;
    expect(nodeStep.currentLevel).toBe(2);
    expect(nodeStep.targetLevel).toBe(3);
  });

  it('handles empty target lists and already-satisfied goals cleanly', () => {
    const emptyPlan = generateLearningPath(makeProfile({ targetCompetencies: [] }), catalog);
    expect(emptyPlan.status).toBe('no_targets');
    expect(emptyPlan.steps).toEqual([]);

    const satisfiedPlan = generateLearningPath(
      makeProfile({
        existingSkills: [
          { skillId: '7', level: 3, yearsExperience: 3, selfReported: true },
          { skillId: '26', level: 3, yearsExperience: 2, selfReported: true }
        ],
        targetCompetencies: [{ skillId: '26', targetLevel: 3, source: 'custom', rationale: 'Strict TS' }]
      }),
      catalog
    );
    expect(satisfiedPlan.status).toBe('goal_satisfied');
    expect(satisfiedPlan.steps).toEqual([]);
  });

  it('detects cycles, self-dependencies, unknown dependency references, and invalid levels', () => {
    const cycleMap: PrerequisiteMap = {
      '26': [{ skillId: '33', minLevel: 2 }],
      '33': [{ skillId: '26', minLevel: 2 }]
    };
    expect(() => validatePrerequisiteGraph(catalog, cycleMap)).toThrowError(LearningPathConfigError);

    const selfCycle: PrerequisiteMap = {
      '26': [{ skillId: '26', minLevel: 2 }]
    };
    expect(() => validatePrerequisiteGraph(catalog, selfCycle)).toThrowError(LearningPathConfigError);

    const unknownDep: PrerequisiteMap = {
      '26': [{ skillId: '999999', minLevel: 2 }]
    };
    expect(() => validatePrerequisiteGraph(catalog, unknownDep)).toThrowError(LearningPathConfigError);

    expect(() => validatePrerequisiteGraph(catalog, APPLICATION_PREREQUISITES)).not.toThrow();
  });

  it('generates valid representative ML, AI, Frontend, and Backend paths via one shared engine', () => {
    for (const presetId of [
      'ml-engineer-role',
      'ai-engineer-role',
      'frontend-engineer-role',
      'backend-engineer-role'
    ]) {
      const preset = getPresetById(presetId)!;
      const profile = makeProfile({
        specialization: preset.specialization,
        goalType: preset.goalType,
        goalPresetId: preset.id,
        goalDescription: preset.summary,
        targetCompetencies: preset.competencies.map((c) => ({
          skillId: c.skillId,
          targetLevel: c.targetLevel,
          source: 'preset',
          rationale: c.rationale
        }))
      });

      const plan = generateLearningPath(profile, catalog);
      expect(plan.status).toBe('active');
      expect(plan.steps.length).toBeGreaterThanOrEqual(preset.competencies.length);

      for (const step of plan.steps) {
        expect(step.stepKey).toBe(`${step.skillId}@L${step.targetLevel}`);
        expect(step.practicalTask.length).toBeGreaterThan(10);
        expect(step.completionCondition.length).toBeGreaterThan(10);
        expect(step.estimatedEffort).toContain('approx.');
        for (const prereq of step.prerequisites) {
          const prereqStep = plan.steps.find((s) => s.skillId === prereq.skillId);
          if (prereqStep) {
            expect(prereqStep.order).toBeLessThan(step.order);
          }
        }
      }
    }
  });

  it('provides curated educational tasks and verified official links across all specializations without stale unmet warnings', () => {
    const curatedSkillIds = [
      '559', // Prompt Engineering
      '1319', // RAG
      '1574', // AI Engineering
      '385', // Machine Learning
      '221', // API
      '377', // REST API
      '1203', // JWT
      '179', // Data Engineering
      '204', // Linux
      '97', // Bash
      '113', // Next.js
      '5', // MySQL
      'ext:llm-evaluation',
      'ext:etl-orchestration',
      'ext:web-accessibility',
      'ext:model-evaluation'
    ];

    for (const id of curatedSkillIds) {
      const skill = catalog.byId.get(id)!;
      expect(skill).toBeDefined();
      const resolved = resolveStepTemplate(skill, 3);
      expect(resolved.practicalTask.length).toBeGreaterThan(25);
      expect(resolved.completionCondition.length).toBeGreaterThan(25);
    }

    expect(resolveStepTemplate(catalog.byId.get('113')!, 3).resource?.url).toBe('https://nextjs.org/docs');
    expect(resolveStepTemplate(catalog.byId.get('559')!, 3).resource).toBeNull();
    expect(resolveStepTemplate(catalog.byId.get('1319')!, 3).resource).toBeNull();

    const profile = makeProfile({
      specialization: 'ai_engineering',
      goalDescription: 'Build AI RAG service',
      targetCompetencies: [
        { skillId: '1319', targetLevel: 3, source: 'preset', rationale: 'Retrieval grounding' }
      ]
    });
    const plan = generateLearningPath(profile, catalog);
    for (const step of plan.steps) {
      expect(step.whyNeeded).not.toContain('currently unmet');
    }
  });
});

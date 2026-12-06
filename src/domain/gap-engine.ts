import { APPLICATION_PREREQUISITES, getPresetById } from './presets.js';
import {
  getProficiencyLabel,
  getSpecializationLabel,
  type DeveloperProfile,
  type GapAnalysisResult,
  type GapItem,
  type GapStatus,
  type SkillCatalog,
  type UnmetPrerequisite
} from './types.js';

export class InvalidSkillError extends Error {
  constructor(public readonly skillId: string) {
    super(`Unknown skill ID: "${skillId}". Only official skills.json entries or registered application extensions are allowed.`);
    this.name = 'InvalidSkillError';
  }
}

const STATUS_ORDER: Record<GapStatus, number> = {
  missing: 0,
  insufficient: 1,
  satisfied: 2
};

/**
 * Shared deterministic gap-analysis engine used uniformly across every specialization.
 */
export function analyzeSkillGaps(profile: DeveloperProfile, catalog: SkillCatalog): GapAnalysisResult {
  const existingMap = new Map(profile.existingSkills.map((entry) => [entry.skillId, entry]));
  const preset = getPresetById(profile.goalPresetId);
  const presetMap = new Map(preset?.competencies.map((item) => [item.skillId, item]) ?? []);

  const items: GapItem[] = profile.targetCompetencies.map((target) => {
    const skill = catalog.byId.get(target.skillId);
    if (!skill) {
      throw new InvalidSkillError(target.skillId);
    }

    const existing = existingMap.get(target.skillId);
    const currentLevel = existing ? existing.level : 0;
    const levelDelta = Math.max(0, target.targetLevel - currentLevel);

    let status: GapStatus;
    if (currentLevel === 0) {
      status = 'missing';
    } else if (currentLevel < target.targetLevel) {
      status = 'insufficient';
    } else {
      status = 'satisfied';
    }

    const prereqSpecs = APPLICATION_PREREQUISITES[target.skillId] ?? [];
    const unmetPrerequisites: UnmetPrerequisite[] = [];
    for (const prereq of prereqSpecs) {
      const prereqSkill = catalog.byId.get(prereq.skillId);
      if (!prereqSkill) {
        continue;
      }
      const learnerLevel = existingMap.get(prereq.skillId)?.level ?? 0;
      if (learnerLevel < prereq.minLevel) {
        unmetPrerequisites.push({
          skillId: prereq.skillId,
          skillName: prereqSkill.name,
          requiredLevel: prereq.minLevel,
          currentLevel: learnerLevel
        });
      }
    }

    const presetSpec = presetMap.get(target.skillId);
    const reasonParts: string[] = [];
    if (target.source === 'preset' && preset) {
      reasonParts.push(`Included by preset "${preset.title}" (${getSpecializationLabel(preset.specialization)}).`);
      if (target.rationale || presetSpec?.rationale) {
        reasonParts.push(target.rationale || presetSpec!.rationale);
      }
    } else {
      reasonParts.push('Added as a custom target competency.');
      if (target.rationale) {
        reasonParts.push(target.rationale);
      }
    }

    if (skill.origin === 'official') {
      reasonParts.push(`Official taxonomy: ${skill.taxonomyPath.join(' > ')} (#${skill.officialId}).`);
    } else {
      reasonParts.push('Application-defined skill extension (outside official skills.json).');
    }

    if (unmetPrerequisites.length > 0) {
      const prereqList = unmetPrerequisites
        .map((p) => `${p.skillName} (need ${p.requiredLevel}/4, have ${p.currentLevel}/4)`)
        .join(', ');
      reasonParts.push(`Application prerequisites currently unmet: ${prereqList}.`);
    } else if (prereqSpecs.length > 0) {
      reasonParts.push('All application-defined prerequisites are met.');
    }

    return {
      skillId: skill.id,
      officialId: skill.officialId,
      skillName: skill.name,
      origin: skill.origin,
      taxonomyPath: skill.taxonomyPath,
      status,
      currentLevel,
      currentLevelLabel: getProficiencyLabel(currentLevel, existing !== undefined),
      targetLevel: target.targetLevel,
      targetLevelLabel: getProficiencyLabel(target.targetLevel, false),
      levelDelta,
      source: target.source,
      unmetPrerequisites,
      explanation: reasonParts.join(' ')
    };
  });

  items.sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) {
      return statusDiff;
    }
    const deltaDiff = b.levelDelta - a.levelDelta;
    if (deltaDiff !== 0) {
      return deltaDiff;
    }
    return a.skillName.localeCompare(b.skillName);
  });

  const missing = items.filter((item) => item.status === 'missing');
  const insufficient = items.filter((item) => item.status === 'insufficient');
  const satisfied = items.filter((item) => item.status === 'satisfied');

  const totalTargetPoints = items.reduce((sum, item) => sum + item.targetLevel, 0);
  const coveredPoints = items.reduce((sum, item) => sum + Math.min(item.currentLevel, item.targetLevel), 0);
  const readinessPercent =
    totalTargetPoints === 0 ? 100 : Math.round((coveredPoints / totalTargetPoints) * 100);

  return {
    profileId: profile.id,
    specialization: profile.specialization,
    goalType: profile.goalType,
    goalPresetId: profile.goalPresetId,
    goalDescription: profile.goalDescription,
    generatedAt: new Date().toISOString(),
    summary: {
      totalTargets: items.length,
      missingCount: missing.length,
      insufficientCount: insufficient.length,
      satisfiedCount: satisfied.length,
      readinessPercent
    },
    items,
    missing,
    insufficient,
    satisfied
  };
}

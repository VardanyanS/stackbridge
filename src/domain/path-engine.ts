import crypto from 'node:crypto';
import { analyzeSkillGaps, InvalidSkillError } from './gap-engine.js';
import { APPLICATION_PREREQUISITES } from './presets.js';
import { resolveStepTemplate, type RenderedStepTemplate } from './task-templates.js';
import {
  getProficiencyLabel,
  type DeveloperProfile,
  type LearningPathPlan,
  type LearningStepSpec,
  type PrerequisiteMap,
  type ProficiencyLevel,
  type SkillCatalog,
  type SkillNode,
  type StepInclusionReason,
  type StepPrerequisiteRef
} from './types.js';

export type StepTemplateResolver = (
  skill: SkillNode,
  currentLevel: number,
  targetLevel: ProficiencyLevel
) => RenderedStepTemplate;

export class LearningPathConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LearningPathConfigError';
  }
}

export function buildStepKey(skillId: string, targetLevel: ProficiencyLevel): string {
  return `${skillId}@L${targetLevel}`;
}

export function computeRequirementHash(
  skillId: string,
  targetLevel: ProficiencyLevel,
  completionCondition: string
): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ skillId, targetLevel, completionCondition }))
    .digest('hex')
    .slice(0, 16);
}

/**
 * Validates application-defined prerequisite edges against the catalog and verifies acyclicity.
 */
export function validatePrerequisiteGraph(catalog: SkillCatalog, prerequisites: PrerequisiteMap): void {
  for (const [skillId, edges] of Object.entries(prerequisites)) {
    if (!catalog.byId.has(skillId)) {
      throw new LearningPathConfigError(`Prerequisite configuration references unknown skill ID "${skillId}".`);
    }
    for (const edge of edges) {
      if (!catalog.byId.has(edge.skillId)) {
        throw new LearningPathConfigError(
          `Skill "${skillId}" lists unknown prerequisite skill ID "${edge.skillId}".`
        );
      }
      if (edge.skillId === skillId) {
        throw new LearningPathConfigError(`Self-referential prerequisite cycle detected on skill "${skillId}".`);
      }
      if (edge.minLevel < 1 || edge.minLevel > 4) {
        throw new LearningPathConfigError(
          `Invalid prerequisite proficiency level ${edge.minLevel} for "${skillId}" -> "${edge.skillId}".`
        );
      }
    }
  }

  // 3-color DFS cycle detection across the prerequisite graph
  const visitState = new Map<string, 'visiting' | 'visited'>();

  const dfs = (nodeId: string, trail: string[]): void => {
    const state = visitState.get(nodeId);
    if (state === 'visiting') {
      throw new LearningPathConfigError(
        `Prerequisite cycle detected: ${[...trail, nodeId].join(' -> ')}`
      );
    }
    if (state === 'visited') {
      return;
    }

    visitState.set(nodeId, 'visiting');
    for (const edge of prerequisites[nodeId] ?? []) {
      dfs(edge.skillId, [...trail, nodeId]);
    }
    visitState.set(nodeId, 'visited');
  };

  for (const skillId of Object.keys(prerequisites)) {
    dfs(skillId, []);
  }
}

interface PendingStepNode {
  skillId: string;
  currentLevel: number;
  targetLevel: ProficiencyLevel;
  isExplicitTarget: boolean;
  isPrerequisite: boolean;
  targetExplanation: string;
  requiredByNames: Set<string>;
}

/**
 * Shared deterministic learning-path engine used uniformly across every specialization.
 */
export function generateLearningPath(
  profile: DeveloperProfile,
  catalog: SkillCatalog,
  prerequisites: PrerequisiteMap = APPLICATION_PREREQUISITES,
  resolveTemplate: StepTemplateResolver = resolveStepTemplate
): LearningPathPlan {
  validatePrerequisiteGraph(catalog, prerequisites);
  const gapResult = analyzeSkillGaps(profile, catalog);

  if (profile.targetCompetencies.length === 0) {
    return {
      profileId: profile.id,
      specialization: profile.specialization,
      goalType: profile.goalType,
      goalPresetId: profile.goalPresetId,
      goalDescription: profile.goalDescription,
      status: 'no_targets',
      generatedAt: new Date().toISOString(),
      steps: []
    };
  }

  const existingMap = new Map(profile.existingSkills.map((s) => [s.skillId, s.level]));
  const pending = new Map<string, PendingStepNode>();

  const ensureSkillRequirement = (
    skillId: string,
    requiredLevel: ProficiencyLevel,
    sourceKind: 'target' | 'prerequisite',
    context: { targetExplanation?: string; downstreamSkillName?: string }
  ): void => {
    const skill = catalog.byId.get(skillId);
    if (!skill) {
      throw new InvalidSkillError(skillId);
    }

    const currentLevel = existingMap.get(skillId) ?? 0;
    if (currentLevel >= requiredLevel) {
      return;
    }

    const existingNode = pending.get(skillId);
    if (existingNode) {
      if (requiredLevel > existingNode.targetLevel) {
        existingNode.targetLevel = requiredLevel;
      }
      if (sourceKind === 'target') {
        existingNode.isExplicitTarget = true;
        if (context.targetExplanation) {
          existingNode.targetExplanation = context.targetExplanation;
        }
      } else {
        existingNode.isPrerequisite = true;
        if (context.downstreamSkillName) {
          existingNode.requiredByNames.add(context.downstreamSkillName);
        }
      }
    } else {
      pending.set(skillId, {
        skillId,
        currentLevel,
        targetLevel: requiredLevel,
        isExplicitTarget: sourceKind === 'target',
        isPrerequisite: sourceKind === 'prerequisite',
        targetExplanation: context.targetExplanation ?? '',
        requiredByNames: new Set(context.downstreamSkillName ? [context.downstreamSkillName] : [])
      });
    }

    // Transitively walk unsatisfied application prerequisites
    for (const prereqEdge of prerequisites[skillId] ?? []) {
      ensureSkillRequirement(prereqEdge.skillId, prereqEdge.minLevel, 'prerequisite', {
        downstreamSkillName: skill.name
      });
    }
  };

  for (const item of gapResult.items) {
    if (item.status === 'missing' || item.status === 'insufficient') {
      // Strip transient gap-time prerequisite warning; live prerequisite status is rendered dynamically per path step.
      const staticExplanation = item.explanation
        .replace(/\s*Application prerequisites currently unmet:[^.]*\./g, '')
        .trim();
      ensureSkillRequirement(item.skillId, item.targetLevel, 'target', {
        targetExplanation: staticExplanation
      });
    } else {
      // Already-satisfied explicit targets do not generate steps unless a prerequisite requires a higher level
      for (const prereqEdge of prerequisites[item.skillId] ?? []) {
        const currentPrereqLevel = existingMap.get(prereqEdge.skillId) ?? 0;
        if (currentPrereqLevel < prereqEdge.minLevel) {
          ensureSkillRequirement(prereqEdge.skillId, prereqEdge.minLevel, 'prerequisite', {
            downstreamSkillName: item.skillName
          });
        }
      }
    }
  }

  if (pending.size === 0) {
    return {
      profileId: profile.id,
      specialization: profile.specialization,
      goalType: profile.goalType,
      goalPresetId: profile.goalPresetId,
      goalDescription: profile.goalDescription,
      status: 'goal_satisfied',
      generatedAt: new Date().toISOString(),
      steps: []
    };
  }

  // Build DAG edges among active pending steps (prereqId -> dependentId)
  const activePrereqsBySkill = new Map<string, StepPrerequisiteRef[]>();
  const dependentsBySkill = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const skillId of pending.keys()) {
    activePrereqsBySkill.set(skillId, []);
    dependentsBySkill.set(skillId, []);
    inDegree.set(skillId, 0);
  }

  for (const [skillId] of pending) {
    for (const edge of prerequisites[skillId] ?? []) {
      if (pending.has(edge.skillId)) {
        const prereqSkill = catalog.byId.get(edge.skillId)!;
        activePrereqsBySkill.get(skillId)!.push({
          skillId: edge.skillId,
          skillName: prereqSkill.name,
          requiredLevel: edge.minLevel
        });
        dependentsBySkill.get(edge.skillId)!.push(skillId);
        inDegree.set(skillId, (inDegree.get(skillId) ?? 0) + 1);
      }
    }
  }

  // Kahn's topological sort with deterministic priority tie-breaker
  const ready: string[] = [];
  for (const [skillId, deg] of inDegree.entries()) {
    if (deg === 0) {
      ready.push(skillId);
    }
  }

  const compareReady = (aId: string, bId: string): number => {
    const aNode = pending.get(aId)!;
    const bNode = pending.get(bId)!;
    const aSkill = catalog.byId.get(aId)!;
    const bSkill = catalog.byId.get(bId)!;

    // Prioritize skills that unblock more downstream steps
    const aUnblocks = dependentsBySkill.get(aId)?.length ?? 0;
    const bUnblocks = dependentsBySkill.get(bId)?.length ?? 0;
    if (aUnblocks !== bUnblocks) {
      return bUnblocks - aUnblocks;
    }

    // Prioritize foundational prerequisite-only items before pure targets
    const aPrereqOnly = !aNode.isExplicitTarget && aNode.isPrerequisite ? 0 : 1;
    const bPrereqOnly = !bNode.isExplicitTarget && bNode.isPrerequisite ? 0 : 1;
    if (aPrereqOnly !== bPrereqOnly) {
      return aPrereqOnly - bPrereqOnly;
    }

    const nameDiff = aSkill.name.localeCompare(bSkill.name);
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return aId.localeCompare(bId);
  };

  const orderedIds: string[] = [];
  while (ready.length > 0) {
    ready.sort(compareReady);
    const nextId = ready.shift()!;
    orderedIds.push(nextId);

    for (const dependentId of dependentsBySkill.get(nextId) ?? []) {
      const nextDeg = (inDegree.get(dependentId) ?? 1) - 1;
      inDegree.set(dependentId, nextDeg);
      if (nextDeg === 0) {
        ready.push(dependentId);
      }
    }
  }

  if (orderedIds.length !== pending.size) {
    throw new LearningPathConfigError('Unable to order learning path due to unresolved prerequisite cycle.');
  }

  const steps: LearningStepSpec[] = orderedIds.map((skillId, idx) => {
    const node = pending.get(skillId)!;
    const skill = catalog.byId.get(skillId)!;
    const prereqs = (activePrereqsBySkill.get(skillId) ?? []).sort((a, b) =>
      a.skillName.localeCompare(b.skillName)
    );
    const template = resolveTemplate(skill, node.currentLevel, node.targetLevel);
    const stepKey = buildStepKey(skillId, node.targetLevel);
    const requirementHash = computeRequirementHash(skillId, node.targetLevel, template.completionCondition);

    let inclusionReason: StepInclusionReason;
    if (node.isExplicitTarget && node.isPrerequisite) {
      inclusionReason = 'target_and_prerequisite';
    } else if (node.isPrerequisite) {
      inclusionReason = 'prerequisite';
    } else {
      inclusionReason = 'target';
    }

    const whyParts: string[] = [];
    if (node.isExplicitTarget && node.targetExplanation) {
      whyParts.push(node.targetExplanation);
    }
    if (node.isPrerequisite && node.requiredByNames.size > 0) {
      const dependents = [...node.requiredByNames].sort((a, b) => a.localeCompare(b)).join(', ');
      whyParts.push(
        node.isExplicitTarget
          ? `Also serves as an application-defined prerequisite for: ${dependents}.`
          : `Added automatically because it is an unsatisfied application-defined prerequisite for: ${dependents}.`
      );
    }

    return {
      stepKey,
      requirementHash,
      order: idx + 1,
      skillId: skill.id,
      officialId: skill.officialId,
      skillName: skill.name,
      origin: skill.origin,
      title: template.title,
      learningObjective: template.learningObjective,
      currentLevel: node.currentLevel,
      currentLevelLabel: getProficiencyLabel(node.currentLevel, node.currentLevel > 0),
      targetLevel: node.targetLevel,
      targetLevelLabel: getProficiencyLabel(node.targetLevel, false),
      prerequisites: prereqs,
      inclusionReason,
      whyNeeded: whyParts.join(' '),
      practicalTask: template.practicalTask,
      completionCondition: template.completionCondition,
      estimatedEffort: template.estimatedEffort,
      resource: template.resource
    };
  });

  return {
    profileId: profile.id,
    specialization: profile.specialization,
    goalType: profile.goalType,
    goalPresetId: profile.goalPresetId,
    goalDescription: profile.goalDescription,
    status: 'active',
    generatedAt: new Date().toISOString(),
    steps
  };
}

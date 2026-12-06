import { runInTransaction, type SqliteDb } from '../db/sqlite.js';
import type { ReconstructedProposal } from '../domain/ai-advisor.js';
import {
  computeRequirementHash,
  generateLearningPath,
  type StepTemplateResolver
} from '../domain/path-engine.js';
import { APPLICATION_PREREQUISITES } from '../domain/presets.js';
import { resolveStepTemplate } from '../domain/task-templates.js';
import type {
  AppliedAiMetadata,
  DeveloperProfile,
  HistoricalStepCompletion,
  LearningPathPlan,
  LearningPathView,
  LearningStepSpec,
  LearningStepState,
  LearningStepView,
  PathRevisionDiff,
  ProficiencyLevel,
  SkillCatalog
} from '../domain/types.js';
import { ProfileNotFoundError, ValidationDomainError } from './profile-service.js';

export class StalePathError extends Error {
  constructor(
    public readonly expectedRevision: number,
    public readonly currentRevision: number
  ) {
    super(
      `Learning path has changed (expected revision ${expectedRevision}, current revision ${currentRevision}). Refreshing to the latest plan.`
    );
    this.name = 'StalePathError';
  }
}

export class BlockedStepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedStepError';
  }
}

interface LearningPathRow {
  profile_id: string;
  revision: number;
  path_json: string;
  last_change_json: string;
  updated_at: string;
}

interface CompletionRow {
  profile_id: string;
  step_key: string;
  skill_id: string;
  skill_name: string;
  target_level: ProficiencyLevel;
  requirement_hash: string;
  step_title: string;
  completion_condition: string;
  status: 'completed' | 'reopened';
  self_reported: number;
  completed_at: string | null;
  updated_at: string;
}

function completionIdentity(stepKey: string, requirementHash: string): string {
  return `${stepKey}::${requirementHash}`;
}

export class LearningPathService {
  constructor(
    private readonly db: SqliteDb,
    private readonly catalog: SkillCatalog,
    private readonly resolveTemplate: StepTemplateResolver = resolveStepTemplate
  ) {}

  syncPathForProfile(profile: DeveloperProfile, timestamp = new Date().toISOString()): LearningPathView {
    const newPlan = generateLearningPath(
      profile,
      this.catalog,
      APPLICATION_PREREQUISITES,
      this.resolveTemplate
    );
    const prevRow = this.db
      .prepare('SELECT profile_id, revision, path_json, last_change_json, updated_at FROM learning_paths WHERE profile_id = ?')
      .get(profile.id) as LearningPathRow | undefined;

    const prevPlan = prevRow ? (JSON.parse(prevRow.path_json) as LearningPathPlan) : null;
    const nextRevision = prevRow ? prevRow.revision + 1 : 1;
    const completions = this.loadCompletionRows(profile.id);
    const completionByIdentity = new Map(
      completions.map((row) => [completionIdentity(row.step_key, row.requirement_hash), row])
    );

    const diff = this.computeRevisionDiff(
      prevPlan,
      newPlan,
      prevRow?.revision ?? null,
      nextRevision,
      completionByIdentity
    );

    this.db
      .prepare(
        `INSERT INTO learning_paths (profile_id, revision, path_json, last_change_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           revision = excluded.revision,
           path_json = excluded.path_json,
           last_change_json = excluded.last_change_json,
           updated_at = excluded.updated_at`
      )
      .run(profile.id, nextRevision, JSON.stringify(newPlan), JSON.stringify(diff), timestamp);

    return this.buildLearningPathView(profile.id, nextRevision, newPlan, diff, timestamp, completions);
  }

  getLearningPathForProfile(profile: DeveloperProfile): LearningPathView {
    const row = this.db
      .prepare('SELECT profile_id, revision, path_json, last_change_json, updated_at FROM learning_paths WHERE profile_id = ?')
      .get(profile.id) as LearningPathRow | undefined;

    if (!row) {
      return runInTransaction(this.db, () => this.syncPathForProfile(profile));
    }

    const plan = JSON.parse(row.path_json) as LearningPathPlan;
    const lastChange = JSON.parse(row.last_change_json) as PathRevisionDiff;
    const completions = this.loadCompletionRows(profile.id);
    return this.buildLearningPathView(profile.id, row.revision, plan, lastChange, row.updated_at, completions);
  }

  recalculatePathForProfile(profile: DeveloperProfile, expectedRevision?: number): LearningPathView {
    return runInTransaction(this.db, () => {
      if (expectedRevision !== undefined) {
        const row = this.db
          .prepare('SELECT revision FROM learning_paths WHERE profile_id = ?')
          .get(profile.id) as { revision: number } | undefined;
        if (row && row.revision !== expectedRevision) {
          throw new StalePathError(expectedRevision, row.revision);
        }
      }
      return this.syncPathForProfile(profile);
    });
  }

  completeStep(
    profile: DeveloperProfile | null,
    stepKey: string,
    expectedRevision: number
  ): LearningPathView {
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    return runInTransaction(this.db, () => {
      const currentView = this.getLearningPathForProfile(profile);
      if (currentView.revision !== expectedRevision) {
        throw new StalePathError(expectedRevision, currentView.revision);
      }

      const targetStep = currentView.steps.find((s) => s.stepKey === stepKey);
      if (!targetStep) {
        throw new ValidationDomainError(`Step "${stepKey}" does not exist in the current learning path.`);
      }

      if (targetStep.state === 'blocked') {
        const blockers = targetStep.blockedBy.map((b) => b.skillName).join(', ');
        throw new BlockedStepError(
          `Cannot complete "${targetStep.skillName}" before completing prerequisite(s): ${blockers}.`
        );
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO learning_step_completions (
             profile_id, step_key, skill_id, skill_name, target_level,
             requirement_hash, step_title, completion_condition, status,
             self_reported, completed_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', 1, ?, ?)
           ON CONFLICT(profile_id, step_key, requirement_hash) DO UPDATE SET
             skill_name = excluded.skill_name,
             target_level = excluded.target_level,
             step_title = excluded.step_title,
             completion_condition = excluded.completion_condition,
             status = 'completed',
             self_reported = 1,
             completed_at = excluded.completed_at,
             updated_at = excluded.updated_at`
        )
        .run(
          profile.id,
          targetStep.stepKey,
          targetStep.skillId,
          targetStep.skillName,
          targetStep.targetLevel,
          targetStep.requirementHash,
          targetStep.title,
          targetStep.completionCondition,
          now,
          now
        );

      this.invalidatePendingProposals(profile.id, now);
      return this.getLearningPathForProfile(profile);
    });
  }

  reopenStep(
    profile: DeveloperProfile | null,
    stepKey: string,
    expectedRevision: number
  ): { view: LearningPathView; cascadedCount: number } {
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    return runInTransaction(this.db, () => {
      const currentView = this.getLearningPathForProfile(profile);
      if (currentView.revision !== expectedRevision) {
        throw new StalePathError(expectedRevision, currentView.revision);
      }

      const targetStep = currentView.steps.find((s) => s.stepKey === stepKey);
      if (!targetStep) {
        throw new ValidationDomainError(`Step "${stepKey}" does not exist in the current learning path.`);
      }

      if (targetStep.state !== 'completed') {
        throw new ValidationDomainError(`Step "${targetStep.skillName}" is not currently completed.`);
      }

      // Cascade reopen to any completed downstream steps that depend on this prerequisite
      const reopenedSkillIds = new Set<string>([targetStep.skillId]);
      const stepsToReopen: Array<{ stepKey: string; requirementHash: string }> = [
        { stepKey: targetStep.stepKey, requirementHash: targetStep.requirementHash }
      ];
      for (const step of currentView.steps) {
        if (step.stepKey === targetStep.stepKey) {
          continue;
        }
        const dependsOnReopened = step.prerequisites.some((p) => reopenedSkillIds.has(p.skillId));
        if (dependsOnReopened && step.state === 'completed') {
          reopenedSkillIds.add(step.skillId);
          stepsToReopen.push({ stepKey: step.stepKey, requirementHash: step.requirementHash });
        }
      }

      const now = new Date().toISOString();
      const stmt = this.db.prepare(
        `UPDATE learning_step_completions
         SET status = 'reopened', updated_at = ?
         WHERE profile_id = ? AND step_key = ? AND requirement_hash = ?`
      );
      for (const item of stepsToReopen) {
        stmt.run(now, profile.id, item.stepKey, item.requirementHash);
      }

      this.invalidatePendingProposals(profile.id, now);
      return {
        view: this.getLearningPathForProfile(profile),
        cascadedCount: stepsToReopen.length - 1
      };
    });
  }

  applyAiAdaptationToPath(
    profile: DeveloperProfile,
    expectedRevision: number,
    proposal: ReconstructedProposal,
    aiMetadata: AppliedAiMetadata
  ): LearningPathView {
    const row = this.db
      .prepare('SELECT profile_id, revision, path_json, last_change_json, updated_at FROM learning_paths WHERE profile_id = ?')
      .get(profile.id) as LearningPathRow | undefined;

    if (!row) {
      throw new ValidationDomainError('No active learning path exists to adapt.');
    }
    if (row.revision !== expectedRevision) {
      throw new StalePathError(expectedRevision, row.revision);
    }

    const prevPlan = JSON.parse(row.path_json) as LearningPathPlan;
    const prevByKey = new Map(prevPlan.steps.map((s) => [s.stepKey, s]));
    const sortedAdaptations = [...proposal.stepAdaptations].sort(
      (a, b) => a.proposedOrder - b.proposedOrder
    );

    const adaptedSteps: LearningStepSpec[] = sortedAdaptations.map((adaptation) => {
      const orig = prevByKey.get(adaptation.stepKey);
      if (!orig) {
        throw new ValidationDomainError(`Unknown step "${adaptation.stepKey}" in proposal.`);
      }
      const nextCondition =
        adaptation.adaptedCompletionCondition !== null &&
        adaptation.adaptedCompletionCondition.trim().length > 0
          ? adaptation.adaptedCompletionCondition.trim()
          : orig.completionCondition;
      const nextHash = computeRequirementHash(orig.skillId, orig.targetLevel, nextCondition);

      return {
        ...orig,
        order: adaptation.proposedOrder,
        practicalTask: adaptation.tailoredTask,
        whyNeeded: adaptation.improvedExplanation,
        completionCondition: nextCondition,
        requirementHash: nextHash,
        aiTailored: adaptation.isModified
      };
    });

    const timestamp = aiMetadata.appliedAt;
    const nextRevision = row.revision + 1;
    const newPlan: LearningPathPlan = {
      ...prevPlan,
      generatedAt: timestamp,
      aiAdaptation: aiMetadata,
      steps: adaptedSteps
    };

    const completions = this.loadCompletionRows(profile.id);
    const completionByIdentity = new Map(
      completions.map((c) => [completionIdentity(c.step_key, c.requirement_hash), c])
    );

    const diff = this.computeRevisionDiff(
      prevPlan,
      newPlan,
      row.revision,
      nextRevision,
      completionByIdentity
    );

    this.db
      .prepare(
        `UPDATE learning_paths
         SET revision = ?, path_json = ?, last_change_json = ?, updated_at = ?
         WHERE profile_id = ?`
      )
      .run(nextRevision, JSON.stringify(newPlan), JSON.stringify(diff), timestamp, profile.id);

    return this.buildLearningPathView(profile.id, nextRevision, newPlan, diff, timestamp, completions);
  }

  private invalidatePendingProposals(profileId: string, timestamp: string): void {
    this.db
      .prepare(
        `UPDATE ai_proposals
         SET status = 'dismissed', updated_at = ?
         WHERE profile_id = ? AND status = 'pending'`
      )
      .run(timestamp, profileId);
  }

  private loadCompletionRows(profileId: string): CompletionRow[] {
    return this.db
      .prepare(
        `SELECT profile_id, step_key, skill_id, skill_name, target_level,
                requirement_hash, step_title, completion_condition, status,
                self_reported, completed_at, updated_at
         FROM learning_step_completions
         WHERE profile_id = ?
         ORDER BY updated_at DESC`
      )
      .all(profileId) as unknown as CompletionRow[];
  }

  private computeRevisionDiff(
    prevPlan: LearningPathPlan | null,
    newPlan: LearningPathPlan,
    previousRevision: number | null,
    nextRevision: number,
    completionByIdentity: Map<string, CompletionRow>
  ): PathRevisionDiff {
    if (!prevPlan) {
      return {
        revision: nextRevision,
        previousRevision: null,
        addedSteps: newPlan.steps.map((s) => ({
          stepKey: s.stepKey,
          skillName: s.skillName,
          targetLevel: s.targetLevel
        })),
        removedSteps: [],
        materiallyChangedSteps: [],
        reorderedSteps: [],
        preservedCompletedCount: newPlan.steps.filter((s) => {
          const rec = completionByIdentity.get(completionIdentity(s.stepKey, s.requirementHash));
          return rec?.status === 'completed';
        }).length,
        summary: `Initial learning path generated (Revision ${nextRevision}, ${newPlan.steps.length} step(s)).`
      };
    }

    const prevBySkill = new Map<string, LearningStepSpec>(prevPlan.steps.map((s) => [s.skillId, s]));
    const newBySkill = new Map<string, LearningStepSpec>(newPlan.steps.map((s) => [s.skillId, s]));

    const addedSteps: PathRevisionDiff['addedSteps'] = [];
    const removedSteps: PathRevisionDiff['removedSteps'] = [];
    const materiallyChangedSteps: PathRevisionDiff['materiallyChangedSteps'] = [];
    const reorderedSteps: PathRevisionDiff['reorderedSteps'] = [];

    for (const step of newPlan.steps) {
      const prev = prevBySkill.get(step.skillId);
      if (!prev) {
        addedSteps.push({
          stepKey: step.stepKey,
          skillName: step.skillName,
          targetLevel: step.targetLevel
        });
      } else if (prev.stepKey !== step.stepKey || prev.requirementHash !== step.requirementHash) {
        materiallyChangedSteps.push({
          skillId: step.skillId,
          skillName: step.skillName,
          previousStepKey: prev.stepKey,
          newStepKey: step.stepKey
        });
      } else if (prev.order !== step.order) {
        reorderedSteps.push({
          stepKey: step.stepKey,
          skillName: step.skillName,
          fromOrder: prev.order,
          toOrder: step.order
        });
      }
    }

    for (const prev of prevPlan.steps) {
      if (!newBySkill.has(prev.skillId)) {
        removedSteps.push({
          stepKey: prev.stepKey,
          skillName: prev.skillName,
          targetLevel: prev.targetLevel
        });
      }
    }

    const preservedCompletedCount = newPlan.steps.filter((s) => {
      const rec = completionByIdentity.get(completionIdentity(s.stepKey, s.requirementHash));
      return rec?.status === 'completed';
    }).length;

    const parts: string[] = [];
    if (addedSteps.length > 0) parts.push(`${addedSteps.length} added`);
    if (removedSteps.length > 0) parts.push(`${removedSteps.length} removed`);
    if (materiallyChangedSteps.length > 0) parts.push(`${materiallyChangedSteps.length} requirement(s) changed`);
    if (reorderedSteps.length > 0) parts.push(`${reorderedSteps.length} reordered`);
    if (preservedCompletedCount > 0) parts.push(`${preservedCompletedCount} completion(s) preserved`);

    const summary =
      parts.length > 0
        ? `Revision ${nextRevision}: ${parts.join(', ')}.`
        : `Revision ${nextRevision}: no structural changes from Revision ${previousRevision}.`;

    return {
      revision: nextRevision,
      previousRevision,
      addedSteps,
      removedSteps,
      materiallyChangedSteps,
      reorderedSteps,
      preservedCompletedCount,
      summary
    };
  }

  private buildLearningPathView(
    profileId: string,
    revision: number,
    plan: LearningPathPlan,
    lastChange: PathRevisionDiff,
    updatedAt: string,
    completions: CompletionRow[]
  ): LearningPathView {
    const completionByIdentity = new Map(
      completions.map((row) => [completionIdentity(row.step_key, row.requirement_hash), row])
    );
    const activeBySkillId = new Map(plan.steps.map((s) => [s.skillId, s]));
    const stateBySkillId = new Map<string, LearningStepState>();
    const stageBySkillId = new Map<string, number>();
    const unlocksBySkillId = new Map<string, Array<{ stepKey: string; skillId: string; skillName: string }>>();
    for (const s of plan.steps) {
      unlocksBySkillId.set(s.skillId, []);
    }
    for (const s of plan.steps) {
      for (const prereq of s.prerequisites) {
        if (activeBySkillId.has(prereq.skillId)) {
          unlocksBySkillId.get(prereq.skillId)?.push({
            stepKey: s.stepKey,
            skillId: s.skillId,
            skillName: s.skillName
          });
        }
      }
    }

    const activeMatchedIdentities = new Set<string>();

    let nextRecommendedAssigned = false;
    const stepViews: LearningStepView[] = [];
    let maxStage = 0;

    for (const step of plan.steps) {
      const blockedBy: Array<{ stepKey: string; skillId: string; skillName: string }> = [];
      const prerequisiteStatuses: LearningStepView['prerequisiteStatuses'] = [];
      let maxPrereqStage = 0;

      for (const prereq of step.prerequisites) {
        const prereqActiveStep = activeBySkillId.get(prereq.skillId);
        if (!prereqActiveStep) {
          continue;
        }
        const prereqStage = stageBySkillId.get(prereq.skillId) ?? 1;
        if (prereqStage > maxPrereqStage) {
          maxPrereqStage = prereqStage;
        }

        const prereqState = stateBySkillId.get(prereq.skillId);
        const isDone = prereqState === 'completed';
        prerequisiteStatuses.push({
          skillId: prereq.skillId,
          skillName: prereq.skillName,
          requiredLevel: prereq.requiredLevel,
          status: isDone ? 'completed' : 'pending'
        });

        if (!isDone) {
          blockedBy.push({
            stepKey: prereqActiveStep.stepKey,
            skillId: prereqActiveStep.skillId,
            skillName: prereqActiveStep.skillName
          });
        }
      }

      const stage = maxPrereqStage + 1;
      stageBySkillId.set(step.skillId, stage);
      if (stage > maxStage) {
        maxStage = stage;
      }

      const identity = completionIdentity(step.stepKey, step.requirementHash);
      const rec = completionByIdentity.get(identity);
      const matchesSemanticRequirement = rec !== undefined && rec.status === 'completed';

      let state: LearningStepState;
      let completedAt: string | null = null;

      if (blockedBy.length > 0) {
        state = 'blocked';
      } else if (matchesSemanticRequirement) {
        state = 'completed';
        completedAt = rec.completed_at;
        activeMatchedIdentities.add(identity);
      } else {
        state = 'available';
      }

      stateBySkillId.set(step.skillId, state);

      let isNextRecommended = false;
      if (state === 'available' && !nextRecommendedAssigned) {
        isNextRecommended = true;
        nextRecommendedAssigned = true;
      }

      stepViews.push({
        ...step,
        state,
        stage,
        blockedBy,
        unlocks: unlocksBySkillId.get(step.skillId) ?? [],
        prerequisiteStatuses,
        isNextRecommended,
        completedAt,
        selfReported: true
      });
    }

    const historicalCompletions: HistoricalStepCompletion[] = completions
      .filter(
        (row) =>
          row.status === 'completed' &&
          !activeMatchedIdentities.has(completionIdentity(row.step_key, row.requirement_hash))
      )
      .map((row) => ({
        stepKey: row.step_key,
        skillId: row.skill_id,
        skillName: row.skill_name,
        targetLevel: row.target_level,
        stepTitle: row.step_title,
        completionCondition: row.completion_condition,
        completedAt: row.completed_at,
        reason: activeBySkillId.has(row.skill_id) ? 'requirement_changed' : 'removed_or_satisfied'
      }));

    const totalSteps = stepViews.length;
    const completedSteps = stepViews.filter((s) => s.state === 'completed').length;
    const availableSteps = stepViews.filter((s) => s.state === 'available').length;
    const blockedSteps = stepViews.filter((s) => s.state === 'blocked').length;
    const completionPercent =
      totalSteps === 0
        ? plan.status === 'goal_satisfied'
          ? 100
          : 0
        : Math.round((completedSteps / totalSteps) * 100);

    return {
      profileId,
      revision,
      specialization: plan.specialization,
      goalType: plan.goalType,
      goalPresetId: plan.goalPresetId,
      goalDescription: plan.goalDescription,
      status: plan.status,
      generatedAt: plan.generatedAt,
      updatedAt,
      aiAdaptation: plan.aiAdaptation ?? null,
      progress: {
        totalSteps,
        completedSteps,
        availableSteps,
        blockedSteps,
        completionPercent,
        stageCount: maxStage
      },
      nextRecommendedStep: stepViews.find((s) => s.isNextRecommended) ?? null,
      steps: stepViews,
      lastChange,
      historicalCompletions
    };
  }
}

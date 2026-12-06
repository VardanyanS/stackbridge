import { z } from 'zod';
import type { AdvisorLlmRequest } from '../ai/openrouter-adapter.js';
import {
  getAdaptationModeLabel,
  getProficiencyLabel,
  getSpecializationLabel,
  type AdaptationMode,
  type DeveloperProfile,
  type LearningPathView,
  type LearningStepState,
  type SkillCatalog
} from './types.js';

export const MAX_SPARSE_STEP_EDITS = 4;

export const AiSparseStepEditSchema = z
  .object({
    stepKey: z.string().trim().min(1).max(80),
    tailoredTask: z.string().trim().min(10).max(240).nullable(),
    improvedExplanation: z.string().trim().min(10).max(220).nullable(),
    adaptedCompletionCondition: z.string().trim().min(10).max(200).nullable()
  })
  .strict();

export const AiSparseProposalSchema = z
  .object({
    summary: z.string().trim().min(10).max(220),
    sequencingRationale: z.string().trim().min(5).max(220),
    priorityOrder: z.array(z.string().trim().min(1).max(80)).max(40).nullable(),
    stepEdits: z.array(AiSparseStepEditSchema).max(MAX_SPARSE_STEP_EDITS)
  })
  .strict();

export type AiSparseStepEdit = z.infer<typeof AiSparseStepEditSchema>;
export type AiSparseProposal = z.infer<typeof AiSparseProposalSchema>;

export interface ReconstructedStepAdaptation {
  stepKey: string;
  proposedOrder: number;
  tailoredTask: string;
  improvedExplanation: string;
  adaptedCompletionCondition: string | null;
  isModified: boolean;
}

export interface ReconstructedProposal {
  summary: string;
  sequencingRationale: string;
  stepAdaptations: ReconstructedStepAdaptation[];
}

export interface AdvisorRequestOptions {
  mode: AdaptationMode;
  hoursPerWeek: number | null;
  learnerNote: string;
}

export interface PreviewStepChange {
  stepKey: string;
  skillName: string;
  currentOrder: number;
  proposedOrder: number;
  state: LearningStepState;
  originalTask: string;
  tailoredTask: string;
  originalExplanation: string;
  improvedExplanation: string;
  originalCompletionCondition: string;
  adaptedCompletionCondition: string | null;
  materiallyChangesCondition: boolean;
  affectsCompletedProgress: boolean;
  isModified: boolean;
}

export interface ProposalPreview {
  proposalId: string;
  proposalDigest: string;
  baseRevision: number;
  mode: AdaptationMode;
  modeLabel: string;
  hoursPerWeek: number | null;
  modelUsed: string;
  createdAt: string;
  summary: string;
  sequencingRationale: string;
  reorderedCount: number;
  modifiedStepCount: number;
  unchangedStepCount: number;
  materialConditionChangesCount: number;
  preservedCompletedCount: number;
  affectedCompletedSteps: string[];
  steps: PreviewStepChange[];
}

export type ProposalValidationResult =
  | {
      ok: true;
      sparseProposal: AiSparseProposal;
      reconstructed: ReconstructedProposal;
      stepPreviews: PreviewStepChange[];
    }
  | {
      ok: false;
      reason: 'malformed_json' | 'invalid_schema' | 'invalid_proposal' | 'no_meaningful_changes';
      userMessage: string;
    };

export const ADVISOR_PROPOSAL_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'sequencingRationale', 'priorityOrder', 'stepEdits'],
  properties: {
    summary: { type: 'string' },
    sequencingRationale: { type: 'string' },
    priorityOrder: {
      type: ['array', 'null'],
      items: { type: 'string' }
    },
    stepEdits: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'stepKey',
          'tailoredTask',
          'improvedExplanation',
          'adaptedCompletionCondition'
        ],
        properties: {
          stepKey: { type: 'string' },
          tailoredTask: { type: ['string', 'null'] },
          improvedExplanation: { type: ['string', 'null'] },
          adaptedCompletionCondition: { type: ['string', 'null'] }
        }
      }
    }
  }
};

/**
 * Builds a compact, privacy-minimized prompt payload for OpenRouter.
 * Excludes session tokens, recovery codes, database IDs, aliases, emails, local paths, and credentials.
 */
export function buildSanitizedAdvisorPrompt(
  profile: DeveloperProfile,
  pathView: LearningPathView,
  catalog: SkillCatalog,
  options: AdvisorRequestOptions
): AdvisorLlmRequest {
  const stepKeyBySkillId = new Map(pathView.steps.map((s) => [s.skillId, s.stepKey]));

  const sanitizedContext = {
    learner: {
      specialization: getSpecializationLabel(profile.specialization),
      experienceYears: profile.experienceYears,
      experienceSummary: profile.experienceSummary.slice(0, 160),
      goalType: profile.goalType,
      goal: profile.goalDescription.slice(0, 180),
      skills: profile.existingSkills.map((entry) =>
        `${catalog.byId.get(entry.skillId)?.name ?? entry.skillId} (${getProficiencyLabel(entry.level, true)})`
      )
    },
    preference: {
      mode: options.mode,
      modeLabel: getAdaptationModeLabel(options.mode),
      hoursPerWeek: options.hoursPerWeek,
      note: options.learnerNote.slice(0, 180)
    },
    steps: pathView.steps.map((s) => ({
      stepKey: s.stepKey,
      order: s.order,
      skill: s.skillName,
      level: `${s.currentLevel}->${s.targetLevel}`,
      state: s.state,
      prereqs: s.prerequisites
        .map((p) => stepKeyBySkillId.get(p.skillId))
        .filter((key): key is string => Boolean(key)),
      task: s.practicalTask.slice(0, 140),
      condition: s.completionCondition.slice(0, 140)
    }))
  };

  const systemPrompt = [
    'You are StackBridge AI Learning Advisor.',
    'Return ONLY a compact sparse JSON adaptation matching the strict schema.',
    'Keep output concise to fit free-tier token budgets:',
    '1. summary <= 200 chars; sequencingRationale <= 180 chars.',
    `2. stepEdits: include at most ${MAX_SPARSE_STEP_EDITS} steps that meaningfully benefit from adaptation; omit unchanged steps.`,
    '3. Keep tailoredTask <= 220 chars and improvedExplanation <= 200 chars. Use null for any unchanged field.',
    '4. Preserve existing completion conditions: set adaptedCompletionCondition to null unless strictly needed, and never weaken requirements.',
    '5. priorityOrder: use null to keep current order, or list ALL active stepKeys with every prereq strictly before its dependent.',
    '6. Never invent stepKeys, omit mandatory steps from priorityOrder, or output executable commands/code.'
  ].join('\n');

  const userPrompt = JSON.stringify(sanitizedContext);

  return {
    schemaName: 'stackbridge_sparse_adaptation',
    jsonSchema: ADVISOR_PROPOSAL_JSON_SCHEMA,
    systemPrompt,
    userPrompt
  };
}

const UNSAFE_EXECUTABLE_PATTERN = /<\s*script\b|javascript:|child_process|\beval\s*\(|\bnew\s+Function\s*\(/i;
const WEAK_CONDITION_PATTERN = /^(?:optional|skip|none|read\s+docs|mark\s+done|complete\s+step)\.?$/i;

function containsUnsafeExecutableContent(proposal: AiSparseProposal): boolean {
  const texts = [proposal.summary, proposal.sequencingRationale];
  for (const edit of proposal.stepEdits) {
    if (edit.tailoredTask) texts.push(edit.tailoredTask);
    if (edit.improvedExplanation) texts.push(edit.improvedExplanation);
    if (edit.adaptedCompletionCondition) texts.push(edit.adaptedCompletionCondition);
  }
  return texts.some((t) => UNSAFE_EXECUTABLE_PATTERN.test(t));
}

/**
 * Validates a compact sparse LLM JSON response, reconstructs the complete proposed path deterministically
 * while preserving unchanged fields, and enforces all authoritative invariants.
 */
export function validateProposalAgainstPath(
  rawContent: string,
  pathView: LearningPathView
): ProposalValidationResult {
  if (pathView.steps.length === 0) {
    return {
      ok: false,
      reason: 'invalid_proposal',
      userMessage: 'No active learning steps exist to adapt.'
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawContent);
  } catch {
    return {
      ok: false,
      reason: 'malformed_json',
      userMessage: 'AI advisor returned malformed JSON. Your deterministic learning path remains unchanged.'
    };
  }

  const parsed = AiSparseProposalSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return {
      ok: false,
      reason: 'invalid_schema',
      userMessage:
        'AI advisor response violated the strict sparse adaptation schema and was rejected. Deterministic path preserved.'
    };
  }

  const sparseProposal = parsed.data;
  if (containsUnsafeExecutableContent(sparseProposal)) {
    return {
      ok: false,
      reason: 'invalid_proposal',
      userMessage:
        'AI proposal contained disallowed executable instructions and was rejected. Deterministic path preserved.'
    };
  }

  const authoritativeByKey = new Map(pathView.steps.map((s) => [s.stepKey, s]));
  const stepKeyBySkillId = new Map(pathView.steps.map((s) => [s.skillId, s.stepKey]));

  // Validate sparse stepEdits
  const editByKey = new Map<string, AiSparseStepEdit>();
  for (const edit of sparseProposal.stepEdits) {
    if (!authoritativeByKey.has(edit.stepKey)) {
      return {
        ok: false,
        reason: 'invalid_proposal',
        userMessage: `AI proposal referenced unknown step "${edit.stepKey}" and was rejected.`
      };
    }
    if (editByKey.has(edit.stepKey)) {
      return {
        ok: false,
        reason: 'invalid_proposal',
        userMessage: `AI proposal contained duplicate edit for step "${edit.stepKey}" and was rejected.`
      };
    }
    if (
      edit.adaptedCompletionCondition !== null &&
      (edit.adaptedCompletionCondition.trim().length < 15 ||
        WEAK_CONDITION_PATTERN.test(edit.adaptedCompletionCondition.trim()))
    ) {
      return {
        ok: false,
        reason: 'invalid_proposal',
        userMessage: `AI proposal tried to weaken completion condition for "${edit.stepKey}" and was rejected.`
      };
    }
    editByKey.set(edit.stepKey, edit);
  }

  // Validate priorityOrder (null preserves authoritative order; array must permute all active stepKeys)
  let orderedKeys: string[];
  if (sparseProposal.priorityOrder === null) {
    orderedKeys = pathView.steps.map((s) => s.stepKey);
  } else {
    if (sparseProposal.priorityOrder.length !== pathView.steps.length) {
      return {
        ok: false,
        reason: 'invalid_proposal',
        userMessage:
          'AI proposal priorityOrder omitted or added steps outside the authoritative path and was rejected.'
      };
    }
    const seenOrderKeys = new Set<string>();
    for (const key of sparseProposal.priorityOrder) {
      if (!authoritativeByKey.has(key)) {
        return {
          ok: false,
          reason: 'invalid_proposal',
          userMessage: `AI proposal priorityOrder referenced unknown step "${key}" and was rejected.`
        };
      }
      if (seenOrderKeys.has(key)) {
        return {
          ok: false,
          reason: 'invalid_proposal',
          userMessage: `AI proposal priorityOrder contained duplicate step "${key}" and was rejected.`
        };
      }
      seenOrderKeys.add(key);
    }
    orderedKeys = sparseProposal.priorityOrder;
  }

  // Enforce prerequisite ordering across reconstructed order
  const proposedIndexByKey = new Map<string, number>();
  orderedKeys.forEach((key, idx) => proposedIndexByKey.set(key, idx + 1));

  for (const step of pathView.steps) {
    const dependentOrder = proposedIndexByKey.get(step.stepKey)!;
    for (const prereq of step.prerequisites) {
      const prereqKey = stepKeyBySkillId.get(prereq.skillId);
      if (!prereqKey) {
        continue;
      }
      const prereqOrder = proposedIndexByKey.get(prereqKey)!;
      if (prereqOrder >= dependentOrder) {
        return {
          ok: false,
          reason: 'invalid_proposal',
          userMessage: `AI proposal violated prerequisite ordering (${step.skillName} cannot precede ${prereq.skillName}) and was rejected.`
        };
      }
    }
  }

  // Deterministically reconstruct complete path, preserving all unchanged fields
  const reconstructedSteps: ReconstructedStepAdaptation[] = [];
  const stepPreviews: PreviewStepChange[] = [];

  for (let i = 0; i < orderedKeys.length; i += 1) {
    const stepKey = orderedKeys[i]!;
    const proposedOrder = i + 1;
    const orig = authoritativeByKey.get(stepKey)!;
    const edit = editByKey.get(stepKey);

    const nextTask =
      edit?.tailoredTask !== undefined &&
      edit.tailoredTask !== null &&
      edit.tailoredTask.trim() !== orig.practicalTask.trim()
        ? edit.tailoredTask.trim()
        : orig.practicalTask;

    const nextExplanation =
      edit?.improvedExplanation !== undefined &&
      edit.improvedExplanation !== null &&
      edit.improvedExplanation.trim() !== orig.whyNeeded.trim()
        ? edit.improvedExplanation.trim()
        : orig.whyNeeded;

    const nextCondition =
      edit?.adaptedCompletionCondition !== undefined &&
      edit.adaptedCompletionCondition !== null &&
      edit.adaptedCompletionCondition.trim() !== orig.completionCondition.trim()
        ? edit.adaptedCompletionCondition.trim()
        : null;

    const orderChanged = proposedOrder !== orig.order;
    const taskChanged = nextTask !== orig.practicalTask;
    const explanationChanged = nextExplanation !== orig.whyNeeded;
    const conditionChanged = nextCondition !== null;
    const isModified = orderChanged || taskChanged || explanationChanged || conditionChanged;

    reconstructedSteps.push({
      stepKey,
      proposedOrder,
      tailoredTask: nextTask,
      improvedExplanation: nextExplanation,
      adaptedCompletionCondition: nextCondition,
      isModified
    });

    stepPreviews.push({
      stepKey: orig.stepKey,
      skillName: orig.skillName,
      currentOrder: orig.order,
      proposedOrder,
      state: orig.state,
      originalTask: orig.practicalTask,
      tailoredTask: nextTask,
      originalExplanation: orig.whyNeeded,
      improvedExplanation: nextExplanation,
      originalCompletionCondition: orig.completionCondition,
      adaptedCompletionCondition: nextCondition,
      materiallyChangesCondition: conditionChanged,
      affectsCompletedProgress: orig.state === 'completed' && conditionChanged,
      isModified
    });
  }

  // Reject no-op proposals that make zero meaningful changes
  if (!reconstructedSteps.some((s) => s.isModified)) {
    return {
      ok: false,
      reason: 'no_meaningful_changes',
      userMessage:
        'No meaningful adaptation was identified for your current learning path; keeping your deterministic plan unchanged.'
    };
  }

  return {
    ok: true,
    sparseProposal,
    reconstructed: {
      summary: sparseProposal.summary,
      sequencingRationale: sparseProposal.sequencingRationale,
      stepAdaptations: reconstructedSteps
    },
    stepPreviews
  };
}

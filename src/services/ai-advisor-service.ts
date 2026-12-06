import crypto from 'node:crypto';
import type {
  AdvisorFailureReason,
  LlmProviderAdapter,
  OpenRouterDiagnostics
} from '../ai/openrouter-adapter.js';
import { runInTransaction, type SqliteDb } from '../db/sqlite.js';
import {
  buildSanitizedAdvisorPrompt,
  validateProposalAgainstPath,
  type AdvisorRequestOptions,
  type AiSparseProposal,
  type PreviewStepChange,
  type ProposalPreview
} from '../domain/ai-advisor.js';
import {
  getAdaptationModeLabel,
  type AdaptationMode,
  type DeveloperProfile,
  type LearningPathView,
  type SkillCatalog
} from '../domain/types.js';
import { LearningPathService, StalePathError } from './learning-path-service.js';
import { ProfileNotFoundError, ValidationDomainError } from './profile-service.js';

export class ProposalNotFoundError extends Error {
  constructor(message = 'AI adaptation proposal was not found for this session.') {
    super(message);
    this.name = 'ProposalNotFoundError';
  }
}

export class TamperedProposalError extends Error {
  constructor(message = 'AI adaptation proposal failed integrity verification and was rejected.') {
    super(message);
    this.name = 'TamperedProposalError';
  }
}

export class StaleProgressProposalError extends Error {
  constructor(
    message = 'Your learning progress changed since this AI proposal was created. Please request a fresh AI adaptation proposal.'
  ) {
    super(message);
    this.name = 'StaleProgressProposalError';
  }
}

interface ProposalRow {
  id: string;
  profile_id: string;
  base_revision: number;
  progress_fingerprint: string;
  adaptation_mode: AdaptationMode;
  hours_per_week: number | null;
  model_used: string;
  proposal_json: string;
  proposal_digest: string;
  status: 'pending' | 'applied' | 'dismissed';
  created_at: string;
  updated_at: string;
}

export type RequestAdaptationResult =
  | { ok: true; preview: ProposalPreview; diagnostics?: OpenRouterDiagnostics }
  | {
      ok: false;
      reason:
        | AdvisorFailureReason
        | 'invalid_proposal'
        | 'no_meaningful_changes'
        | 'no_active_steps'
        | 'stale_progress';
      userMessage: string;
      diagnostics?: OpenRouterDiagnostics;
    };

export function computeProgressFingerprint(pathView: LearningPathView): string {
  const canonicalSteps = pathView.steps.map((step) => ({
    stepKey: step.stepKey,
    requirementHash: step.requirementHash,
    state: step.state
  }));
  return crypto.createHash('sha256').update(JSON.stringify(canonicalSteps)).digest('hex');
}

function computeProposalDigest(input: {
  id: string;
  profileId: string;
  baseRevision: number;
  progressFingerprint: string;
  adaptationMode: AdaptationMode;
  hoursPerWeek: number | null;
  modelUsed: string;
  proposalJson: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex');
}

export class AiAdvisorService {
  constructor(
    private readonly db: SqliteDb,
    private readonly catalog: SkillCatalog,
    private readonly pathService: LearningPathService,
    private readonly llmAdapter: LlmProviderAdapter
  ) {}

  get isProviderConfigured(): boolean {
    return this.llmAdapter.isConfigured;
  }

  getPendingProposalForProfile(
    profile: DeveloperProfile,
    pathView: LearningPathView
  ): ProposalPreview | null {
    const row = this.db
      .prepare(
        `SELECT id, profile_id, base_revision, progress_fingerprint, adaptation_mode, hours_per_week,
                model_used, proposal_json, proposal_digest, status, created_at, updated_at
         FROM ai_proposals
         WHERE profile_id = ? AND status = 'pending'
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(profile.id) as ProposalRow | undefined;

    if (
      !row ||
      !row.progress_fingerprint ||
      row.base_revision !== pathView.revision ||
      row.progress_fingerprint !== computeProgressFingerprint(pathView)
    ) {
      return null;
    }

    const validation = validateProposalAgainstPath(row.proposal_json, pathView);
    if (!validation.ok) {
      return null;
    }

    return this.buildPreview(
      row,
      validation.sparseProposal,
      validation.stepPreviews,
      pathView
    );
  }

  async requestAdaptation(
    profile: DeveloperProfile | null,
    options: AdvisorRequestOptions
  ): Promise<RequestAdaptationResult> {
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    const initialView = this.pathService.getLearningPathForProfile(profile);
    if (initialView.steps.length === 0) {
      return {
        ok: false,
        reason: 'no_active_steps',
        userMessage: 'No active learning steps exist to adapt. Add target skills or review your goal first.'
      };
    }

    const baseRevision = initialView.revision;
    const baseFingerprint = computeProgressFingerprint(initialView);

    const llmRequest = buildSanitizedAdvisorPrompt(profile, initialView, this.catalog, options);
    const llmResult = await this.llmAdapter.generateStructuredAdvice(llmRequest);

    if (!llmResult.ok) {
      return {
        ok: false,
        reason: llmResult.reason,
        userMessage: llmResult.userMessage,
        diagnostics: llmResult.diagnostics
      };
    }

    const validation = validateProposalAgainstPath(llmResult.rawContent, initialView);
    if (!validation.ok) {
      return {
        ok: false,
        reason: validation.reason,
        userMessage: validation.userMessage,
        diagnostics: llmResult.diagnostics
      };
    }

    const now = new Date().toISOString();
    const proposalId = crypto.randomUUID();
    const proposalJson = JSON.stringify(validation.sparseProposal);
    const digest = computeProposalDigest({
      id: proposalId,
      profileId: profile.id,
      baseRevision,
      progressFingerprint: baseFingerprint,
      adaptationMode: options.mode,
      hoursPerWeek: options.hoursPerWeek,
      modelUsed: llmResult.modelUsed,
      proposalJson
    });

    const row: ProposalRow = {
      id: proposalId,
      profile_id: profile.id,
      base_revision: baseRevision,
      progress_fingerprint: baseFingerprint,
      adaptation_mode: options.mode,
      hours_per_week: options.hoursPerWeek,
      model_used: llmResult.modelUsed,
      proposal_json: proposalJson,
      proposal_digest: digest,
      status: 'pending',
      created_at: now,
      updated_at: now
    };

    const staleCheck = runInTransaction(this.db, (): RequestAdaptationResult | null => {
      const latestView = this.pathService.getLearningPathForProfile(profile);
      const latestFingerprint = computeProgressFingerprint(latestView);
      if (latestView.revision !== baseRevision || latestFingerprint !== baseFingerprint) {
        return {
          ok: false,
          reason: 'stale_progress',
          userMessage:
            'Your learning path or step completion progress changed while generating the AI proposal. Please request a fresh proposal.',
          diagnostics: llmResult.diagnostics
        };
      }

      this.db
        .prepare(
          `UPDATE ai_proposals
           SET status = 'dismissed', updated_at = ?
           WHERE profile_id = ? AND status = 'pending'`
        )
        .run(now, profile.id);

      this.db
        .prepare(
          `INSERT INTO ai_proposals (
             id, profile_id, base_revision, progress_fingerprint, adaptation_mode, hours_per_week,
             model_used, proposal_json, proposal_digest, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
        )
        .run(
          row.id,
          row.profile_id,
          row.base_revision,
          row.progress_fingerprint,
          row.adaptation_mode,
          row.hours_per_week,
          row.model_used,
          row.proposal_json,
          row.proposal_digest,
          row.created_at,
          row.updated_at
        );

      return null;
    });

    if (staleCheck) {
      return staleCheck;
    }

    return {
      ok: true,
      preview: this.buildPreview(row, validation.sparseProposal, validation.stepPreviews, initialView),
      diagnostics: llmResult.diagnostics
    };
  }

  applyProposal(
    profile: DeveloperProfile | null,
    proposalId: string,
    proposalDigest: string,
    expectedRevision: number
  ): LearningPathView {
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    return runInTransaction(this.db, () => {
      const row = this.loadOwnedProposal(profile.id, proposalId);
      if (!row.progress_fingerprint) {
        throw new StaleProgressProposalError(
          'This AI proposal predates progress verification. Please request a fresh AI adaptation proposal.'
        );
      }

      const expectedDigest = computeProposalDigest({
        id: row.id,
        profileId: row.profile_id,
        baseRevision: row.base_revision,
        progressFingerprint: row.progress_fingerprint,
        adaptationMode: row.adaptation_mode,
        hoursPerWeek: row.hours_per_week,
        modelUsed: row.model_used,
        proposalJson: row.proposal_json
      });

      if (proposalDigest !== expectedDigest || proposalDigest !== row.proposal_digest) {
        throw new TamperedProposalError();
      }

      if (row.status === 'applied') {
        throw new ValidationDomainError('This AI proposal has already been applied.');
      }

      const currentView = this.pathService.getLearningPathForProfile(profile);
      if (currentView.revision !== expectedRevision || row.base_revision !== currentView.revision) {
        throw new StalePathError(
          expectedRevision !== currentView.revision ? expectedRevision : row.base_revision,
          currentView.revision
        );
      }

      const currentFingerprint = computeProgressFingerprint(currentView);
      if (row.progress_fingerprint !== currentFingerprint) {
        throw new StaleProgressProposalError();
      }

      if (row.status !== 'pending') {
        throw new ValidationDomainError('This AI proposal is no longer pending. Please request a fresh proposal.');
      }

      const validation = validateProposalAgainstPath(row.proposal_json, currentView);
      if (!validation.ok) {
        throw new ValidationDomainError(validation.userMessage);
      }

      const now = new Date().toISOString();
      const updatedView = this.pathService.applyAiAdaptationToPath(
        profile,
        currentView.revision,
        validation.reconstructed,
        {
          proposalId: row.id,
          mode: row.adaptation_mode,
          modelUsed: row.model_used,
          summary: validation.reconstructed.summary,
          sequencingRationale: validation.reconstructed.sequencingRationale,
          appliedAt: now
        }
      );

      this.db
        .prepare(`UPDATE ai_proposals SET status = 'applied', updated_at = ? WHERE id = ? AND profile_id = ?`)
        .run(now, row.id, profile.id);

      return updatedView;
    });
  }

  dismissProposal(profile: DeveloperProfile | null, proposalId: string, proposalDigest: string): void {
    if (!profile) {
      throw new ProfileNotFoundError();
    }

    runInTransaction(this.db, () => {
      const row = this.loadOwnedProposal(profile.id, proposalId);
      if (proposalDigest !== row.proposal_digest) {
        throw new TamperedProposalError();
      }
      if (row.status !== 'pending') {
        throw new ValidationDomainError('This AI proposal is no longer pending.');
      }
      const now = new Date().toISOString();
      this.db
        .prepare(`UPDATE ai_proposals SET status = 'dismissed', updated_at = ? WHERE id = ? AND profile_id = ?`)
        .run(now, row.id, profile.id);
    });
  }

  private loadOwnedProposal(profileId: string, proposalId: string): ProposalRow {
    const row = this.db
      .prepare(
        `SELECT id, profile_id, base_revision, progress_fingerprint, adaptation_mode, hours_per_week,
                model_used, proposal_json, proposal_digest, status, created_at, updated_at
         FROM ai_proposals
         WHERE id = ? AND profile_id = ?`
      )
      .get(proposalId, profileId) as ProposalRow | undefined;

    if (!row) {
      throw new ProposalNotFoundError();
    }
    return row;
  }

  private buildPreview(
    row: ProposalRow,
    proposal: AiSparseProposal,
    stepPreviews: PreviewStepChange[],
    pathView: LearningPathView
  ): ProposalPreview {
    const modifiedSteps = stepPreviews.filter((s) => s.isModified);
    const reorderedCount = stepPreviews.filter((s) => s.currentOrder !== s.proposedOrder).length;
    const materialConditionChangesCount = stepPreviews.filter((s) => s.materiallyChangesCondition).length;
    const affectedCompletedSteps = stepPreviews
      .filter((s) => s.affectsCompletedProgress)
      .map((s) => s.skillName);
    const preservedCompletedCount = pathView.steps.filter((step) => {
      if (step.state !== 'completed') return false;
      const previewStep = stepPreviews.find((p) => p.stepKey === step.stepKey);
      return previewStep ? !previewStep.affectsCompletedProgress : true;
    }).length;

    return {
      proposalId: row.id,
      proposalDigest: row.proposal_digest,
      baseRevision: row.base_revision,
      mode: row.adaptation_mode,
      modeLabel: getAdaptationModeLabel(row.adaptation_mode),
      hoursPerWeek: row.hours_per_week,
      modelUsed: row.model_used,
      createdAt: row.created_at,
      summary: proposal.summary,
      sequencingRationale: proposal.sequencingRationale,
      reorderedCount,
      modifiedStepCount: modifiedSteps.length,
      unchangedStepCount: stepPreviews.length - modifiedSteps.length,
      materialConditionChangesCount,
      preservedCompletedCount,
      affectedCompletedSteps,
      steps: modifiedSteps
    };
  }
}

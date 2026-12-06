import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OPENROUTER_CHAT_ENDPOINT,
  OpenRouterAdapter,
  type LlmProviderAdapter,
  type OpenRouterDiagnostics
} from '../src/ai/openrouter-adapter.js';
import { loadConfig } from '../src/config/env.js';
import { openDatabase } from '../src/db/sqlite.js';
import {
  MAX_SPARSE_STEP_EDITS,
  buildSanitizedAdvisorPrompt,
  validateProposalAgainstPath
} from '../src/domain/ai-advisor.js';
import { loadTaxonomyFromFile } from '../src/domain/taxonomy.js';
import {
  AiAdvisorService,
  ProposalNotFoundError,
  StaleProgressProposalError,
  TamperedProposalError
} from '../src/services/ai-advisor-service.js';
import { LearningPathService, StalePathError } from '../src/services/learning-path-service.js';
import { ProfileService, generateSessionToken } from '../src/services/profile-service.js';

const catalog = loadTaxonomyFromFile(path.resolve(process.cwd(), 'skills.json'), true);

function createMockFetchResponse(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

describe('OpenRouterAdapter zero-cost, diagnostics, failure modes, and payload privacy', () => {
  it('sends strictly free-tier payload, records safe diagnostics, and omits sensitive identifiers', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const capturedDiagnostics: OpenRouterDiagnostics[] = [];

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return createMockFetchResponse(200, {
        model: 'baidu/ernie-5.5-flash-preview:free',
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                summary: 'Tailored study plan',
                sequencingRationale: 'Keep SQL prerequisite order.',
                priorityOrder: null,
                stepEdits: []
              })
            }
          }
        ],
        usage: {
          prompt_tokens: 210,
          completion_tokens: 85,
          total_tokens: 295,
          completion_tokens_details: { reasoning_tokens: 40 }
        }
      });
    };

    const adapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-secret-key',
      model: 'openrouter/free',
      timeoutMs: 10000,
      maxTokens: 4096,
      fetchImpl: fakeFetch,
      onDiagnostic: (d) => capturedDiagnostics.push(d)
    });

    const db = openDatabase(':memory:');
    const profileSvc = new ProfileService(db, catalog);
    const pathSvc = new LearningPathService(db, catalog);
    const sessionToken = generateSessionToken();

    const profile = profileSvc.saveProfileForSession(sessionToken, {
      displayLabel: 'PrivateAliasShouldNotLeak',
      specialization: 'backend',
      experienceYears: 3,
      experienceSummary: 'Built CLI tools in Python',
      goalType: 'project',
      goalPresetId: null,
      goalDescription: 'Build a PostgreSQL service',
      applyPreset: false,
      existingSkills: [{ skillId: '75', level: 3, yearsExperience: 3 }],
      targetCompetencies: [{ skillId: '14', targetLevel: 3, source: 'custom', rationale: 'Primary DB' }]
    });

    const pathView = pathSvc.getLearningPathForProfile(profile);
    const prompt = buildSanitizedAdvisorPrompt(profile, pathView, catalog, {
      mode: 'project_first',
      hoursPerWeek: 8,
      learnerNote: 'Prefer hands-on schema tasks'
    });

    const result = await adapter.generateStructuredAdvice(prompt);
    expect(result.ok).toBe(true);
    expect(capturedUrl).toBe(OPENROUTER_CHAT_ENDPOINT);

    if (result.ok) {
      expect(result.diagnostics.modelReturned).toBe('baidu/ernie-5.5-flash-preview:free');
      expect(result.diagnostics.finishReason).toBe('stop');
      expect(result.diagnostics.failureCategory).toBeNull();
      expect(result.diagnostics.durationMs).toBeGreaterThanOrEqual(0);
      expect(result.diagnostics.usage).toEqual({
        promptTokens: 210,
        completionTokens: 85,
        totalTokens: 295,
        reasoningTokens: 40
      });
    }
    expect(capturedDiagnostics).toHaveLength(1);
    expect(JSON.stringify(capturedDiagnostics)).not.toContain('sk-or-test-secret-key');

    const parsedBody = JSON.parse(String(capturedInit?.body)) as {
      model: string;
      stream: boolean;
      max_tokens: number;
      reasoning: { effort: string };
      provider: { require_parameters: boolean };
      response_format: { type: string; json_schema: { strict: boolean } };
    };
    expect(parsedBody.model).toBe('openrouter/free');
    expect(parsedBody.stream).toBe(false);
    expect(parsedBody.max_tokens).toBe(4096);
    expect(parsedBody.reasoning.effort).toBe('low');
    expect(parsedBody.provider.require_parameters).toBe(true);
    expect(parsedBody.response_format.type).toBe('json_schema');
    expect(parsedBody.response_format.json_schema.strict).toBe(true);

    // Privacy check: no session token, recovery code, DB ID, alias, or API key in body
    const rawBodyStr = String(capturedInit?.body);
    expect(rawBodyStr).not.toContain(sessionToken);
    expect(rawBodyStr).not.toContain(profile.recoveryCode);
    expect(rawBodyStr).not.toContain(profile.id);
    expect(rawBodyStr).not.toContain(profile.displayLabel);
    expect(rawBodyStr).not.toContain('sk-or-test-secret-key');

    db.close();
  });

  it('rejects paid models and missing API keys without making network calls', async () => {
    const fetchSpy = vi.fn();

    const paidAdapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-key',
      model: 'openai/gpt-4o',
      fetchImpl: fetchSpy as unknown as typeof fetch,
      onDiagnostic: () => {}
    });
    expect(paidAdapter.isConfigured).toBe(false);

    const paidRes = await paidAdapter.generateStructuredAdvice({
      systemPrompt: 'sys',
      userPrompt: 'usr',
      jsonSchema: {},
      schemaName: 'test'
    });
    expect(paidRes.ok).toBe(false);
    if (!paidRes.ok) {
      expect(paidRes.reason).toBe('paid_model_rejected');
      expect(paidRes.diagnostics.failureCategory).toBe('paid_model_rejected');
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    const unconfiguredAdapter = new OpenRouterAdapter({
      apiKey: null,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      onDiagnostic: () => {}
    });
    expect(unconfiguredAdapter.isConfigured).toBe(false);
    const missingRes = await unconfiguredAdapter.generateStructuredAdvice({
      systemPrompt: 'sys',
      userPrompt: 'usr',
      jsonSchema: {},
      schemaName: 'test'
    });
    expect(missingRes.ok).toBe(false);
    if (!missingRes.ok) {
      expect(missingRes.reason).toBe('missing_api_key');
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    const cfg = loadConfig({});
    expect(cfg.openRouterApiKey).toBeNull();
    expect(cfg.openRouterModel).toBe('openrouter/free');
  });

  it('handles HTTP 401, 402, 429, empty content, truncated finish_reason, timeout, and network failures with safe diagnostics', async () => {
    const req = { systemPrompt: 'sys', userPrompt: 'usr', jsonSchema: {}, schemaName: 'test' };

    for (const [status, expectedReason] of [
      [401, 'auth_failed'],
      [402, 'insufficient_credits'],
      [429, 'rate_limited']
    ] as const) {
      const adapter = new OpenRouterAdapter({
        apiKey: 'sk-or-test-key',
        fetchImpl: async () => createMockFetchResponse(status, { error: { message: 'secret-provider-detail' } }),
        onDiagnostic: () => {}
      });
      const res = await adapter.generateStructuredAdvice(req);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe(expectedReason);
        expect(res.diagnostics.failureCategory).toBe(expectedReason);
        expect(res.userMessage).not.toContain('secret-provider-detail');
        expect(res.userMessage).not.toContain('sk-or-test-key');
      }
    }

    const emptyAdapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-key',
      fetchImpl: async () =>
        createMockFetchResponse(200, {
          model: 'openrouter/free',
          choices: [{ finish_reason: 'stop', message: { content: '   ' } }]
        }),
      onDiagnostic: () => {}
    });
    const emptyRes = await emptyAdapter.generateStructuredAdvice(req);
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) expect(emptyRes.reason).toBe('empty_response');

    const truncatedAdapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-key',
      fetchImpl: async () =>
        createMockFetchResponse(200, {
          model: 'baidu/ernie-5.5-flash-preview:free',
          choices: [{ finish_reason: 'length', message: { content: '{"summary":"cut' } }],
          usage: { prompt_tokens: 300, completion_tokens: 4096, total_tokens: 4396 }
        }),
      onDiagnostic: () => {}
    });
    const truncRes = await truncatedAdapter.generateStructuredAdvice(req);
    expect(truncRes.ok).toBe(false);
    if (!truncRes.ok) {
      expect(truncRes.reason).toBe('truncated_response');
      expect(truncRes.diagnostics.finishReason).toBe('length');
      expect(truncRes.diagnostics.modelReturned).toBe('baidu/ernie-5.5-flash-preview:free');
      expect(truncRes.diagnostics.usage?.completionTokens).toBe(4096);
    }

    const timeoutAdapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-key',
      fetchImpl: async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      },
      onDiagnostic: () => {}
    });
    const timeoutRes = await timeoutAdapter.generateStructuredAdvice(req);
    expect(timeoutRes.ok).toBe(false);
    if (!timeoutRes.ok) expect(timeoutRes.reason).toBe('timeout');

    const networkAdapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-key',
      fetchImpl: async () => {
        throw new Error('ECONNRESET');
      },
      onDiagnostic: () => {}
    });
    const netRes = await networkAdapter.generateStructuredAdvice(req);
    expect(netRes.ok).toBe(false);
    if (!netRes.ok) expect(netRes.reason).toBe('network_error');
  });
});

describe('Sparse AiAdvisorService reconstruction, validation, isolation, and fallback safety', () => {
  function setupDbWithThreeSteps() {
    const db = openDatabase(':memory:');
    const profileSvc = new ProfileService(db, catalog);
    const pathSvc = new LearningPathService(db, catalog);
    const session = generateSessionToken();

    // Active steps initially: 1. 92@L2 (SQL), 2. 13@L2 (Docker), 3. 14@L3 (PostgreSQL, prereq 92)
    const profile = profileSvc.saveProfileForSession(session, {
      displayLabel: 'Advisor Tester',
      specialization: 'backend',
      experienceYears: 2,
      experienceSummary: 'Python scripting',
      goalType: 'project',
      goalPresetId: null,
      goalDescription: 'Build containerized SQL API',
      applyPreset: false,
      existingSkills: [],
      targetCompetencies: [
        { skillId: '14', targetLevel: 3, source: 'custom', rationale: 'DB' },
        { skillId: '13', targetLevel: 2, source: 'custom', rationale: 'Containers' }
      ]
    });
    return { db, profileSvc, pathSvc, session, profile };
  }

  it('reconstructs sparse proposal deterministically, preserves unchanged steps & completed progress', async () => {
    const { db, profileSvc, pathSvc, session, profile } = setupDbWithThreeSteps();
    const initialPath = pathSvc.getLearningPathForProfile(profile);
    const sqlStep = initialPath.steps.find((s) => s.skillId === '92')!;
    const afterSql = pathSvc.completeStep(profile, sqlStep.stepKey, initialPath.revision);

    // Sparse proposal: omits unchanged SQL (92@L2) from stepEdits, reorders PG (14@L3) before Docker (13@L2),
    // and only edits PG task + Docker explanation/condition
    const sparsePayload = {
      summary: 'Prioritize PostgreSQL schema modeling before Docker packaging.',
      sequencingRationale: 'SQL is complete so PostgreSQL is ready immediately.',
      priorityOrder: ['92@L2', '14@L3', '13@L2'],
      stepEdits: [
        {
          stepKey: '14@L3',
          tailoredTask: 'Design indexed inventory tables and seed migrations in PostgreSQL.',
          improvedExplanation: null,
          adaptedCompletionCondition: null
        },
        {
          stepKey: '13@L2',
          tailoredTask: null,
          improvedExplanation: 'Containerizes the completed PostgreSQL API for local runs.',
          adaptedCompletionCondition: 'Run docker compose up and verify PostgreSQL accepts local connections.'
        }
      ]
    };

    const mockAdapter: LlmProviderAdapter = {
      isConfigured: true,
      generateStructuredAdvice: async () => ({
        ok: true,
        rawContent: JSON.stringify(sparsePayload),
        modelUsed: 'baidu/ernie-5.5-flash-preview:free',
        finishReason: 'stop',
        diagnostics: {
          durationMs: 420,
          modelReturned: 'baidu/ernie-5.5-flash-preview:free',
          finishReason: 'stop',
          failureCategory: null,
          usage: { promptTokens: 180, completionTokens: 110, totalTokens: 290, reasoningTokens: 35 }
        }
      })
    };

    const advisorSvc = new AiAdvisorService(db, catalog, pathSvc, mockAdapter);
    const reqRes = await advisorSvc.requestAdaptation(profileSvc.getProfileBySession(session), {
      mode: 'reprioritize_eligible',
      hoursPerWeek: 10,
      learnerNote: 'Focus on inventory API'
    });

    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    expect(reqRes.preview.reorderedCount).toBe(2); // 14@L3 (3->2) & 13@L2 (2->3)
    expect(reqRes.preview.modifiedStepCount).toBe(2); // 92@L2 unchanged!
    expect(reqRes.preview.unchangedStepCount).toBe(1);
    expect(reqRes.preview.preservedCompletedCount).toBe(1);

    const applied = advisorSvc.applyProposal(
      profileSvc.getProfileBySession(session),
      reqRes.preview.proposalId,
      reqRes.preview.proposalDigest,
      afterSql.revision
    );

    expect(applied.revision).toBe(afterSql.revision + 1);
    expect(applied.steps.map((s) => s.skillId)).toEqual(['92', '14', '13']);

    // Unchanged SQL step keeps exact deterministic task, explanation, condition, completion, and aiTailored=false
    expect(applied.steps[0]?.state).toBe('completed');
    expect(applied.steps[0]?.practicalTask).toBe(sqlStep.practicalTask);
    expect(applied.steps[0]?.whyNeeded).toBe(sqlStep.whyNeeded);
    expect(applied.steps[0]?.aiTailored).toBe(false);

    // PG updated task, kept original explanation
    expect(applied.steps[1]?.practicalTask).toContain('inventory tables');
    expect(applied.steps[1]?.whyNeeded).toBe(initialPath.steps.find((s) => s.skillId === '14')!.whyNeeded);
    expect(applied.steps[1]?.aiTailored).toBe(true);

    // Docker kept original task, updated explanation & completion condition
    expect(applied.steps[2]?.practicalTask).toBe(initialPath.steps.find((s) => s.skillId === '13')!.practicalTask);
    expect(applied.steps[2]?.whyNeeded).toContain('Containerizes');
    expect(applied.steps[2]?.completionCondition).toContain('docker compose up');
    expect(applied.steps[2]?.aiTailored).toBe(true);

    db.close();
  });

  it('rejects invalid sparse proposals, excessive edits, no-op proposals, prerequisite violations, and truncation without mutating state', async () => {
    const { db, pathSvc, profile } = setupDbWithThreeSteps();
    const baseline = pathSvc.getLearningPathForProfile(profile);

    // Unknown stepKey in stepEdits
    expect(
      validateProposalAgainstPath(
        JSON.stringify({
          summary: 'Unknown step test',
          sequencingRationale: 'Should fail',
          priorityOrder: null,
          stepEdits: [
            {
              stepKey: '9999@L4',
              tailoredTask: 'Tailored task for fake step',
              improvedExplanation: null,
              adaptedCompletionCondition: null
            }
          ]
        }),
        baseline
      ).ok
    ).toBe(false);

    // Duplicate stepKey in stepEdits
    expect(
      validateProposalAgainstPath(
        JSON.stringify({
          summary: 'Duplicate step edit',
          sequencingRationale: 'Should fail',
          priorityOrder: null,
          stepEdits: [
            { stepKey: '92@L2', tailoredTask: 'Task one edit text', improvedExplanation: null, adaptedCompletionCondition: null },
            { stepKey: '92@L2', tailoredTask: 'Task two edit text', improvedExplanation: null, adaptedCompletionCondition: null }
          ]
        }),
        baseline
      ).ok
    ).toBe(false);

    // Exceeding MAX_SPARSE_STEP_EDITS (4)
    const tooManyEdits = Array.from({ length: MAX_SPARSE_STEP_EDITS + 1 }, (_, i) => ({
      stepKey: `step-${i}@L2`,
      tailoredTask: 'Too many edits in sparse payload',
      improvedExplanation: null,
      adaptedCompletionCondition: null
    }));
    expect(
      validateProposalAgainstPath(
        JSON.stringify({
          summary: 'Exceeds sparse edit cap',
          sequencingRationale: 'Should fail schema max',
          priorityOrder: null,
          stepEdits: tooManyEdits
        }),
        baseline
      ).ok
    ).toBe(false);

    // Invalid prerequisite ordering in priorityOrder (PostgreSQL 14@L3 before SQL 92@L2)
    const badOrder = validateProposalAgainstPath(
      JSON.stringify({
        summary: 'Bad prerequisite ordering',
        sequencingRationale: 'Puts Postgres first',
        priorityOrder: ['14@L3', '92@L2', '13@L2'],
        stepEdits: []
      }),
      baseline
    );
    expect(badOrder.ok).toBe(false);
    if (!badOrder.ok) {
      expect(badOrder.userMessage).toContain('prerequisite ordering');
    }

    // Weakened completion condition rejected
    const weakCondition = validateProposalAgainstPath(
      JSON.stringify({
        summary: 'Weakens requirement',
        sequencingRationale: 'Keep order',
        priorityOrder: null,
        stepEdits: [
          {
            stepKey: '14@L3',
            tailoredTask: null,
            improvedExplanation: null,
            adaptedCompletionCondition: 'Mark done.'
          }
        ]
      }),
      baseline
    );
    expect(weakCondition.ok).toBe(false);

    // No-op proposal rejected with explicit explanation
    const noopRes = validateProposalAgainstPath(
      JSON.stringify({
        summary: 'No changes needed',
        sequencingRationale: 'Keep order',
        priorityOrder: null,
        stepEdits: []
      }),
      baseline
    );
    expect(noopRes.ok).toBe(false);
    if (!noopRes.ok) {
      expect(noopRes.reason).toBe('no_meaningful_changes');
    }

    // Truncated response recovery preserves baseline & progress untouched
    const sqlStep = baseline.steps.find((s) => s.skillId === '92')!;
    const afterSql = pathSvc.completeStep(profile, sqlStep.stepKey, baseline.revision);

    const truncatedAdapter = new OpenRouterAdapter({
      apiKey: 'sk-or-test-key',
      fetchImpl: async () =>
        createMockFetchResponse(200, {
          model: 'baidu/ernie-5.5-flash-preview:free',
          choices: [{ finish_reason: 'length', message: { content: '{"summary":"partial' } }]
        }),
      onDiagnostic: () => {}
    });
    const advisorSvc = new AiAdvisorService(db, catalog, pathSvc, truncatedAdapter);
    const truncResult = await advisorSvc.requestAdaptation(profile, {
      mode: 'project_first',
      hoursPerWeek: 6,
      learnerNote: ''
    });
    expect(truncResult.ok).toBe(false);
    if (!truncResult.ok) {
      expect(truncResult.reason).toBe('truncated_response');
    }

    const afterFailure = pathSvc.getLearningPathForProfile(profile);
    expect(afterFailure.revision).toBe(afterSql.revision);
    expect(afterFailure.progress.completedSteps).toBe(1);
    expect(afterFailure.aiAdaptation).toBeNull();

    db.close();
  });

  it('enforces proposal isolation, tamper rejection, stale proposal rejection, and completed-condition history preservation', async () => {
    const { db, profileSvc, pathSvc, session, profile } = setupDbWithThreeSteps();
    const otherSession = generateSessionToken();
    const otherProfile = profileSvc.saveProfileForSession(otherSession, {
      displayLabel: 'Other Learner',
      specialization: 'frontend',
      experienceYears: 1,
      experienceSummary: 'HTML',
      goalType: 'role',
      goalPresetId: 'frontend-engineer-role',
      goalDescription: 'Frontend role',
      applyPreset: true,
      existingSkills: []
    });

    const rev1 = pathSvc.getLearningPathForProfile(profile);
    const sqlStep = rev1.steps.find((s) => s.skillId === '92')!;
    pathSvc.completeStep(profile, sqlStep.stepKey, rev1.revision);

    let callCount = 0;
    const mockAdapter: LlmProviderAdapter = {
      isConfigured: true,
      generateStructuredAdvice: async () => {
        callCount += 1;
        const payload =
          callCount === 1
            ? {
                summary: 'Tighten SQL verification condition',
                sequencingRationale: 'Keep existing order',
                priorityOrder: null,
                stepEdits: [
                  {
                    stepKey: '92@L2',
                    tailoredTask: 'Write parameterized SQL joins and EXPLAIN checks.',
                    improvedExplanation: null,
                    adaptedCompletionCondition: 'Verify 5 parameterized SQL queries and constraint tests pass.'
                  }
                ]
              }
            : {
                summary: 'Tailor Docker step to 5 hr/wk cadence',
                sequencingRationale: 'Keep existing order',
                priorityOrder: null,
                stepEdits: [
                  {
                    stepKey: '13@L2',
                    tailoredTask: 'Write a compact Dockerfile and Compose check within 5 hrs.',
                    improvedExplanation: null,
                    adaptedCompletionCondition: null
                  }
                ]
              };
        return {
          ok: true,
          rawContent: JSON.stringify(payload),
          modelUsed: 'openrouter/free',
          finishReason: 'stop',
          diagnostics: {
            durationMs: 250,
            modelReturned: 'openrouter/free',
            finishReason: 'stop',
            failureCategory: null,
            usage: null
          }
        };
      }
    };

    const advisorSvc = new AiAdvisorService(db, catalog, pathSvc, mockAdapter);
    const proposed = await advisorSvc.requestAdaptation(profile, {
      mode: 'background_tailored',
      hoursPerWeek: null,
      learnerNote: ''
    });
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;

    expect(proposed.preview.affectedCompletedSteps).toEqual(['SQL']);

    expect(() =>
      advisorSvc.applyProposal(
        otherProfile,
        proposed.preview.proposalId,
        proposed.preview.proposalDigest,
        rev1.revision
      )
    ).toThrowError(ProposalNotFoundError);

    expect(() =>
      advisorSvc.applyProposal(
        profile,
        proposed.preview.proposalId,
        '0'.repeat(64),
        rev1.revision
      )
    ).toThrowError(TamperedProposalError);

    const afterApply = advisorSvc.applyProposal(
      profile,
      proposed.preview.proposalId,
      proposed.preview.proposalDigest,
      rev1.revision
    );
    expect(afterApply.steps[0]?.state).toBe('available');
    expect(afterApply.historicalCompletions).toHaveLength(1);
    expect(afterApply.historicalCompletions[0]?.stepKey).toBe('92@L2');
    expect(afterApply.historicalCompletions[0]?.reason).toBe('requirement_changed');

    const proposed2 = await advisorSvc.requestAdaptation(profileSvc.getProfileBySession(session), {
      mode: 'project_first',
      hoursPerWeek: 5,
      learnerNote: ''
    });
    expect(proposed2.ok).toBe(true);
    if (!proposed2.ok) return;

    profileSvc.addTargetSkill(session, { skillId: '233', targetLevel: 2, rationale: 'Git' });
    expect(() =>
      advisorSvc.applyProposal(
        profileSvc.getProfileBySession(session),
        proposed2.preview.proposalId,
        proposed2.preview.proposalDigest,
        afterApply.revision
      )
    ).toThrowError(StalePathError);

    db.close();
  });

  const tempDirs: string[] = [];
  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('rejects proposals when a step is completed or reopened after preview or during async generation, while preserving sequential completions', async () => {
    const { db, pathSvc, profile } = setupDbWithThreeSteps();
    const sparseEdit = JSON.stringify({
      summary: 'Tailor Docker packaging task.',
      sequencingRationale: 'Keep existing prerequisite order.',
      priorityOrder: null,
      stepEdits: [
        {
          stepKey: '13@L2',
          tailoredTask: 'Build a multi-stage Dockerfile with healthchecks.',
          improvedExplanation: null,
          adaptedCompletionCondition: null
        }
      ]
    });

    const okAdapter: LlmProviderAdapter = {
      isConfigured: true,
      generateStructuredAdvice: async () => ({
        ok: true,
        rawContent: sparseEdit,
        modelUsed: 'openrouter/free',
        finishReason: 'stop',
        diagnostics: {
          durationMs: 100,
          modelReturned: 'openrouter/free',
          finishReason: 'stop',
          failureCategory: null,
          usage: null
        }
      })
    };

    const advisorSvc = new AiAdvisorService(db, catalog, pathSvc, okAdapter);
    const rev1 = pathSvc.getLearningPathForProfile(profile);
    const sqlStep = rev1.steps.find((s) => s.skillId === '92')!;
    const pgStep = rev1.steps.find((s) => s.skillId === '14')!;

    // 1. Preview, complete SQL step (revision stays 1!), then apply -> rejected
    const preview1 = await advisorSvc.requestAdaptation(profile, {
      mode: 'project_first',
      hoursPerWeek: 8,
      learnerNote: ''
    });
    expect(preview1.ok).toBe(true);
    if (!preview1.ok) return;

    const afterCompleteSql = pathSvc.completeStep(profile, sqlStep.stepKey, rev1.revision);
    expect(afterCompleteSql.revision).toBe(rev1.revision); // revision unchanged on completion
    expect(pathSvc.getLearningPathForProfile(profile).steps.find((s) => s.skillId === '14')?.state).toBe('available');
    expect(advisorSvc.getPendingProposalForProfile(profile, afterCompleteSql)).toBeNull();

    expect(() =>
      advisorSvc.applyProposal(
        profile,
        preview1.preview.proposalId,
        preview1.preview.proposalDigest,
        afterCompleteSql.revision
      )
    ).toThrowError(StaleProgressProposalError);

    // Rejected proposal did not mutate path or completions
    const checkAfterReject1 = pathSvc.getLearningPathForProfile(profile);
    expect(checkAfterReject1.revision).toBe(rev1.revision);
    expect(checkAfterReject1.aiAdaptation).toBeNull();
    expect(checkAfterReject1.progress.completedSteps).toBe(1);

    // 2. Preview, reopen SQL step (revision stays 1!), then apply -> rejected
    const preview2 = await advisorSvc.requestAdaptation(profile, {
      mode: 'project_first',
      hoursPerWeek: 8,
      learnerNote: ''
    });
    expect(preview2.ok).toBe(true);
    if (!preview2.ok) return;

    const afterReopenSql = pathSvc.reopenStep(profile, sqlStep.stepKey, afterCompleteSql.revision).view;
    expect(afterReopenSql.revision).toBe(rev1.revision);
    expect(advisorSvc.getPendingProposalForProfile(profile, afterReopenSql)).toBeNull();

    expect(() =>
      advisorSvc.applyProposal(
        profile,
        preview2.preview.proposalId,
        preview2.preview.proposalDigest,
        afterReopenSql.revision
      )
    ).toThrowError(StaleProgressProposalError);

    // 3. Progress changes DURING async provider request -> stale proposal is NOT published
    const racingAdapter: LlmProviderAdapter = {
      isConfigured: true,
      generateStructuredAdvice: async () => {
        pathSvc.completeStep(profile, sqlStep.stepKey, rev1.revision);
        return {
          ok: true,
          rawContent: sparseEdit,
          modelUsed: 'openrouter/free',
          finishReason: 'stop',
          diagnostics: {
            durationMs: 120,
            modelReturned: 'openrouter/free',
            finishReason: 'stop',
            failureCategory: null,
            usage: null
          }
        };
      }
    };
    const racingAdvisor = new AiAdvisorService(db, catalog, pathSvc, racingAdapter);
    const racedResult = await racingAdvisor.requestAdaptation(profile, {
      mode: 'project_first',
      hoursPerWeek: 8,
      learnerNote: ''
    });
    expect(racedResult.ok).toBe(false);
    if (!racedResult.ok) {
      expect(racedResult.reason).toBe('stale_progress');
    }
    expect(racingAdvisor.getPendingProposalForProfile(profile, pathSvc.getLearningPathForProfile(profile))).toBeNull();

    // 4 & 6. Sequential completion continues normally, and preview+apply without state changes succeeds
    const afterPg = pathSvc.completeStep(profile, pgStep.stepKey, rev1.revision);
    expect(afterPg.revision).toBe(rev1.revision);
    expect(afterPg.progress.completedSteps).toBe(2);

    const freshPreview = await advisorSvc.requestAdaptation(profile, {
      mode: 'project_first',
      hoursPerWeek: 8,
      learnerNote: ''
    });
    expect(freshPreview.ok).toBe(true);
    if (!freshPreview.ok) return;

    const applied = advisorSvc.applyProposal(
      profile,
      freshPreview.preview.proposalId,
      freshPreview.preview.proposalDigest,
      afterPg.revision
    );
    expect(applied.revision).toBe(rev1.revision + 1);
    expect(applied.progress.completedSteps).toBe(2);
    expect(applied.steps.find((s) => s.skillId === '13')?.practicalTask).toContain('multi-stage Dockerfile');

    db.close();
  });

  it('migrates legacy ai_proposals table without progress_fingerprint and rejects legacy pending proposals safely', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stackbridge-legacy-prop-'));
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'legacy-prop.db');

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
        target_level INTEGER NOT NULL,
        requirement_hash TEXT NOT NULL,
        step_title TEXT NOT NULL,
        completion_condition TEXT NOT NULL,
        status TEXT NOT NULL,
        self_reported INTEGER NOT NULL DEFAULT 1,
        completed_at TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (profile_id, step_key, requirement_hash)
      );
      CREATE TABLE ai_proposals (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        base_revision INTEGER NOT NULL,
        adaptation_mode TEXT NOT NULL,
        hours_per_week INTEGER,
        model_used TEXT NOT NULL,
        proposal_json TEXT NOT NULL,
        proposal_digest TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'dismissed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const sessionToken = generateSessionToken();
    const now = '2026-12-06T12:00:00.000Z';
    legacyDb
      .prepare(
        `INSERT INTO profiles (id, session_token, recovery_code, display_label, specialization, experience_years, experience_summary, goal_type, goal_preset_id, goal_description, created_at, updated_at)
         VALUES ('prof-1', ?, 'SB-9999-8888-7777-6666', 'Legacy AI User', 'backend', 2, 'SQL', 'project', NULL, 'Learn Docker', ?, ?)`
      )
      .run(sessionToken, now, now);
    legacyDb
      .prepare(
        `INSERT INTO profile_target_competencies (profile_id, skill_id, target_level, source, rationale)
         VALUES ('prof-1', '13', 2, 'custom', 'Containers')`
      )
      .run();
    legacyDb
      .prepare(
        `INSERT INTO ai_proposals (id, profile_id, base_revision, adaptation_mode, hours_per_week, model_used, proposal_json, proposal_digest, status, created_at, updated_at)
         VALUES ('legacy-prop-1', 'prof-1', 1, 'project_first', 5, 'openrouter/free', ?, 'legacy-digest-000000000000', 'pending', ?, ?)`
      )
      .run(
        JSON.stringify({
          summary: 'Legacy proposal summary',
          sequencingRationale: 'Keep order',
          priorityOrder: null,
          stepEdits: [
            {
              stepKey: '13@L2',
              tailoredTask: 'Build container image for backend API.',
              improvedExplanation: null,
              adaptedCompletionCondition: null
            }
          ]
        }),
        now,
        now
      );
    legacyDb.close();

    const migratedDb = openDatabase(dbPath);
    const profileSvc = new ProfileService(migratedDb, catalog);
    const pathSvc = new LearningPathService(migratedDb, catalog);
    const advisorSvc = new AiAdvisorService(migratedDb, catalog, pathSvc, {
      isConfigured: false,
      generateStructuredAdvice: async () => ({
        ok: false,
        reason: 'missing_api_key',
        userMessage: 'No key',
        diagnostics: { durationMs: 0, modelReturned: null, finishReason: null, failureCategory: 'missing_api_key', usage: null }
      })
    });

    const profile = profileSvc.getProfileBySession(sessionToken)!;
    const pathView = pathSvc.getLearningPathForProfile(profile);

    // Legacy pending proposal is hidden from preview and rejected safely on apply
    expect(advisorSvc.getPendingProposalForProfile(profile, pathView)).toBeNull();
    expect(() =>
      advisorSvc.applyProposal(profile, 'legacy-prop-1', 'legacy-digest-000000000000', pathView.revision)
    ).toThrowError(StaleProgressProposalError);

    expect(pathSvc.getLearningPathForProfile(profile).aiAdaptation).toBeNull();
    migratedDb.close();
  });
});

import { Router, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import type { ProposalPreview } from '../../domain/ai-advisor.js';
import { InvalidSkillError } from '../../domain/gap-engine.js';
import { LearningPathConfigError } from '../../domain/path-engine.js';
import { GOAL_PRESETS, getPresetById } from '../../domain/presets.js';
import { CURATED_SKILL_COUNT } from '../../domain/task-templates.js';
import { searchSkills } from '../../domain/taxonomy.js';
import {
  ADAPTATION_MODE_LIST,
  GOAL_TYPE_LIST,
  PROFICIENCY_LEVELS,
  SPECIALIZATION_LIST,
  getAdaptationModeLabel,
  getProficiencyLabel,
  getSpecializationLabel,
  type DeveloperProfile,
  type LearningPathView,
  type SkillCatalog
} from '../../domain/types.js';
import {
  AiAdvisorService,
  ProposalNotFoundError,
  StaleProgressProposalError,
  TamperedProposalError
} from '../../services/ai-advisor-service.js';
import {
  BlockedStepError,
  LearningPathService,
  StalePathError
} from '../../services/learning-path-service.js';
import {
  ProfileNotFoundError,
  ProfileService,
  ValidationDomainError,
  generateSessionToken
} from '../../services/profile-service.js';
import {
  AdvisorRequestSchema,
  PathRecalculateSchema,
  ProfileRecoverSchema,
  ProfileUpsertSchema,
  ProposalActionSchema,
  ProposalDismissSchema,
  StepActionSchema,
  TargetSkillAddSchema,
  TargetSkillRemoveSchema,
  TargetSkillUpdateSchema
} from '../../validation/schemas.js';

const SESSION_COOKIE_NAME = 'sb_session';
const SESSION_TOKEN_REGEX = /^[a-f0-9]{48}$/;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) {
    return result;
  }
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function getSessionToken(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  return token && SESSION_TOKEN_REGEX.test(token) ? token : null;
}

function ensureSessionToken(req: Request, res: Response): string {
  const existing = getSessionToken(req);
  if (existing) {
    return existing;
  }
  const fresh = generateSessionToken();
  setSessionCookie(res, fresh);
  return fresh;
}

function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000
  });
}

function prefersJson(req: Request): boolean {
  const accept = req.headers.accept ?? '';
  return accept.includes('application/json') && !accept.includes('text/html');
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? ''));
  }
  if (value === undefined || value === null) {
    return [];
  }
  return [String(value)];
}

function toPublicProfile(profile: DeveloperProfile): Omit<DeveloperProfile, 'recoveryCode'> {
  const { recoveryCode: _omitted, ...publicProfile } = profile;
  return publicProfile;
}

interface ProfileFormValues {
  displayLabel: string;
  specialization: string;
  experienceYears: string;
  experienceSummary: string;
  goalType: string;
  goalPresetId: string;
  goalDescription: string;
  applyPreset: boolean;
  existingSkills: Array<{ skillId: string; level: string; yearsExperience: string }>;
}

function parseFormExistingSkills(body: Record<string, unknown>): Array<{ skillId: string; level: string; yearsExperience: string }> {
  const ids = toStringArray(body.existingSkillId);
  const levels = toStringArray(body.existingSkillLevel);
  const years = toStringArray(body.existingSkillYears);
  const built: Array<{ skillId: string; level: string; yearsExperience: string }> = [];
  for (let i = 0; i < ids.length; i += 1) {
    const skillId = (ids[i] ?? '').trim();
    if (!skillId) {
      continue;
    }
    built.push({
      skillId,
      level: levels[i] ?? '2',
      yearsExperience: years[i] ?? '0'
    });
  }
  return built;
}

function parseApplyPreset(raw: unknown): boolean {
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (Array.isArray(raw)) {
    return raw.includes('true') || raw.includes('on');
  }
  if (typeof raw === 'string') {
    return raw === 'true' || raw === 'on';
  }
  return true;
}

function parseProfileBody(body: Record<string, unknown>, isJsonRequest: boolean): unknown {
  const existingSkills: unknown = isJsonRequest
    ? body.existingSkills === undefined
      ? []
      : body.existingSkills
    : body.existingSkills !== undefined
      ? body.existingSkills
      : parseFormExistingSkills(body);

  const rawPresetId = typeof body.goalPresetId === 'string' ? body.goalPresetId.trim() : body.goalPresetId;

  return {
    displayLabel: body.displayLabel,
    specialization: body.specialization,
    experienceYears: body.experienceYears,
    experienceSummary: body.experienceSummary ?? '',
    goalType: body.goalType,
    goalPresetId:
      rawPresetId === undefined || rawPresetId === null
        ? null
        : typeof rawPresetId === 'string'
          ? rawPresetId.length > 0
            ? rawPresetId
            : null
          : rawPresetId,
    goalDescription: body.goalDescription,
    applyPreset: parseApplyPreset(body.applyPreset),
    existingSkills,
    targetCompetencies: body.targetCompetencies
  };
}

function buildFormValuesFromBody(body: Record<string, unknown>): ProfileFormValues {
  const existingSkills = Array.isArray(body.existingSkills)
    ? body.existingSkills
        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
        .map((item) => ({
          skillId: String(item.skillId ?? ''),
          level: String(item.level ?? '2'),
          yearsExperience: String(item.yearsExperience ?? '0')
        }))
    : parseFormExistingSkills(body);

  return {
    displayLabel: typeof body.displayLabel === 'string' ? body.displayLabel : '',
    specialization: typeof body.specialization === 'string' ? body.specialization : 'ml_engineering',
    experienceYears:
      body.experienceYears !== undefined && body.experienceYears !== null ? String(body.experienceYears) : '2',
    experienceSummary: typeof body.experienceSummary === 'string' ? body.experienceSummary : '',
    goalType: typeof body.goalType === 'string' ? body.goalType : 'role',
    goalPresetId: typeof body.goalPresetId === 'string' ? body.goalPresetId.trim() : '',
    goalDescription: typeof body.goalDescription === 'string' ? body.goalDescription : '',
    applyPreset: parseApplyPreset(body.applyPreset),
    existingSkills
  };
}

function buildFormValuesFromProfile(profile: DeveloperProfile | null): ProfileFormValues {
  if (!profile) {
    return {
      displayLabel: '',
      specialization: 'ml_engineering',
      experienceYears: '2',
      experienceSummary: '',
      goalType: 'role',
      goalPresetId: '',
      goalDescription: '',
      applyPreset: true,
      existingSkills: []
    };
  }

  return {
    displayLabel: profile.displayLabel,
    specialization: profile.specialization,
    experienceYears: String(profile.experienceYears),
    experienceSummary: profile.experienceSummary,
    goalType: profile.goalType,
    goalPresetId: profile.goalPresetId ?? '',
    goalDescription: profile.goalDescription,
    applyPreset: true,
    existingSkills: profile.existingSkills.map((s) => ({
      skillId: s.skillId,
      level: String(s.level),
      yearsExperience: String(s.yearsExperience)
    }))
  };
}

function formatErrorMessage(error: unknown): { status: number; message: string } {
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const field = first?.path.length ? `${first.path.join('.')}: ` : '';
    return { status: 400, message: `${field}${first?.message ?? 'Invalid request data.'}` };
  }
  if (error instanceof InvalidSkillError || error instanceof ValidationDomainError || error instanceof TamperedProposalError) {
    return { status: 400, message: error.message };
  }
  if (error instanceof ProfileNotFoundError || error instanceof ProposalNotFoundError) {
    return { status: 404, message: error.message };
  }
  if (error instanceof StalePathError || error instanceof StaleProgressProposalError || error instanceof BlockedStepError) {
    return { status: 409, message: error.message };
  }
  if (error instanceof LearningPathConfigError) {
    return { status: 500, message: error.message };
  }
  return { status: 500, message: 'Unexpected server error.' };
}

function mapAdvisorFailureStatus(reason: string): number {
  if (reason === 'no_active_steps') {
    return 400;
  }
  if (reason === 'stale_progress') {
    return 409;
  }
  if (
    reason === 'empty_response' ||
    reason === 'truncated_response' ||
    reason === 'malformed_json' ||
    reason === 'invalid_schema' ||
    reason === 'invalid_proposal' ||
    reason === 'no_meaningful_changes'
  ) {
    return 422;
  }
  return 503;
}

export function createPagesRouter(
  profileService: ProfileService,
  pathService: LearningPathService,
  aiAdvisorService: AiAdvisorService,
  catalog: SkillCatalog
): Router {
  const router = Router();

  const renderProfileView = (
    res: Response,
    options: {
      status?: number;
      profile: ReturnType<ProfileService['getProfileBySession']>;
      formValues?: ProfileFormValues;
      errorMessage?: string | null;
      successMessage?: string | null;
    }
  ): void => {
    const status = options.status ?? 200;
    res.status(status).render('profile', {
      pageTitle: 'Developer Profile & Goal — StackBridge',
      activeNav: 'profile',
      profile: options.profile,
      formValues: options.formValues ?? buildFormValuesFromProfile(options.profile),
      specializations: SPECIALIZATION_LIST,
      goalTypes: GOAL_TYPE_LIST,
      proficiencyLevels: PROFICIENCY_LEVELS,
      presets: GOAL_PRESETS,
      allSkills: catalog.skills,
      catalogById: catalog.byId,
      getSpecializationLabel,
      getProficiencyLabel,
      errorMessage: options.errorMessage ?? null,
      successMessage: options.successMessage ?? null
    });
  };

  const renderGapView = (
    res: Response,
    options: {
      status?: number;
      profile: ReturnType<ProfileService['getProfileBySession']>;
      analysis: ReturnType<ProfileService['getGapAnalysisForSession']>;
      errorMessage?: string | null;
      successMessage?: string | null;
    }
  ): void => {
    const status = options.status ?? 200;
    res.status(status).render('gap', {
      pageTitle: 'Skill Gap Analysis — StackBridge',
      activeNav: 'gap',
      profile: options.profile,
      analysis: options.analysis,
      presets: GOAL_PRESETS,
      proficiencyLevels: PROFICIENCY_LEVELS,
      allSkills: catalog.skills,
      getSpecializationLabel,
      getProficiencyLabel,
      getPresetById,
      errorMessage: options.errorMessage ?? null,
      successMessage: options.successMessage ?? null
    });
  };

  const renderPathView = (
    res: Response,
    options: {
      status?: number;
      profile: ReturnType<ProfileService['getProfileBySession']>;
      pathView: LearningPathView | null;
      pendingProposal?: ProposalPreview | null;
      advisorFailureMessage?: string | null;
      advisorValues?: { mode: string; hoursPerWeek: string; learnerNote: string };
      errorMessage?: string | null;
      successMessage?: string | null;
    }
  ): void => {
    const status = options.status ?? 200;
    const pendingProposal =
      options.pendingProposal !== undefined
        ? options.pendingProposal
        : options.profile && options.pathView
          ? aiAdvisorService.getPendingProposalForProfile(options.profile, options.pathView)
          : null;

    res.status(status).render('path', {
      pageTitle: 'Learning Path & Progress — StackBridge',
      activeNav: 'path',
      profile: options.profile,
      pathView: options.pathView,
      pendingProposal,
      adaptationModes: ADAPTATION_MODE_LIST,
      aiConfigured: aiAdvisorService.isProviderConfigured,
      getAdaptationModeLabel,
      getSpecializationLabel,
      getPresetById,
      advisorFailureMessage: options.advisorFailureMessage ?? null,
      advisorValues: options.advisorValues ?? { mode: 'project_first', hoursPerWeek: '', learnerNote: '' },
      errorMessage: options.errorMessage ?? null,
      successMessage: options.successMessage ?? null
    });
  };

  router.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'stackbridge',
      milestones: 'M1-M6',
      officialSkills: catalog.officialCount,
      extensionSkills: catalog.extensionCount,
      aiAdvisorConfigured: aiAdvisorService.isProviderConfigured
    });
  });

  router.get('/api/skills/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 25;
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 100 ? rawLimit : 25;
    const matches = searchSkills(catalog, q, limit);
    res.status(200).json({ skills: matches });
  });

  router.get('/', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    const gapSummary =
      sessionToken && profile ? profileService.getGapAnalysisForSession(sessionToken)?.summary ?? null : null;
    const pathProgress = profile ? pathService.getLearningPathForProfile(profile).progress : null;

    res.status(200).render('home', {
      pageTitle: 'StackBridge — Cross-Stack Skill Gap & Learning Roadmap',
      activeNav: 'home',
      profile,
      gapSummary,
      pathProgress,
      specializations: SPECIALIZATION_LIST,
      officialSkillCount: catalog.officialCount,
      extensionSkillCount: catalog.extensionCount,
      curatedSkillCount: CURATED_SKILL_COUNT,
      aiConfigured: aiAdvisorService.isProviderConfigured,
      getSpecializationLabel
    });
  });

  router.get('/profile', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    if (prefersJson(req)) {
      if (!profile) {
        res.status(404).json({ error: 'No saved profile for this session.' });
        return;
      }
      res.status(200).json({ profile: toPublicProfile(profile) });
      return;
    }

    let successMessage: string | null = null;
    if (req.query.saved === '1') {
      successMessage = 'Profile and target goals saved to SQLite.';
    } else if (req.query.recovered === '1') {
      successMessage = 'Saved profile recovered into this session.';
    } else if (req.query.reset === '1') {
      successMessage = 'Started a clean session. Your previous profile remains safely stored.';
    }

    renderProfileView(res, { profile, successMessage });
  });

  router.post('/profile', (req, res) => {
    const sessionToken = ensureSessionToken(req, res);
    const isJsonRequest = Boolean(req.is('application/json'));
    const rawBody =
      req.body !== null && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};

    try {
      if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new ValidationDomainError('Request body must be an object.');
      }
      const normalized = parseProfileBody(rawBody, isJsonRequest);
      const parsed = ProfileUpsertSchema.parse(normalized);
      const profile = profileService.saveProfileForSession(sessionToken, parsed);

      if (prefersJson(req)) {
        res.status(200).json({ profile: toPublicProfile(profile) });
        return;
      }
      res.redirect(303, '/profile?saved=1');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const existing = profileService.getProfileBySession(sessionToken);
      renderProfileView(res, {
        status,
        profile: existing,
        formValues: buildFormValuesFromBody(rawBody),
        errorMessage: message
      });
    }
  });

  router.post('/profile/recover', (req, res) => {
    const existingSessionToken = getSessionToken(req);
    try {
      const parsed = ProfileRecoverSchema.parse(req.body ?? {});
      const { profile, sessionToken: rotatedSessionToken } = profileService.recoverProfileByCode(
        parsed.recoveryCode
      );
      setSessionCookie(res, rotatedSessionToken);
      if (prefersJson(req)) {
        res.status(200).json({ profile: toPublicProfile(profile) });
        return;
      }
      res.redirect(303, '/profile?recovered=1');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const existing = existingSessionToken ? profileService.getProfileBySession(existingSessionToken) : null;
      renderProfileView(res, { status, profile: existing, errorMessage: message });
    }
  });

  router.post('/profile/reset-session', (req, res) => {
    const freshToken = generateSessionToken();
    setSessionCookie(res, freshToken);
    if (prefersJson(req)) {
      res.status(200).json({ ok: true });
      return;
    }
    res.redirect(303, '/profile?reset=1');
  });

  router.get('/gap', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    const analysis = sessionToken ? profileService.getGapAnalysisForSession(sessionToken) : null;

    if (prefersJson(req)) {
      if (!profile || !analysis) {
        res.status(404).json({ error: 'No saved profile exists for this session.' });
        return;
      }
      res.status(200).json({ analysis });
      return;
    }

    let successMessage: string | null = null;
    if (req.query.updated === 'added') {
      successMessage = 'Target competency added and gap analysis updated.';
    } else if (req.query.updated === 'level') {
      successMessage = 'Target proficiency updated and gap analysis saved.';
    } else if (req.query.updated === 'removed') {
      successMessage = 'Target competency removed and gap analysis updated.';
    } else if (req.query.updated === 'preset') {
      successMessage = 'Goal preset applied and gap analysis recalculated.';
    }

    renderGapView(res, { profile, analysis, successMessage });
  });

  router.post('/gap/targets/add', (req, res) => {
    const sessionToken = ensureSessionToken(req, res);
    try {
      const parsed = TargetSkillAddSchema.parse(req.body ?? {});
      const analysis = profileService.addTargetSkill(sessionToken, parsed);
      if (prefersJson(req)) {
        res.status(200).json({ analysis });
        return;
      }
      res.redirect(303, '/gap?updated=added');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const profile = profileService.getProfileBySession(sessionToken);
      const analysis = profileService.getGapAnalysisForSession(sessionToken);
      renderGapView(res, { status, profile, analysis, errorMessage: message });
    }
  });

  router.post('/gap/targets/update', (req, res) => {
    const sessionToken = ensureSessionToken(req, res);
    try {
      const parsed = TargetSkillUpdateSchema.parse(req.body ?? {});
      const analysis = profileService.updateTargetSkill(sessionToken, parsed);
      if (prefersJson(req)) {
        res.status(200).json({ analysis });
        return;
      }
      res.redirect(303, '/gap?updated=level');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const profile = profileService.getProfileBySession(sessionToken);
      const analysis = profileService.getGapAnalysisForSession(sessionToken);
      renderGapView(res, { status, profile, analysis, errorMessage: message });
    }
  });

  router.post('/gap/targets/remove', (req, res) => {
    const sessionToken = ensureSessionToken(req, res);
    try {
      const parsed = TargetSkillRemoveSchema.parse(req.body ?? {});
      const analysis = profileService.removeTargetSkill(sessionToken, parsed.skillId);
      if (prefersJson(req)) {
        res.status(200).json({ analysis });
        return;
      }
      res.redirect(303, '/gap?updated=removed');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const profile = profileService.getProfileBySession(sessionToken);
      const analysis = profileService.getGapAnalysisForSession(sessionToken);
      renderGapView(res, { status, profile, analysis, errorMessage: message });
    }
  });

  router.post('/gap/preset', (req, res) => {
    const sessionToken = ensureSessionToken(req, res);
    try {
      const presetId = typeof req.body?.presetId === 'string' ? req.body.presetId.trim() : '';
      if (!presetId) {
        throw new ValidationDomainError('Select a goal preset to apply.');
      }
      const analysis = profileService.applyPresetToSession(sessionToken, presetId);
      if (prefersJson(req)) {
        res.status(200).json({ analysis });
        return;
      }
      res.redirect(303, '/gap?updated=preset');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const profile = profileService.getProfileBySession(sessionToken);
      const analysis = profileService.getGapAnalysisForSession(sessionToken);
      renderGapView(res, { status, profile, analysis, errorMessage: message });
    }
  });

  router.get('/path', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
    const pendingProposal =
      profile && pathView ? aiAdvisorService.getPendingProposalForProfile(profile, pathView) : null;

    if (prefersJson(req)) {
      if (!profile || !pathView) {
        res.status(404).json({ error: 'No saved profile exists for this session.' });
        return;
      }
      res.status(200).json({ learningPath: pathView, pendingProposal });
      return;
    }

    let successMessage: string | null = null;
    if (req.query.completed === '1') {
      successMessage = 'Step marked completed (learner-reported). Next eligible action updated.';
    } else if (req.query.reopened === '1') {
      const cascaded = Number.parseInt(String(req.query.cascaded ?? '0'), 10);
      successMessage =
        cascaded > 0
          ? `Step reopened along with ${cascaded} dependent downstream step(s).`
          : 'Step reopened and path progress updated.';
    } else if (req.query.recalculated === '1') {
      successMessage = 'Learning path recalculated from your current profile and target goals.';
    } else if (req.query.proposal === 'ready') {
      successMessage = 'AI adaptation proposal preview generated. Review before applying.';
    } else if (req.query.proposal === 'applied') {
      successMessage = 'AI adaptation applied to your learning path.';
    } else if (req.query.proposal === 'dismissed') {
      successMessage = 'AI proposal dismissed. Your current learning path was kept unchanged.';
    }

    renderPathView(res, { profile, pathView, pendingProposal, successMessage });
  });

  router.post('/path/steps/complete', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    try {
      if (!profile) {
        throw new ProfileNotFoundError();
      }
      const parsed = StepActionSchema.parse(req.body ?? {});
      const updated = pathService.completeStep(profile, parsed.stepKey, parsed.expectedRevision);
      if (prefersJson(req)) {
        res.status(200).json({ learningPath: updated });
        return;
      }
      res.redirect(303, '/path?completed=1');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
      renderPathView(res, { status, profile, pathView, errorMessage: message });
    }
  });

  router.post('/path/steps/reopen', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    try {
      if (!profile) {
        throw new ProfileNotFoundError();
      }
      const parsed = StepActionSchema.parse(req.body ?? {});
      const { view, cascadedCount } = pathService.reopenStep(
        profile,
        parsed.stepKey,
        parsed.expectedRevision
      );
      if (prefersJson(req)) {
        res.status(200).json({ learningPath: view, cascadedCount });
        return;
      }
      res.redirect(303, `/path?reopened=1&cascaded=${cascadedCount}`);
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
      renderPathView(res, { status, profile, pathView, errorMessage: message });
    }
  });

  router.post('/path/recalculate', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    try {
      if (!profile) {
        throw new ProfileNotFoundError();
      }
      const parsed = PathRecalculateSchema.parse(req.body ?? {});
      const updated = pathService.recalculatePathForProfile(profile, parsed.expectedRevision);
      if (prefersJson(req)) {
        res.status(200).json({ learningPath: updated });
        return;
      }
      res.redirect(303, '/path?recalculated=1');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
      renderPathView(res, { status, profile, pathView, errorMessage: message });
    }
  });

  router.post('/path/advisor/propose', async (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const submittedAdvisorValues = {
      mode: typeof rawBody.mode === 'string' ? rawBody.mode : 'project_first',
      hoursPerWeek:
        rawBody.hoursPerWeek !== undefined && rawBody.hoursPerWeek !== null ? String(rawBody.hoursPerWeek) : '',
      learnerNote: typeof rawBody.learnerNote === 'string' ? rawBody.learnerNote : ''
    };
    try {
      if (!profile) {
        throw new ProfileNotFoundError();
      }
      const parsed = AdvisorRequestSchema.parse(rawBody);
      const result = await aiAdvisorService.requestAdaptation(profile, parsed);

      if (!result.ok) {
        const failureStatus = mapAdvisorFailureStatus(result.reason);
        const pathView = pathService.getLearningPathForProfile(profile);
        if (prefersJson(req)) {
          res.status(failureStatus).json({
            ok: false,
            reason: result.reason,
            error: result.userMessage,
            learningPath: pathView
          });
          return;
        }
        renderPathView(res, {
          status: failureStatus,
          profile,
          pathView,
          advisorFailureMessage: result.userMessage,
          advisorValues: submittedAdvisorValues
        });
        return;
      }

      if (prefersJson(req)) {
        res.status(200).json({ ok: true, preview: result.preview });
        return;
      }
      res.redirect(303, '/path?proposal=ready');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
      renderPathView(res, {
        status,
        profile,
        pathView,
        errorMessage: message,
        advisorValues: submittedAdvisorValues
      });
    }
  });

  router.post('/path/advisor/apply', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    try {
      if (!profile) {
        throw new ProfileNotFoundError();
      }
      const parsed = ProposalActionSchema.parse(req.body ?? {});
      const updated = aiAdvisorService.applyProposal(
        profile,
        parsed.proposalId,
        parsed.proposalDigest,
        parsed.expectedRevision
      );
      if (prefersJson(req)) {
        res.status(200).json({ learningPath: updated });
        return;
      }
      res.redirect(303, '/path?proposal=applied');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
      renderPathView(res, { status, profile, pathView, errorMessage: message });
    }
  });

  router.post('/path/advisor/dismiss', (req, res) => {
    const sessionToken = getSessionToken(req);
    const profile = sessionToken ? profileService.getProfileBySession(sessionToken) : null;
    try {
      if (!profile) {
        throw new ProfileNotFoundError();
      }
      const parsed = ProposalDismissSchema.parse(req.body ?? {});
      aiAdvisorService.dismissProposal(profile, parsed.proposalId, parsed.proposalDigest);
      if (prefersJson(req)) {
        res.status(200).json({ ok: true });
        return;
      }
      res.redirect(303, '/path?proposal=dismissed');
    } catch (error) {
      const { status, message } = formatErrorMessage(error);
      if (prefersJson(req)) {
        res.status(status).json({ error: message });
        return;
      }
      const pathView = profile ? pathService.getLearningPathForProfile(profile) : null;
      renderPathView(res, { status, profile, pathView, errorMessage: message });
    }
  });

  return router;
}

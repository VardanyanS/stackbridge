import { z } from 'zod';
import type { AdaptationMode, GoalType, ProficiencyLevel, Specialization } from '../domain/types.js';

export const SpecializationSchema = z.enum([
  'ml_engineering',
  'ai_engineering',
  'frontend',
  'backend',
  'fullstack',
  'data_engineering',
  'devops',
  'custom'
]) satisfies z.ZodType<Specialization>;

export const GoalTypeSchema = z.enum(['role', 'project', 'new_stack']) satisfies z.ZodType<GoalType>;

export const ProficiencyLevelSchema = z.coerce
  .number()
  .int()
  .min(1, 'Proficiency level must be between 1 and 4')
  .max(4, 'Proficiency level must be between 1 and 4')
  .transform((v) => v as ProficiencyLevel);

export const ExistingSkillInputSchema = z.object({
  skillId: z.string().trim().min(1, 'Skill ID is required').max(64),
  level: ProficiencyLevelSchema,
  yearsExperience: z.coerce.number().min(0).max(50).default(0)
});

export const TargetCompetencyInputSchema = z.object({
  skillId: z.string().trim().min(1, 'Skill ID is required').max(64),
  targetLevel: ProficiencyLevelSchema,
  source: z.enum(['preset', 'custom']).default('custom'),
  rationale: z.string().trim().max(300).default('')
});

export const ProfileUpsertSchema = z.object({
  displayLabel: z
    .string()
    .trim()
    .min(2, 'Display label must be at least 2 characters (use a synthetic alias, not PII)')
    .max(60, 'Display label must be 60 characters or fewer'),
  specialization: SpecializationSchema,
  experienceYears: z.coerce.number().int().min(0, 'Experience years cannot be negative').max(60),
  experienceSummary: z.string().trim().max(400).default(''),
  goalType: GoalTypeSchema,
  goalPresetId: z.string().trim().max(80).nullable().optional(),
  goalDescription: z
    .string()
    .trim()
    .min(3, 'Goal description must be at least 3 characters')
    .max(400, 'Goal description must be 400 characters or fewer'),
  applyPreset: z.boolean().default(true),
  existingSkills: z.array(ExistingSkillInputSchema).max(60).default([]),
  targetCompetencies: z.array(TargetCompetencyInputSchema).max(60).optional()
});

export const TargetSkillAddSchema = z.object({
  skillId: z.string().trim().min(1, 'Select a skill to add').max(64),
  targetLevel: ProficiencyLevelSchema,
  rationale: z.string().trim().max(300).default('')
});

export const TargetSkillUpdateSchema = z.object({
  skillId: z.string().trim().min(1).max(64),
  targetLevel: ProficiencyLevelSchema,
  rationale: z.string().trim().max(300).optional()
});

export const TargetSkillRemoveSchema = z.object({
  skillId: z.string().trim().min(1, 'Skill ID is required').max(64)
});

export const ProfileRecoverSchema = z.object({
  recoveryCode: z
    .string()
    .trim()
    .min(8, 'Enter a valid recovery code')
    .max(40)
});

export const StepActionSchema = z.object({
  stepKey: z.string().trim().min(1, 'Step identifier is required').max(80),
  expectedRevision: z.coerce
    .number()
    .int()
    .positive('Path revision must be a positive integer')
});

export const PathRecalculateSchema = z.object({
  expectedRevision: z.coerce.number().int().positive().optional()
});

export const AdaptationModeSchema = z.enum([
  'project_first',
  'background_tailored',
  'reprioritize_eligible',
  'time_bounded'
]) satisfies z.ZodType<AdaptationMode>;

export const AdvisorRequestSchema = z.object({
  mode: AdaptationModeSchema,
  hoursPerWeek: z.preprocess(
    (val) => (val === '' || val === undefined || val === null ? null : val),
    z.coerce.number().int().min(1, 'Weekly hours must be at least 1').max(40, 'Weekly hours must be 40 or fewer').nullable()
  ),
  learnerNote: z.string().trim().max(240, 'Preference note must be 240 characters or fewer').default('')
});

export const ProposalActionSchema = z.object({
  proposalId: z.string().trim().min(1, 'Proposal ID is required').max(80),
  proposalDigest: z.string().trim().min(16, 'Proposal integrity token is required').max(128),
  expectedRevision: z.coerce.number().int().positive('Path revision must be a positive integer')
});

export const ProposalDismissSchema = z.object({
  proposalId: z.string().trim().min(1, 'Proposal ID is required').max(80),
  proposalDigest: z.string().trim().min(16, 'Proposal integrity token is required').max(128)
});

export type ProfileUpsertInput = z.infer<typeof ProfileUpsertSchema>;
export type TargetSkillAddInput = z.infer<typeof TargetSkillAddSchema>;
export type TargetSkillUpdateInput = z.infer<typeof TargetSkillUpdateSchema>;
export type StepActionInput = z.infer<typeof StepActionSchema>;
export type AdvisorRequestInput = z.infer<typeof AdvisorRequestSchema>;

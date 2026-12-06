export const SPECIALIZATION_LIST = [
  { id: 'ml_engineering', label: 'Machine Learning Engineering' },
  { id: 'ai_engineering', label: 'AI Engineering' },
  { id: 'frontend', label: 'Frontend Development' },
  { id: 'backend', label: 'Backend Development' },
  { id: 'fullstack', label: 'Full-Stack Development' },
  { id: 'data_engineering', label: 'Data Engineering' },
  { id: 'devops', label: 'DevOps Engineering' },
  { id: 'custom', label: 'Custom Specialization' }
] as const;

export type Specialization = (typeof SPECIALIZATION_LIST)[number]['id'];

export const GOAL_TYPE_LIST = [
  { id: 'role', label: 'Role' },
  { id: 'project', label: 'Project' },
  { id: 'new_stack', label: 'New Stack' }
] as const;

export type GoalType = (typeof GOAL_TYPE_LIST)[number]['id'];

export const PROFICIENCY_LEVELS = [
  { level: 1, label: 'Awareness' },
  { level: 2, label: 'Working' },
  { level: 3, label: 'Proficient' },
  { level: 4, label: 'Advanced' }
] as const;

export type ProficiencyLevel = 1 | 2 | 3 | 4;

export type SkillOrigin = 'official' | 'application_extension';

export interface RawOfficialSkill {
  id: number;
  name: string;
  parent_id: number | null;
}

export interface SkillNode {
  id: string;
  officialId: number | null;
  name: string;
  parentId: string | null;
  origin: SkillOrigin;
  taxonomyPath: string[];
  note?: string;
}

export interface SkillCatalog {
  skills: SkillNode[];
  byId: ReadonlyMap<string, SkillNode>;
  officialCount: number;
  extensionCount: number;
}

export interface PrerequisiteRequirement {
  skillId: string;
  minLevel: ProficiencyLevel;
}

export interface PresetCompetencySpec {
  skillId: string;
  targetLevel: ProficiencyLevel;
  rationale: string;
}

export interface GoalPreset {
  id: string;
  title: string;
  specialization: Specialization;
  goalType: GoalType;
  summary: string;
  competencies: PresetCompetencySpec[];
}

export interface ExistingSkillEntry {
  skillId: string;
  level: ProficiencyLevel;
  yearsExperience: number;
  selfReported: true;
}

export interface TargetCompetencyEntry {
  skillId: string;
  targetLevel: ProficiencyLevel;
  source: 'preset' | 'custom';
  rationale: string;
}

export interface DeveloperProfile {
  id: string;
  recoveryCode: string;
  displayLabel: string;
  specialization: Specialization;
  experienceYears: number;
  experienceSummary: string;
  goalType: GoalType;
  goalPresetId: string | null;
  goalDescription: string;
  existingSkills: ExistingSkillEntry[];
  targetCompetencies: TargetCompetencyEntry[];
  createdAt: string;
  updatedAt: string;
}

export type GapStatus = 'missing' | 'insufficient' | 'satisfied';

export interface UnmetPrerequisite {
  skillId: string;
  skillName: string;
  requiredLevel: ProficiencyLevel;
  currentLevel: number;
}

export interface GapItem {
  skillId: string;
  officialId: number | null;
  skillName: string;
  origin: SkillOrigin;
  taxonomyPath: string[];
  status: GapStatus;
  currentLevel: number;
  currentLevelLabel: string;
  targetLevel: ProficiencyLevel;
  targetLevelLabel: string;
  levelDelta: number;
  source: 'preset' | 'custom';
  unmetPrerequisites: UnmetPrerequisite[];
  explanation: string;
}

export interface GapSummary {
  totalTargets: number;
  missingCount: number;
  insufficientCount: number;
  satisfiedCount: number;
  readinessPercent: number;
}

export interface GapAnalysisResult {
  profileId: string;
  specialization: Specialization;
  goalType: GoalType;
  goalPresetId: string | null;
  goalDescription: string;
  generatedAt: string;
  summary: GapSummary;
  items: GapItem[];
  missing: GapItem[];
  insufficient: GapItem[];
  satisfied: GapItem[];
}

export type PrerequisiteMap = Readonly<Record<string, readonly PrerequisiteRequirement[]>>;

export interface LearningResource {
  title: string;
  url: string;
  source: 'official_docs';
}

export type StepInclusionReason = 'target' | 'prerequisite' | 'target_and_prerequisite';

export type LearningStepState = 'completed' | 'available' | 'blocked';

export interface StepPrerequisiteRef {
  skillId: string;
  skillName: string;
  requiredLevel: ProficiencyLevel;
}

export interface LearningStepSpec {
  stepKey: string;
  requirementHash: string;
  order: number;
  skillId: string;
  officialId: number | null;
  skillName: string;
  origin: SkillOrigin;
  title: string;
  learningObjective: string;
  currentLevel: number;
  currentLevelLabel: string;
  targetLevel: ProficiencyLevel;
  targetLevelLabel: string;
  prerequisites: StepPrerequisiteRef[];
  inclusionReason: StepInclusionReason;
  whyNeeded: string;
  practicalTask: string;
  completionCondition: string;
  estimatedEffort: string;
  resource: LearningResource | null;
  aiTailored?: boolean;
}

export type LearningPathStatus = 'active' | 'goal_satisfied' | 'no_targets';

export const ADAPTATION_MODE_LIST = [
  {
    id: 'project_first',
    label: 'Project-first learning',
    description: 'Orient practical tasks around building an end-to-end project aligned with your goal.'
  },
  {
    id: 'background_tailored',
    label: 'Tailor to background',
    description: 'Frame exercises and explanations around your existing experience and stack.'
  },
  {
    id: 'reprioritize_eligible',
    label: 'Prioritize eligible steps',
    description: 'Re-order eligible steps within prerequisite constraints to maximize early momentum.'
  },
  {
    id: 'time_bounded',
    label: 'Adapt to weekly study time',
    description: 'Scope tasks and pacing to match your available weekly study hours.'
  }
] as const;

export type AdaptationMode = (typeof ADAPTATION_MODE_LIST)[number]['id'];

export function getAdaptationModeLabel(mode: AdaptationMode): string {
  return ADAPTATION_MODE_LIST.find((m) => m.id === mode)?.label ?? mode;
}

export interface AppliedAiMetadata {
  proposalId: string;
  mode: AdaptationMode;
  modelUsed: string;
  summary: string;
  sequencingRationale: string;
  appliedAt: string;
}

export interface LearningPathPlan {
  profileId: string;
  specialization: Specialization;
  goalType: GoalType;
  goalPresetId: string | null;
  goalDescription: string;
  status: LearningPathStatus;
  generatedAt: string;
  aiAdaptation?: AppliedAiMetadata | null;
  steps: LearningStepSpec[];
}

export interface PathRevisionDiff {
  revision: number;
  previousRevision: number | null;
  addedSteps: Array<{ stepKey: string; skillName: string; targetLevel: ProficiencyLevel }>;
  removedSteps: Array<{ stepKey: string; skillName: string; targetLevel: ProficiencyLevel }>;
  materiallyChangedSteps: Array<{
    skillId: string;
    skillName: string;
    previousStepKey: string;
    newStepKey: string;
  }>;
  reorderedSteps: Array<{ stepKey: string; skillName: string; fromOrder: number; toOrder: number }>;
  preservedCompletedCount: number;
  summary: string;
}

export interface StepPrerequisiteStatus {
  skillId: string;
  skillName: string;
  requiredLevel: ProficiencyLevel;
  status: 'completed' | 'pending';
}

export interface LearningStepView extends LearningStepSpec {
  state: LearningStepState;
  stage: number;
  blockedBy: Array<{ stepKey: string; skillId: string; skillName: string }>;
  unlocks: Array<{ stepKey: string; skillId: string; skillName: string }>;
  prerequisiteStatuses: StepPrerequisiteStatus[];
  isNextRecommended: boolean;
  completedAt: string | null;
  selfReported: true;
}

export interface LearningPathProgressSummary {
  totalSteps: number;
  completedSteps: number;
  availableSteps: number;
  blockedSteps: number;
  completionPercent: number;
  stageCount: number;
}

export interface HistoricalStepCompletion {
  stepKey: string;
  skillId: string;
  skillName: string;
  targetLevel: ProficiencyLevel;
  stepTitle: string;
  completionCondition: string;
  completedAt: string | null;
  reason: 'removed_or_satisfied' | 'requirement_changed';
}

export interface LearningPathView {
  profileId: string;
  revision: number;
  specialization: Specialization;
  goalType: GoalType;
  goalPresetId: string | null;
  goalDescription: string;
  status: LearningPathStatus;
  generatedAt: string;
  updatedAt: string;
  aiAdaptation: AppliedAiMetadata | null;
  progress: LearningPathProgressSummary;
  nextRecommendedStep: LearningStepView | null;
  steps: LearningStepView[];
  lastChange: PathRevisionDiff;
  historicalCompletions: HistoricalStepCompletion[];
}

export function getSpecializationLabel(spec: Specialization): string {
  return SPECIALIZATION_LIST.find((item) => item.id === spec)?.label ?? spec;
}

export function getProficiencyLabel(level: number, includeSelfReported = false): string {
  if (level <= 0) {
    return 'Not reported';
  }
  const found = PROFICIENCY_LEVELS.find((entry) => entry.level === level);
  const base = found ? `${found.label} (${level}/4)` : `Level ${level}/4`;
  return includeSelfReported ? `${base} — self-reported` : base;
}

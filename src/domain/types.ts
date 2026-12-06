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

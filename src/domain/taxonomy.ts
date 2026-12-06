import fs from 'node:fs';
import { z } from 'zod';
import type { RawOfficialSkill, SkillCatalog, SkillNode } from './types.js';

export class TaxonomyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaxonomyValidationError';
  }
}

const RawSkillSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1),
  parent_id: z.number().int().positive().nullable()
});

const RawSkillArraySchema = z.array(RawSkillSchema).min(1);

export interface AppExtensionSpec {
  id: `ext:${string}`;
  name: string;
  note: string;
}

/**
 * Compact application-defined skill extensions for capabilities missing from skills.json.
 * Never assigned fake numeric official taxonomy IDs.
 */
export const APPLICATION_SKILL_EXTENSIONS: readonly AppExtensionSpec[] = [
  {
    id: 'ext:model-evaluation',
    name: 'Model Evaluation & Experiment Tracking',
    note: 'Application-defined extension covering offline metrics, validation splits, and drift checks.'
  },
  {
    id: 'ext:llm-evaluation',
    name: 'LLM Evaluation & Guardrails',
    note: 'Application-defined extension covering prompt regression tests, groundedness evals, and schema validation.'
  },
  {
    id: 'ext:web-accessibility',
    name: 'Web Accessibility (WCAG)',
    note: 'Application-defined extension covering semantic HTML, keyboard navigation, and ARIA compliance.'
  },
  {
    id: 'ext:etl-orchestration',
    name: 'ETL Pipeline Orchestration',
    note: 'Application-defined extension covering scheduled data workflows, retries, and idempotent backfills.'
  }
] as const;

export function buildTaxonomyCatalog(rawData: unknown, includeExtensions = true): SkillCatalog {
  const parsed = RawSkillArraySchema.safeParse(rawData);
  if (!parsed.success) {
    throw new TaxonomyValidationError(`Invalid skills.json schema: ${parsed.error.issues[0]?.message ?? 'unknown error'}`);
  }

  const rawSkills: RawOfficialSkill[] = parsed.data;
  const rawById = new Map<number, RawOfficialSkill>();

  for (const skill of rawSkills) {
    if (rawById.has(skill.id)) {
      throw new TaxonomyValidationError(`Duplicate official skill ID detected: ${skill.id}`);
    }
    rawById.set(skill.id, skill);
  }

  for (const skill of rawSkills) {
    if (skill.parent_id !== null && !rawById.has(skill.parent_id)) {
      throw new TaxonomyValidationError(
        `Official skill ${skill.id} (${skill.name}) references missing parent_id ${skill.parent_id}`
      );
    }
  }

  // 3-color cycle detection on parent_id relationships
  const state = new Map<number, 'visiting' | 'visited'>();
  const pathCache = new Map<number, string[]>();

  const computePath = (id: number): string[] => {
    const cached = pathCache.get(id);
    if (cached) {
      return cached;
    }

    const currentState = state.get(id);
    if (currentState === 'visiting') {
      throw new TaxonomyValidationError(`Taxonomy cycle detected involving skill ID ${id}`);
    }

    state.set(id, 'visiting');
    const skill = rawById.get(id)!;
    const path = skill.parent_id === null ? [skill.name] : [...computePath(skill.parent_id), skill.name];
    state.set(id, 'visited');
    pathCache.set(id, path);
    return path;
  };

  const nodes: SkillNode[] = [];
  for (const skill of rawSkills) {
    const taxonomyPath = computePath(skill.id);
    nodes.push({
      id: String(skill.id),
      officialId: skill.id,
      name: skill.name,
      parentId: skill.parent_id === null ? null : String(skill.parent_id),
      origin: 'official',
      taxonomyPath
    });
  }

  let extensionCount = 0;
  if (includeExtensions) {
    for (const ext of APPLICATION_SKILL_EXTENSIONS) {
      nodes.push({
        id: ext.id,
        officialId: null,
        name: ext.name,
        parentId: null,
        origin: 'application_extension',
        taxonomyPath: ['Application Extension', ext.name],
        note: ext.note
      });
      extensionCount += 1;
    }
  }

  nodes.sort((a, b) => a.name.localeCompare(b.name));
  const byId = new Map<string, SkillNode>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }

  return {
    skills: nodes,
    byId,
    officialCount: rawSkills.length,
    extensionCount
  };
}

export function loadTaxonomyFromFile(skillsPath: string, includeExtensions = true): SkillCatalog {
  const rawContent = fs.readFileSync(skillsPath, 'utf-8');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawContent);
  } catch (error) {
    throw new TaxonomyValidationError(
      `Failed to parse JSON in ${skillsPath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return buildTaxonomyCatalog(parsedJson, includeExtensions);
}

export function searchSkills(catalog: SkillCatalog, query: string, limit = 25): SkillNode[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return catalog.skills.slice(0, limit);
  }

  const startsWithMatches: SkillNode[] = [];
  const containsMatches: SkillNode[] = [];

  for (const skill of catalog.skills) {
    const nameLower = skill.name.toLowerCase();
    const idMatch = skill.id.toLowerCase() === normalized || String(skill.officialId ?? '') === normalized;
    const pathMatch = skill.taxonomyPath.some((segment) => segment.toLowerCase().includes(normalized));

    if (idMatch || nameLower.startsWith(normalized)) {
      startsWithMatches.push(skill);
    } else if (nameLower.includes(normalized) || pathMatch) {
      containsMatches.push(skill);
    }
  }

  return [...startsWithMatches, ...containsMatches].slice(0, limit);
}

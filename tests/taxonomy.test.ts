import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GOAL_PRESETS, validatePresetsCatalog } from '../src/domain/presets.js';
import {
  TaxonomyValidationError,
  buildTaxonomyCatalog,
  loadTaxonomyFromFile,
  searchSkills
} from '../src/domain/taxonomy.js';

const OFFICIAL_SKILLS_PATH = path.resolve(process.cwd(), 'skills.json');

describe('Official taxonomy & skill extensions', () => {
  it('loads and validates official skills.json without modifying official IDs or hierarchy', () => {
    const catalog = loadTaxonomyFromFile(OFFICIAL_SKILLS_PATH, true);

    expect(catalog.officialCount).toBe(100);
    expect(catalog.extensionCount).toBe(4);

    const sql = catalog.byId.get('92');
    const postgres = catalog.byId.get('14');
    const ts = catalog.byId.get('26');

    expect(sql).toMatchObject({
      id: '92',
      officialId: 92,
      name: 'SQL',
      parentId: null,
      origin: 'official',
      taxonomyPath: ['SQL']
    });
    expect(postgres).toMatchObject({
      id: '14',
      officialId: 14,
      name: 'PostgreSQL',
      parentId: '92',
      origin: 'official',
      taxonomyPath: ['SQL', 'PostgreSQL']
    });
    expect(ts).toMatchObject({
      id: '26',
      officialId: 26,
      name: 'TypeScript',
      parentId: '7',
      origin: 'official',
      taxonomyPath: ['JavaScript', 'TypeScript']
    });
  });

  it('distinguishes application-defined extensions without inventing official numeric IDs', () => {
    const catalog = loadTaxonomyFromFile(OFFICIAL_SKILLS_PATH, true);
    const ext = catalog.byId.get('ext:llm-evaluation');

    expect(ext).toBeDefined();
    expect(ext?.origin).toBe('application_extension');
    expect(ext?.officialId).toBeNull();
  });

  it('validates all curated goal presets against the loaded catalog', () => {
    const catalog = loadTaxonomyFromFile(OFFICIAL_SKILLS_PATH, true);
    expect(() => validatePresetsCatalog(catalog)).not.toThrow();
    expect(GOAL_PRESETS.length).toBeGreaterThanOrEqual(7);
  });

  it('rejects duplicate official skill IDs', () => {
    expect(() =>
      buildTaxonomyCatalog(
        [
          { id: 1, name: 'PHP', parent_id: null },
          { id: 1, name: 'Duplicate PHP', parent_id: null }
        ],
        false
      )
    ).toThrowError(TaxonomyValidationError);
  });

  it('rejects missing parent_id references', () => {
    expect(() =>
      buildTaxonomyCatalog([{ id: 14, name: 'PostgreSQL', parent_id: 999 }], false)
    ).toThrowError(TaxonomyValidationError);
  });

  it('rejects cycles in parent_id relationships', () => {
    expect(() =>
      buildTaxonomyCatalog(
        [
          { id: 1, name: 'A', parent_id: 2 },
          { id: 2, name: 'B', parent_id: 1 }
        ],
        false
      )
    ).toThrowError(TaxonomyValidationError);

    expect(() =>
      buildTaxonomyCatalog([{ id: 1, name: 'Self', parent_id: 1 }], false)
    ).toThrowError(TaxonomyValidationError);
  });

  it('searches skills by name, ID, and taxonomy path', () => {
    const catalog = loadTaxonomyFromFile(OFFICIAL_SKILLS_PATH, true);
    expect(searchSkills(catalog, 'TypeScript')[0]?.id).toBe('26');
    expect(searchSkills(catalog, '14')[0]?.name).toBe('PostgreSQL');
    expect(searchSkills(catalog, 'Evaluation').some((s) => s.id === 'ext:llm-evaluation')).toBe(true);
  });
});

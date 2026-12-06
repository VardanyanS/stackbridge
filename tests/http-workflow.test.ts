import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { Express } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/sqlite.js';
import { loadTaxonomyFromFile } from '../src/domain/taxonomy.js';
import { createApp } from '../src/web/app.js';

const catalog = loadTaxonomyFromFile(path.resolve(process.cwd(), 'skills.json'), true);
const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stackbridge-http-'));
  tempDirs.push(dir);
  return path.join(dir, 'http-test.db');
}

interface InjectedResponse {
  status: number;
  headers: http.OutgoingHttpHeaders;
  text: string;
}

async function dispatch(
  app: Express,
  method: string,
  urlPath: string,
  options: { headers?: Record<string, string>; body?: string } = {}
): Promise<InjectedResponse> {
  return new Promise<InjectedResponse>((resolve, reject) => {
    const reqSocket = new PassThrough() as unknown as http.IncomingMessage['socket'];
    const req = new http.IncomingMessage(reqSocket);
    req.method = method.toUpperCase();
    req.url = urlPath;

    const normalizedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(options.headers ?? {})) {
      normalizedHeaders[k.toLowerCase()] = v;
    }

    const bodyBuf = options.body ? Buffer.from(options.body, 'utf-8') : Buffer.alloc(0);
    if (bodyBuf.length > 0 && !normalizedHeaders['content-length']) {
      normalizedHeaders['content-length'] = String(bodyBuf.length);
    }
    req.headers = normalizedHeaders;

    const res = new http.ServerResponse(req);
    const chunks: Buffer[] = [];
    const resSocket = new PassThrough();
    resSocket.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.assignSocket(resSocket as unknown as http.IncomingMessage['socket']);

    res.on('finish', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      const headerEnd = raw.indexOf('\r\n\r\n');
      const bodyText = headerEnd >= 0 ? raw.slice(headerEnd + 4) : raw;
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        text: bodyText
      });
    });

    res.on('error', reject);

    app(req, res);

    if (bodyBuf.length > 0) {
      req.push(bodyBuf);
    }
    req.push(null);
  });
}

function extractSessionCookie(headers: http.OutgoingHttpHeaders): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  for (const item of list) {
    const match = item.match(/sb_session=([^;]+)/);
    if (match) {
      return `sb_session=${match[1]}`;
    }
  }
  return '';
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('HTTP workflow, validation, isolation, and restart persistence', () => {
  it('supports profile creation, gap editing, validation errors, isolation, and recovery', async () => {
    const dbPath = createTempDbPath();
    const db1 = openDatabase(dbPath);
    const app1 = createApp({ db: db1, catalog });

    try {
      const healthRes = await dispatch(app1, 'GET', '/health');
      expect(healthRes.status).toBe(200);
      const healthJson = JSON.parse(healthRes.text) as { status: string; officialSkills: number };
      expect(healthJson.status).toBe('ok');
      expect(healthJson.officialSkills).toBe(100);

      const searchRes = await dispatch(app1, 'GET', '/api/skills/search?q=Docker');
      expect(searchRes.status).toBe(200);
      const searchJson = JSON.parse(searchRes.text) as { skills: Array<{ id: string; name: string }> };
      expect(searchJson.skills.some((s) => s.id === '13' && s.name === 'Docker')).toBe(true);

      // User A creates a Backend Engineer profile via form POST
      const formBody = new URLSearchParams();
      formBody.append('displayLabel', 'DevOps To Backend');
      formBody.append('specialization', 'backend');
      formBody.append('experienceYears', '3');
      formBody.append('experienceSummary', 'Platform scripting and containers');
      formBody.append('goalType', 'new_stack');
      formBody.append('goalPresetId', 'backend-ts-new-stack');
      formBody.append('applyPreset', 'true');
      formBody.append('goalDescription', 'Transition into TypeScript (Node.js) backend development');
      formBody.append('existingSkillId', '26'); // TypeScript level 2 (target 3 -> insufficient)
      formBody.append('existingSkillLevel', '2');
      formBody.append('existingSkillYears', '1');
      formBody.append('existingSkillId', '277'); // SQLite level 3 (target 2 -> satisfied)
      formBody.append('existingSkillLevel', '3');
      formBody.append('existingSkillYears', '2');

      const createRes = await dispatch(app1, 'POST', '/profile', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: formBody.toString()
      });
      expect(createRes.status).toBe(303);
      expect(createRes.headers.location).toBe('/profile?saved=1');

      const userACookie = extractSessionCookie(createRes.headers);
      expect(userACookie).toMatch(/^sb_session=[a-f0-9]{48}$/);

      // User B without User A's cookie is isolated
      const isolatedJsonRes = await dispatch(app1, 'GET', '/gap', {
        headers: { accept: 'application/json' }
      });
      expect(isolatedJsonRes.status).toBe(404);

      const isolatedHtmlRes = await dispatch(app1, 'GET', '/gap');
      expect(isolatedHtmlRes.status).toBe(200);
      expect(isolatedHtmlRes.text).toContain('No Active Profile in This Session');

      // User A adds Docker (#13) as a custom target skill
      const addTargetRes = await dispatch(app1, 'POST', '/gap/targets/add', {
        headers: {
          cookie: userACookie,
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          skillId: '13',
          targetLevel: '3',
          rationale: 'Required for local service containers'
        }).toString()
      });
      expect(addTargetRes.status).toBe(303);

      // User A removes Express.js (#49)
      const removeTargetRes = await dispatch(app1, 'POST', '/gap/targets/remove', {
        headers: {
          cookie: userACookie,
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({ skillId: '49' }).toString()
      });
      expect(removeTargetRes.status).toBe(303);

      // Invalid requests return 400
      const invalidSkillRes = await dispatch(app1, 'POST', '/gap/targets/add', {
        headers: {
          cookie: userACookie,
          accept: 'application/json',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ skillId: '999999', targetLevel: 3 })
      });
      expect(invalidSkillRes.status).toBe(400);

      const invalidProfileRes = await dispatch(app1, 'POST', '/profile', {
        headers: {
          cookie: userACookie,
          accept: 'application/json',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          displayLabel: 'X',
          specialization: 'not_a_real_spec',
          experienceYears: -5,
          goalType: 'role',
          goalDescription: 'ok'
        })
      });
      expect(invalidProfileRes.status).toBe(400);

      // Verify rendered HTML pages for User A
      const profileHtmlRes = await dispatch(app1, 'GET', '/profile', {
        headers: { cookie: userACookie }
      });
      expect(profileHtmlRes.status).toBe(200);
      expect(profileHtmlRes.text).toContain('DevOps To Backend');
      expect(profileHtmlRes.text).toContain('self-reported');

      const gapHtmlRes = await dispatch(app1, 'GET', '/gap', {
        headers: { cookie: userACookie }
      });
      expect(gapHtmlRes.status).toBe(200);
      expect(gapHtmlRes.text).toContain('Docker');
      expect(gapHtmlRes.text).toContain('Needs Improvement');
      expect(gapHtmlRes.text).toContain('Satisfied');
    } finally {
      db1.close();
    }
  });

  it('recovers full profile and edited gap state across application restarts with the same session cookie', async () => {
    const dbPath = createTempDbPath();
    let savedCookie = '';

    const db1 = openDatabase(dbPath);
    const app1 = createApp({ db: db1, catalog });
    try {
      const res = await dispatch(app1, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'ML Restart Check',
          specialization: 'ml_engineering',
          experienceYears: 5,
          experienceSummary: 'Data pipelines',
          goalType: 'role',
          goalPresetId: 'ml-engineer-role',
          goalDescription: 'Move into ML Engineering',
          applyPreset: true,
          existingSkills: [{ skillId: '75', level: 3, yearsExperience: 4 }]
        })
      });
      expect(res.status).toBe(200);
      savedCookie = extractSessionCookie(res.headers);
      expect(savedCookie).toBeTruthy();
    } finally {
      db1.close();
    }

    const db2 = openDatabase(dbPath);
    const app2 = createApp({ db: db2, catalog });
    try {
      const gapRes = await dispatch(app2, 'GET', '/gap', {
        headers: { cookie: savedCookie, accept: 'application/json' }
      });
      expect(gapRes.status).toBe(200);
      const gapJson = JSON.parse(gapRes.text) as {
        analysis: { specialization: string; summary: { satisfiedCount: number; missingCount: number } };
      };
      expect(gapJson.analysis.specialization).toBe('ml_engineering');
      expect(gapJson.analysis.summary.satisfiedCount).toBe(1);
      expect(gapJson.analysis.summary.missingCount).toBeGreaterThan(0);
    } finally {
      db2.close();
    }
  });

  it('B1-F01: rotates session token on recovery without colliding with active Profile A or leaking tokens', async () => {
    const db = openDatabase(':memory:');
    const app = createApp({ db, catalog });

    try {
      // Create Profile A
      const resA = await dispatch(app, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'Owner Alpha',
          specialization: 'backend',
          experienceYears: 4,
          experienceSummary: 'APIs',
          goalType: 'role',
          goalPresetId: 'backend-engineer-role',
          goalDescription: 'Backend role',
          applyPreset: true,
          existingSkills: [{ skillId: '33', level: 3, yearsExperience: 3 }]
        })
      });
      expect(resA.status).toBe(200);
      const cookieA = extractSessionCookie(resA.headers);
      expect(cookieA).toBeTruthy();

      // JSON response must not expose recoveryCode or sessionToken
      const jsonA = JSON.parse(resA.text) as { profile: Record<string, unknown> };
      expect(jsonA.profile.recoveryCode).toBeUndefined();
      expect(jsonA.profile.sessionToken).toBeUndefined();

      // Create Profile B
      const resB = await dispatch(app, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'Owner Beta',
          specialization: 'devops',
          experienceYears: 3,
          experienceSummary: 'Infra',
          goalType: 'role',
          goalPresetId: 'devops-engineer-role',
          goalDescription: 'DevOps role',
          applyPreset: true,
          existingSkills: [{ skillId: '13', level: 3, yearsExperience: 2 }]
        })
      });
      expect(resB.status).toBe(200);
      const cookieB = extractSessionCookie(resB.headers);
      expect(cookieB).toBeTruthy();
      expect(cookieB).not.toBe(cookieA);

      // Read Profile B's recovery code from its own HTML /profile view
      const htmlB = await dispatch(app, 'GET', '/profile', { headers: { cookie: cookieB } });
      const recoveryMatch = htmlB.text.match(/SB-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}/);
      expect(recoveryMatch).not.toBeNull();
      const recoveryCodeB = recoveryMatch![0];

      // Invalid recovery code from Session A must not set a cookie or alter Profile A
      const badRecover = await dispatch(app, 'POST', '/profile/recover', {
        headers: { cookie: cookieA, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ recoveryCode: 'SB-0000-0000-0000-0000' })
      });
      expect(badRecover.status).toBe(404);
      expect(extractSessionCookie(badRecover.headers)).toBe('');
      const checkAAfterBad = await dispatch(app, 'GET', '/profile', {
        headers: { cookie: cookieA, accept: 'application/json' }
      });
      expect(checkAAfterBad.status).toBe(200);
      expect(JSON.parse(checkAAfterBad.text).profile.displayLabel).toBe('Owner Alpha');

      // Session A recovers Profile B -> succeeds, rotates token, leaves Profile A intact
      const recoverRes = await dispatch(app, 'POST', '/profile/recover', {
        headers: { cookie: cookieA, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ recoveryCode: recoveryCodeB })
      });
      expect(recoverRes.status).toBe(200);
      const recoverJson = JSON.parse(recoverRes.text) as { profile: Record<string, unknown> };
      expect(recoverJson.profile.displayLabel).toBe('Owner Beta');
      expect(recoverJson.profile.recoveryCode).toBeUndefined();
      expect(recoverJson.profile.sessionToken).toBeUndefined();

      const rotatedCookieB = extractSessionCookie(recoverRes.headers);
      expect(rotatedCookieB).toMatch(/^sb_session=[a-f0-9]{48}$/);
      expect(rotatedCookieB).not.toBe(cookieA);
      expect(rotatedCookieB).not.toBe(cookieB);

      // Old cookie B is invalidated
      const oldBCheck = await dispatch(app, 'GET', '/profile', {
        headers: { cookie: cookieB, accept: 'application/json' }
      });
      expect(oldBCheck.status).toBe(404);

      // Profile A remains completely preserved under cookie A
      const preservedACheck = await dispatch(app, 'GET', '/profile', {
        headers: { cookie: cookieA, accept: 'application/json' }
      });
      expect(preservedACheck.status).toBe(200);
      expect(JSON.parse(preservedACheck.text).profile.displayLabel).toBe('Owner Alpha');
    } finally {
      db.close();
    }
  });

  it('B1-F02: rejects malformed non-array existingSkills in JSON without clearing saved skills', async () => {
    const db = openDatabase(':memory:');
    const app = createApp({ db, catalog });

    try {
      const createRes = await dispatch(app, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'JSON Guard User',
          specialization: 'backend',
          experienceYears: 3,
          experienceSummary: 'Node services',
          goalType: 'role',
          goalPresetId: 'backend-engineer-role',
          goalDescription: 'Backend role',
          applyPreset: true,
          existingSkills: [{ skillId: '26', level: 3, yearsExperience: 2 }]
        })
      });
      expect(createRes.status).toBe(200);
      const cookie = extractSessionCookie(createRes.headers);

      for (const badSkills of ['TypeScript', 42, null, { skillId: '26' }]) {
        const badRes = await dispatch(app, 'POST', '/profile', {
          headers: { cookie, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            displayLabel: 'JSON Guard User',
            specialization: 'backend',
            experienceYears: 3,
            experienceSummary: 'Node services',
            goalType: 'role',
            goalPresetId: 'backend-engineer-role',
            goalDescription: 'Backend role',
            applyPreset: true,
            existingSkills: badSkills
          })
        });
        expect(badRes.status).toBe(400);
      }

      // Persisted skills remain intact
      const verifyRes = await dispatch(app, 'GET', '/profile', {
        headers: { cookie, accept: 'application/json' }
      });
      expect(verifyRes.status).toBe(200);
      const verifyJson = JSON.parse(verifyRes.text) as {
        profile: { existingSkills: Array<{ skillId: string; level: number }> };
      };
      expect(verifyJson.profile.existingSkills).toHaveLength(1);
      expect(verifyJson.profile.existingSkills[0]?.skillId).toBe('26');
    } finally {
      db.close();
    }
  });

  it('B1-F03 & B1-F04: renders custom preset placeholder on /gap and preserves safe form inputs on validation error', async () => {
    const db = openDatabase(':memory:');
    const app = createApp({ db, catalog });

    try {
      // B1-F04: validation error preserves non-sensitive submitted inputs
      const badForm = new URLSearchParams();
      badForm.append('displayLabel', 'Preserved Alias');
      badForm.append('specialization', 'data_engineering');
      badForm.append('experienceYears', '-3');
      badForm.append('experienceSummary', 'Built ETL pipelines');
      badForm.append('goalType', 'project');
      badForm.append('goalDescription', 'Build a streaming data pipeline');
      badForm.append('existingSkillId', '92');
      badForm.append('existingSkillLevel', '3');
      badForm.append('existingSkillYears', '2');

      const badHtmlRes = await dispatch(app, 'POST', '/profile', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: badForm.toString()
      });
      expect(badHtmlRes.status).toBe(400);
      expect(badHtmlRes.text).toContain('Preserved Alias');
      expect(badHtmlRes.text).toContain('Built ETL pipelines');
      expect(badHtmlRes.text).toContain('Build a streaming data pipeline');
      expect(badHtmlRes.text).toContain('<option value="data_engineering" selected>');
      expect(badHtmlRes.text).toContain('<option value="92" selected>');

      // B1-F04: failed recovery does not repopulate the submitted recovery code
      const badRecoverHtml = await dispatch(app, 'POST', '/profile/recover', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ recoveryCode: 'SB-SECRET-TEST-9999-AAAA' }).toString()
      });
      expect(badRecoverHtml.status).toBe(404);
      expect(badRecoverHtml.text).not.toContain('SB-SECRET-TEST-9999-AAAA');

      // B1-F03: custom goal on /gap selects custom placeholder, not Machine Learning Engineer
      const customRes = await dispatch(app, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'Custom Goal Builder',
          specialization: 'custom',
          experienceYears: 4,
          experienceSummary: 'Mixed systems',
          goalType: 'project',
          goalPresetId: null,
          goalDescription: 'Custom multi-domain service',
          applyPreset: false,
          existingSkills: [{ skillId: '75', level: 3, yearsExperience: 3 }]
        })
      });
      expect(customRes.status).toBe(200);
      const customCookie = extractSessionCookie(customRes.headers);

      const gapHtml = await dispatch(app, 'GET', '/gap', { headers: { cookie: customCookie } });
      expect(gapHtml.status).toBe(200);
      expect(gapHtml.text).toContain('Custom goal (no preset active)');
      expect(gapHtml.text).toMatch(/<option value="" selected disabled>\s*Custom goal \(no preset active\)/);
      expect(gapHtml.text).not.toContain('<option value="ml-engineer-role" selected>');
    } finally {
      db.close();
    }
  });

  it('M4-M5 HTTP workflow: renders /path, enforces blocking & stale revisions, tracks progress, and survives restarts', async () => {
    const dbPath = createTempDbPath();
    let userCookie = '';
    let sqlStepKey = '';

    const db1 = openDatabase(dbPath);
    const app1 = createApp({ db: db1, catalog });

    try {
      // Create profile targeting PostgreSQL (14) with no existing SQL (92)
      const createRes = await dispatch(app1, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'DB Path Builder',
          specialization: 'backend',
          experienceYears: 2,
          experienceSummary: 'Python scripts',
          goalType: 'project',
          goalPresetId: null,
          goalDescription: 'Build relational backend service',
          applyPreset: false,
          existingSkills: [],
          targetCompetencies: [{ skillId: '14', targetLevel: 3, source: 'custom', rationale: 'Primary DB' }]
        })
      });
      expect(createRes.status).toBe(200);
      userCookie = extractSessionCookie(createRes.headers);

      // Unauthenticated user cannot see /path
      const anonPathJson = await dispatch(app1, 'GET', '/path', { headers: { accept: 'application/json' } });
      expect(anonPathJson.status).toBe(404);

      const anonPathHtml = await dispatch(app1, 'GET', '/path');
      expect(anonPathHtml.status).toBe(200);
      expect(anonPathHtml.text).toContain('No Active Profile in This Session');

      // User A fetches /path JSON and HTML
      const pathJsonRes = await dispatch(app1, 'GET', '/path', {
        headers: { cookie: userCookie, accept: 'application/json' }
      });
      expect(pathJsonRes.status).toBe(200);
      const pathData = JSON.parse(pathJsonRes.text) as {
        learningPath: {
          revision: number;
          steps: Array<{ stepKey: string; skillId: string; state: string }>;
          nextRecommendedStep: { stepKey: string } | null;
        };
      };
      expect(pathData.learningPath.revision).toBe(1);
      expect(pathData.learningPath.steps.map((s) => s.skillId)).toEqual(['92', '14']);
      sqlStepKey = pathData.learningPath.steps[0]!.stepKey;
      const pgStepKey = pathData.learningPath.steps[1]!.stepKey;
      expect(pathData.learningPath.nextRecommendedStep?.stepKey).toBe(sqlStepKey);

      const pathHtmlRes = await dispatch(app1, 'GET', '/path', { headers: { cookie: userCookie } });
      expect(pathHtmlRes.status).toBe(200);
      expect(pathHtmlRes.text).toContain('Learner-reported progress');
      expect(pathHtmlRes.text).toContain('Required Prerequisite');
      expect(pathHtmlRes.text).toContain('PostgreSQL');

      // Completing blocked PostgreSQL step fails with 409
      const blockedAttempt = await dispatch(app1, 'POST', '/path/steps/complete', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ stepKey: pgStepKey, expectedRevision: 1 })
      });
      expect(blockedAttempt.status).toBe(409);

      // Stale revision fails with 409
      const staleAttempt = await dispatch(app1, 'POST', '/path/steps/complete', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ stepKey: sqlStepKey, expectedRevision: 99 })
      });
      expect(staleAttempt.status).toBe(409);

      // Unknown step key fails with 400
      const unknownStepAttempt = await dispatch(app1, 'POST', '/path/steps/complete', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ stepKey: 'invalid@L2', expectedRevision: 1 })
      });
      expect(unknownStepAttempt.status).toBe(400);

      // Complete SQL step via form POST -> redirects 303
      const completeSqlRes = await dispatch(app1, 'POST', '/path/steps/complete', {
        headers: { cookie: userCookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ stepKey: sqlStepKey, expectedRevision: '1' }).toString()
      });
      expect(completeSqlRes.status).toBe(303);
      expect(completeSqlRes.headers.location).toBe('/path?completed=1');

      // Add Docker (13) on /gap -> triggers revision 2 while preserving SQL completion
      const addDockerRes = await dispatch(app1, 'POST', '/gap/targets/add', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ skillId: '13', targetLevel: 2, rationale: 'Containers' })
      });
      expect(addDockerRes.status).toBe(200);
    } finally {
      db1.close();
    }

    // Restart app against same SQLite DB -> verify revision 2, preserved SQL completion, and Docker addition
    const db2 = openDatabase(dbPath);
    const app2 = createApp({ db: db2, catalog });
    try {
      const reloadedRes = await dispatch(app2, 'GET', '/path', {
        headers: { cookie: userCookie, accept: 'application/json' }
      });
      expect(reloadedRes.status).toBe(200);
      const reloaded = JSON.parse(reloadedRes.text) as {
        learningPath: {
          revision: number;
          progress: { completedSteps: number; totalSteps: number };
          steps: Array<{ stepKey: string; skillId: string; state: string }>;
          lastChange: { preservedCompletedCount: number };
        };
      };
      expect(reloaded.learningPath.revision).toBe(2);
      expect(reloaded.learningPath.progress.completedSteps).toBe(1);
      expect(reloaded.learningPath.lastChange.preservedCompletedCount).toBe(1);
      expect(reloaded.learningPath.steps.find((s) => s.stepKey === sqlStepKey)?.state).toBe('completed');
      expect(reloaded.learningPath.steps.find((s) => s.skillId === '14')?.state).toBe('available');
      expect(reloaded.learningPath.steps.find((s) => s.skillId === '13')?.state).toBe('available');

      // Reopen SQL step via POST /path/steps/reopen
      const reopenRes = await dispatch(app2, 'POST', '/path/steps/reopen', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ stepKey: sqlStepKey, expectedRevision: 2 })
      });
      expect(reopenRes.status).toBe(200);
      const reopenJson = JSON.parse(reopenRes.text) as {
        learningPath: { progress: { completedSteps: number } };
      };
      expect(reopenJson.learningPath.progress.completedSteps).toBe(0);
    } finally {
      db2.close();
    }
  });

  it('M6 HTTP workflow: starts without API key, degrades gracefully, and supports AI preview/apply/dismiss across restarts', async () => {
    const dbPath = createTempDbPath();

    // 1. Unconfigured app starts cleanly and fails gracefully without API key
    const dbUnconfigured = openDatabase(dbPath);
    const appUnconfigured = createApp({ db: dbUnconfigured, catalog });
    let userCookie = '';
    try {
      const healthRes = await dispatch(appUnconfigured, 'GET', '/health');
      expect(healthRes.status).toBe(200);
      expect(JSON.parse(healthRes.text).aiAdvisorConfigured).toBe(false);

      const createRes = await dispatch(appUnconfigured, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'M6 HTTP Learner',
          specialization: 'backend',
          experienceYears: 2,
          experienceSummary: 'Python scripts',
          goalType: 'project',
          goalPresetId: null,
          goalDescription: 'Build PostgreSQL backend',
          applyPreset: false,
          existingSkills: [],
          targetCompetencies: [{ skillId: '14', targetLevel: 3, source: 'custom', rationale: 'DB' }]
        })
      });
      expect(createRes.status).toBe(200);
      userCookie = extractSessionCookie(createRes.headers);

      const fallbackRes = await dispatch(appUnconfigured, 'POST', '/path/advisor/propose', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ mode: 'project_first', hoursPerWeek: 6, learnerNote: '' })
      });
      expect(fallbackRes.status).toBe(503);
      const fallbackJson = JSON.parse(fallbackRes.text) as { ok: boolean; reason: string; error: string };
      expect(fallbackJson.ok).toBe(false);
      expect(fallbackJson.reason).toBe('missing_api_key');
    } finally {
      dbUnconfigured.close();
    }

    // 2. Configured app with injected mock LLM supports preview, dismiss, apply, and tamper/isolation protection
    const mockProposalJson = JSON.stringify({
      summary: 'Tailor PostgreSQL to a 6 hr/wk catalog API project.',
      sequencingRationale: 'Keep SQL prerequisite before PostgreSQL.',
      priorityOrder: null,
      stepEdits: [
        {
          stepKey: '14@L3',
          tailoredTask: 'Provision PostgreSQL schemas and EXPLAIN checks for your catalog API.',
          improvedExplanation: 'Applies SQL directly to your catalog API backend target.',
          adaptedCompletionCondition: null
        }
      ]
    });

    const db1 = openDatabase(dbPath);
    const app1 = createApp({
      db: db1,
      catalog,
      llmAdapter: {
        isConfigured: true,
        generateStructuredAdvice: async () => ({
          ok: true,
          rawContent: mockProposalJson,
          modelUsed: 'baidu/ernie-5.5-flash-preview:free',
          finishReason: 'stop',
          diagnostics: {
            durationMs: 320,
            modelReturned: 'baidu/ernie-5.5-flash-preview:free',
            finishReason: 'stop',
            failureCategory: null,
            usage: { promptTokens: 160, completionTokens: 78, totalTokens: 238, reasoningTokens: 24 }
          }
        })
      }
    });

    try {
      const proposeRes = await dispatch(app1, 'POST', '/path/advisor/propose', {
        headers: {
          cookie: userCookie,
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          mode: 'project_first',
          hoursPerWeek: '6',
          learnerNote: 'Catalog API project'
        }).toString()
      });
      expect(proposeRes.status).toBe(303);
      expect(proposeRes.headers.location).toBe('/path?proposal=ready');

      const previewHtml = await dispatch(app1, 'GET', '/path', { headers: { cookie: userCookie } });
      expect(previewHtml.status).toBe(200);
      expect(previewHtml.text).toContain('AI-Generated Proposal Preview');
      expect(previewHtml.text).toContain('baidu/ernie-5.5-flash-preview:free');
      expect(previewHtml.text).toContain('Privacy notice:');
      expect(previewHtml.text).toContain('Before (Current Path)');
      expect(previewHtml.text).toContain('After (Proposed AI Adaptation)');
      expect(previewHtml.text).toContain('Stage 1');
      expect(previewHtml.text).toContain('Requires:');
      expect(previewHtml.text).toContain('Unlocks:');

      const jsonPathRes = await dispatch(app1, 'GET', '/path', {
        headers: { cookie: userCookie, accept: 'application/json' }
      });
      const jsonPathData = JSON.parse(jsonPathRes.text) as {
        learningPath: { revision: number };
        pendingProposal: { proposalId: string; proposalDigest: string };
      };
      const { proposalId, proposalDigest } = jsonPathData.pendingProposal;
      const rev = jsonPathData.learningPath.revision;

      // Cross-session isolation: another user cannot apply
      const otherCreate = await dispatch(app1, 'POST', '/profile', {
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          displayLabel: 'Other User',
          specialization: 'frontend',
          experienceYears: 1,
          experienceSummary: 'CSS',
          goalType: 'role',
          goalPresetId: 'frontend-engineer-role',
          goalDescription: 'Frontend',
          applyPreset: true,
          existingSkills: []
        })
      });
      const otherCookie = extractSessionCookie(otherCreate.headers);
      const crossApply = await dispatch(app1, 'POST', '/path/advisor/apply', {
        headers: { cookie: otherCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ proposalId, proposalDigest, expectedRevision: 1 })
      });
      expect(crossApply.status).toBe(404);

      // Tampered digest rejected with 400
      const tamperApply = await dispatch(app1, 'POST', '/path/advisor/apply', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ proposalId, proposalDigest: 'f'.repeat(64), expectedRevision: rev })
      });
      expect(tamperApply.status).toBe(400);

      // Dismiss proposal cleanly
      const dismissRes = await dispatch(app1, 'POST', '/path/advisor/dismiss', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ proposalId, proposalDigest })
      });
      expect(dismissRes.status).toBe(200);

      // Propose again, then complete a step -> revision stays unchanged, apply is rejected with 409
      const propose2 = await dispatch(app1, 'POST', '/path/advisor/propose', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ mode: 'project_first', hoursPerWeek: 6, learnerNote: '' })
      });
      const p2 = JSON.parse(propose2.text).preview as { proposalId: string; proposalDigest: string };

      const completeBeforeApply = await dispatch(app1, 'POST', '/path/steps/complete', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ stepKey: '92@L2', expectedRevision: rev })
      });
      expect(completeBeforeApply.status).toBe(200);
      expect(JSON.parse(completeBeforeApply.text).learningPath.revision).toBe(rev);

      const staleProgressApply = await dispatch(app1, 'POST', '/path/advisor/apply', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ proposalId: p2.proposalId, proposalDigest: p2.proposalDigest, expectedRevision: rev })
      });
      expect(staleProgressApply.status).toBe(409);
      expect(JSON.parse(staleProgressApply.text).error).toContain('request a fresh');

      // Propose fresh adaptation matching updated progress and apply cleanly
      const propose3 = await dispatch(app1, 'POST', '/path/advisor/propose', {
        headers: { cookie: userCookie, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ mode: 'project_first', hoursPerWeek: 6, learnerNote: '' })
      });
      const p3 = JSON.parse(propose3.text).preview as { proposalId: string; proposalDigest: string };

      const applyRes = await dispatch(app1, 'POST', '/path/advisor/apply', {
        headers: { cookie: userCookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          proposalId: p3.proposalId,
          proposalDigest: p3.proposalDigest,
          expectedRevision: String(rev)
        }).toString()
      });
      expect(applyRes.status).toBe(303);
      expect(applyRes.headers.location).toBe('/path?proposal=applied');
    } finally {
      db1.close();
    }

    // 3. Restart app and verify applied AI adaptation persisted in SQLite
    const db2 = openDatabase(dbPath);
    const app2 = createApp({ db: db2, catalog });
    try {
      const afterRestartHtml = await dispatch(app2, 'GET', '/path', { headers: { cookie: userCookie } });
      expect(afterRestartHtml.status).toBe(200);
      expect(afterRestartHtml.text).toContain('AI-Adapted Path');
      expect(afterRestartHtml.text).toContain('AI-Tailored');
      expect(afterRestartHtml.text).toContain('catalog API');
    } finally {
      db2.close();
    }
  });

  it('renders M7 landing page, masked recovery controls, empty-target readiness, and preserved advisor inputs on failure', async () => {
    const db = openDatabase(':memory:');
    const app = createApp({ db, catalog });

    try {
      // Anonymous landing page renders Blueprint Slate overview without workspace or recovery code
      const anonHome = await dispatch(app, 'GET', '/');
      expect(anonHome.status).toBe(200);
      expect(anonHome.text).toContain('Bridge your current skills to your next engineering stack');
      expect(anonHome.text).toContain('Create Profile');
      expect(anonHome.text).toContain('Recover Saved Profile');

      // Create empty-target profile
      const createRes = await dispatch(app, 'POST', '/profile', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          displayLabel: 'M7 Empty Target User',
          specialization: 'ai_engineering',
          experienceYears: '3',
          experienceSummary: 'Python services',
          goalType: 'project',
          goalPresetId: '',
          applyPreset: 'false',
          goalDescription: 'Custom AI project'
        }).toString()
      });
      expect(createRes.status).toBe(303);
      const cookie = extractSessionCookie(createRes.headers);

      // Authenticated landing page shows active workspace card without exposing recovery code
      const authedHome = await dispatch(app, 'GET', '/', { headers: { cookie } });
      expect(authedHome.status).toBe(200);
      expect(authedHome.text).toContain('Active Workspace Ready');
      expect(authedHome.text).toContain('M7 Empty Target User');
      expect(authedHome.text).toContain('No targets');
      expect(authedHome.text).not.toContain('SB-••••');

      // Profile page visually masks recovery code by default and exposes reveal/copy & quick-fill controls
      const profileHtml = await dispatch(app, 'GET', '/profile', { headers: { cookie } });
      expect(profileHtml.status).toBe(200);
      expect(profileHtml.text).toContain('>SB-••••-••••-••••-');
      expect(profileHtml.text).toContain('id="toggle-recovery-btn"');
      expect(profileHtml.text).toContain('id="copy-recovery-btn"');
      expect(profileHtml.text).toContain('data-quick-fill="backend-to-ai"');

      // Gap page displays "No targets" rather than "100%" when 0 targets are configured
      const gapHtml = await dispatch(app, 'GET', '/gap', { headers: { cookie } });
      expect(gapHtml.status).toBe(200);
      expect(gapHtml.text).toContain('No targets');
      expect(gapHtml.text).toContain('No targets configured.');

      // Add target SQL (92) and request unconfigured AI advisor -> preserves learner form inputs
      await dispatch(app, 'POST', '/gap/targets/add', {
        headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          skillId: '92',
          targetLevel: '3',
          rationale: 'Database foundation'
        }).toString()
      });

      const failedProposalHtml = await dispatch(app, 'POST', '/path/advisor/propose', {
        headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          mode: 'time_bounded',
          hoursPerWeek: '7',
          learnerNote: 'Focus on query plans'
        }).toString()
      });
      expect(failedProposalHtml.status).toBe(503);
      expect(failedProposalHtml.text).toContain('AI Advisor Unavailable');
      expect(failedProposalHtml.text).toContain('value="7"');
      expect(failedProposalHtml.text).toContain('value="Focus on query plans"');
      expect(failedProposalHtml.text).toContain('value="time_bounded" selected');
    } finally {
      db.close();
    }
  });
});

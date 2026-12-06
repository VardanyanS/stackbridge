import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { OpenRouterAdapter, type LlmProviderAdapter } from '../ai/openrouter-adapter.js';
import type { SqliteDb } from '../db/sqlite.js';
import { validatePresetsCatalog } from '../domain/presets.js';
import type { SkillCatalog } from '../domain/types.js';
import { AiAdvisorService } from '../services/ai-advisor-service.js';
import { LearningPathService } from '../services/learning-path-service.js';
import { ProfileService } from '../services/profile-service.js';
import { createPagesRouter } from './routes/pages.js';

export interface CreateAppOptions {
  db: SqliteDb;
  catalog: SkillCatalog;
  llmAdapter?: LlmProviderAdapter;
}

export function createApp({ db, catalog, llmAdapter }: CreateAppOptions): Express {
  validatePresetsCatalog(catalog);

  const app = express();
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const viewsDir = path.join(currentDir, 'views');
  const publicDir = path.join(currentDir, 'public');

  app.set('view engine', 'ejs');
  app.set('views', viewsDir);

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use('/static', express.static(publicDir));

  const profileService = new ProfileService(db, catalog);
  const pathService = new LearningPathService(db, catalog);
  const resolvedAdapter = llmAdapter ?? new OpenRouterAdapter({ apiKey: null });
  const aiAdvisorService = new AiAdvisorService(db, catalog, pathService, resolvedAdapter);

  app.use(createPagesRouter(profileService, pathService, aiAdvisorService, catalog));

  app.use((_req, res) => {
    res.status(404).render('error', {
      pageTitle: 'Not Found — StackBridge',
      activeNav: '',
      statusCode: 404,
      message: 'The requested page could not be found.'
    });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    if (req.headers.accept?.includes('application/json') && !req.headers.accept?.includes('text/html')) {
      res.status(500).json({ error: message });
      return;
    }
    res.status(500).render('error', {
      pageTitle: 'Server Error — StackBridge',
      activeNav: '',
      statusCode: 500,
      message
    });
  });

  return app;
}

import { OpenRouterAdapter } from '../ai/openrouter-adapter.js';
import { loadConfig } from '../config/env.js';
import { openDatabase } from '../db/sqlite.js';
import { loadTaxonomyFromFile } from '../domain/taxonomy.js';
import { createApp } from './app.js';

const config = loadConfig();
const catalog = loadTaxonomyFromFile(config.skillsPath, true);
const db = openDatabase(config.dbPath);
const llmAdapter = new OpenRouterAdapter({
  apiKey: config.openRouterApiKey,
  model: config.openRouterModel,
  timeoutMs: config.openRouterTimeoutMs,
  maxTokens: config.openRouterMaxTokens
});

const app = createApp({ db, catalog, llmAdapter });

const server = app.listen(config.port, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`StackBridge listening on http://localhost:${port}`);
});

function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

import path from 'node:path';

export const ALLOWED_OPENROUTER_MODEL = 'openrouter/free';

export interface AppConfig {
  port: number;
  dbPath: string;
  skillsPath: string;
  nodeEnv: string;
  openRouterApiKey: string | null;
  openRouterModel: string;
  openRouterTimeoutMs: number;
  openRouterMaxTokens: number;
}

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawPort = env.PORT ?? '3000';
  const parsedPort = Number.parseInt(rawPort, 10);
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3000;

  const rawKey = env.OPENROUTER_API_KEY?.trim() ?? '';
  const rawModel = env.OPENROUTER_MODEL?.trim() || ALLOWED_OPENROUTER_MODEL;

  return {
    port,
    dbPath: env.DB_PATH ? path.resolve(env.DB_PATH) : path.resolve(process.cwd(), 'data', 'local', 'stackbridge.db'),
    skillsPath: env.SKILLS_PATH ? path.resolve(env.SKILLS_PATH) : path.resolve(process.cwd(), 'skills.json'),
    nodeEnv: env.NODE_ENV ?? 'development',
    openRouterApiKey: rawKey.length > 0 ? rawKey : null,
    openRouterModel: rawModel,
    openRouterTimeoutMs: parseBoundedInt(env.OPENROUTER_TIMEOUT_MS, 20000, 1000, 45000),
    openRouterMaxTokens: parseBoundedInt(env.OPENROUTER_MAX_TOKENS, 4096, 512, 4096)
  };
}

import path from 'node:path';

export interface AppConfig {
  port: number;
  dbPath: string;
  skillsPath: string;
  nodeEnv: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawPort = env.PORT ?? '3000';
  const parsedPort = Number.parseInt(rawPort, 10);
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3000;

  return {
    port,
    dbPath: env.DB_PATH ? path.resolve(env.DB_PATH) : path.resolve(process.cwd(), 'data', 'local', 'stackbridge.db'),
    skillsPath: env.SKILLS_PATH ? path.resolve(env.SKILLS_PATH) : path.resolve(process.cwd(), 'skills.json'),
    nodeEnv: env.NODE_ENV ?? 'development'
  };
}

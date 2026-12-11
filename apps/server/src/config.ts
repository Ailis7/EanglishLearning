import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface AppConfig {
  env: 'development' | 'production' | 'test'
  databaseUrl: string
  port: number
  webDevPort: number
  /** Directory with the generated Nuxt SPA; served with an SPA fallback when set (ARCHITECTURE §9). */
  staticDir: string | null
}

const DEFAULT_STATIC_DIR = fileURLToPath(new URL('../../web/.output/public', import.meta.url))

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV === 'production' || env.NODE_ENV === 'test' ? env.NODE_ENV : 'development'
  return {
    env: nodeEnv,
    databaseUrl: env.DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5432/english_learning',
    port: Number(env.SERVER_PORT ?? 3001),
    webDevPort: Number(env.WEB_DEV_PORT ?? 3000),
    staticDir:
      env.STATIC_DIR === ''
        ? null
        : env.STATIC_DIR !== undefined
          ? resolve(env.STATIC_DIR)
          : nodeEnv === 'production'
            ? DEFAULT_STATIC_DIR
            : null,
  }
}

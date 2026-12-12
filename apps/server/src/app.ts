import type { Scheduler } from '@el/core'
import type { DbHandle } from '@el/db'
import Fastify, { type FastifyInstance } from 'fastify'
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod'
import type { Clock } from './clock.js'
import type { AppConfig } from './config.js'
import { registerErrorHandling } from './plugins/errors.js'
import { registerSecurity } from './plugins/security.js'
import { registerStatic } from './plugins/static.js'
import { dictionaryRoutes } from './routes/dictionary.js'
import { healthRoutes } from './routes/health.js'
import { readingRoutes } from './routes/reading.js'
import { settingsRoutes } from './routes/settings.js'
import { testRoutes } from './routes/test.js'
import { wordRoutes } from './routes/words.js'

export interface AppDeps {
  config: AppConfig
  db: DbHandle
  clock: Clock
  /** ts-fsrs scheduler, created once at start (ARCHITECTURE §4). */
  scheduler: Scheduler
}

export async function buildApp(deps: AppDeps, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? deps.config.env !== 'test',
  }).withTypeProvider<ZodTypeProvider>()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  // The Nuxt dev server port is trusted only in development (it proxies /api there).
  const ports =
    deps.config.env === 'production' ? [deps.config.port] : [deps.config.port, deps.config.webDevPort]
  registerSecurity(app, { ports })
  // The static plugin installs its own not-found handler (SPA fallback), so only one is registered.
  registerErrorHandling(app, { notFound: deps.config.staticDir === null })

  await app.register(healthRoutes(deps))
  await app.register(settingsRoutes(deps))
  await app.register(dictionaryRoutes(deps))
  await app.register(wordRoutes(deps))
  await app.register(readingRoutes(deps))
  if (deps.config.env === 'test') await app.register(testRoutes(deps))
  if (deps.config.staticDir !== null) await registerStatic(app, deps.config.staticDir)

  return app
}

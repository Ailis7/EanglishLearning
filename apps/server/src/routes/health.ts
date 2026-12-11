import { healthResponseSchema } from '@el/contracts'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { AppDeps } from '../app.js'

export const healthRoutes =
  (deps: AppDeps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/api/health',
      { schema: { response: { 200: healthResponseSchema, 503: healthResponseSchema } } },
      async (_request, reply) => {
        let db: 'ok' | 'error' = 'ok'
        try {
          await deps.db.pool.query('SELECT 1')
        } catch {
          db = 'error'
        }
        // Dictionary tables arrive in Phase 2a; until then the dictionary is reported as not imported.
        const status = db === 'ok' ? 'ok' : 'error'
        return reply.code(db === 'ok' ? 200 : 503).send({ status, db, dictionary: { imported: false } })
      },
    )
  }

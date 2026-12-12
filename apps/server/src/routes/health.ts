import { healthResponseSchema } from '@el/contracts'
import { isDictionaryImported } from '@el/db'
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
        let imported = false
        try {
          imported = await isDictionaryImported(deps.db.pool)
        } catch {
          db = 'error'
        }
        const status = db === 'ok' ? 'ok' : 'error'
        return reply.code(db === 'ok' ? 200 : 503).send({ status, db, dictionary: { imported } })
      },
    )
  }

import { PERSONAL_TABLES } from '@el/db'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'
import type { AppDeps } from '../app.js'
import { TestClock } from '../clock.js'

/** Test-only endpoints (API_SPEC §10). Registered only when NODE_ENV=test. */
export const testRoutes =
  (deps: AppDeps): FastifyPluginAsyncZod =>
  async (app) => {
    app.post(
      '/api/test/clock',
      { schema: { body: z.strictObject({ now: z.iso.datetime().nullable() }) } },
      async (request, reply) => {
        if (!(deps.clock instanceof TestClock)) throw new Error('Test clock not configured')
        deps.clock.set(request.body.now === null ? null : new Date(request.body.now))
        return reply.code(204).send()
      },
    )

    app.post('/api/test/reset', async (_request, reply) => {
      // Personal tables only. Dictionary data is left untouched.
      await deps.db.pool.query(`TRUNCATE ${PERSONAL_TABLES.join(', ')} RESTART IDENTITY CASCADE`)
      return reply.code(204).send()
    })
  }

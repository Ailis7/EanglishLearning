import {
  createReadingSessionBodySchema,
  readingSessionIdParamsSchema,
  readingSessionSchema,
} from '@el/contracts'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { AppDeps } from '../app.js'
import { createReadingSession, getReadingSession, type ReadingDeps } from '../services/reading.js'

/** API_SPEC §4: reading sessions. */
export const readingRoutes =
  (deps: AppDeps): FastifyPluginAsyncZod =>
  async (app) => {
    const r: ReadingDeps = { pool: deps.db.pool, now: () => deps.clock.now() }

    app.post(
      '/api/reading-sessions',
      { schema: { body: createReadingSessionBodySchema, response: { 201: readingSessionSchema } } },
      async (request, reply) => reply.code(201).send(await createReadingSession(r, request.body)),
    )

    app.get(
      '/api/reading-sessions/:id',
      { schema: { params: readingSessionIdParamsSchema, response: { 200: readingSessionSchema } } },
      async (request) => getReadingSession(r, request.params.id),
    )
  }

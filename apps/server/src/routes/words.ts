import {
  addOccurrenceResponseSchema,
  addTranslationBodySchema,
  addWordBodySchema,
  addWordResponseSchema,
  occurrenceInputSchema,
  occurrenceListQuerySchema,
  occurrenceListSchema,
  patchTranslationBodySchema,
  patchWordBodySchema,
  translationIdParamsSchema,
  translationOrderBodySchema,
  wordDetailSchema,
  wordIdParamsSchema,
  wordListQuerySchema,
  wordListResponseSchema,
} from '@el/contracts'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { AppDeps } from '../app.js'
import {
  addTranslation,
  addWord,
  addWordOccurrence,
  getOccurrences,
  getWordDetail,
  listWords,
  patchTranslation,
  patchWord,
  removeTranslation,
  removeWord,
  reorderTranslations,
  resetWord,
  type VocabularyDeps,
} from '../services/vocabulary.js'

export function vocabularyDeps(deps: AppDeps): VocabularyDeps {
  return { pool: deps.db.pool, scheduler: deps.scheduler, now: () => deps.clock.now() }
}

/** API_SPEC §5: personal vocabulary. */
export const wordRoutes =
  (deps: AppDeps): FastifyPluginAsyncZod =>
  async (app) => {
    const v = vocabularyDeps(deps)
    const detail = { 200: wordDetailSchema }

    app.get(
      '/api/words',
      { schema: { querystring: wordListQuerySchema, response: { 200: wordListResponseSchema } } },
      async (request) => listWords(v, request.query),
    )

    app.post(
      '/api/words',
      {
        schema: {
          body: addWordBodySchema,
          response: { 200: addWordResponseSchema, 201: addWordResponseSchema },
        },
      },
      async (request, reply) => {
        const result = await addWord(v, request.body)
        return reply.code(result.created ? 201 : 200).send(result)
      },
    )

    app.get('/api/words/:id', { schema: { params: wordIdParamsSchema, response: detail } }, async (request) =>
      getWordDetail(v, request.params.id),
    )

    app.patch(
      '/api/words/:id',
      { schema: { params: wordIdParamsSchema, body: patchWordBodySchema, response: detail } },
      async (request) => patchWord(v, request.params.id, request.body),
    )

    app.delete('/api/words/:id', { schema: { params: wordIdParamsSchema } }, async (request, reply) => {
      await removeWord(v, request.params.id)
      return reply.code(204).send()
    })

    app.post(
      '/api/words/:id/reset',
      { schema: { params: wordIdParamsSchema, response: detail } },
      async (request) => resetWord(v, request.params.id),
    )

    app.get(
      '/api/words/:id/occurrences',
      {
        schema: {
          params: wordIdParamsSchema,
          querystring: occurrenceListQuerySchema,
          response: { 200: occurrenceListSchema },
        },
      },
      async (request) => getOccurrences(v, request.params.id, request.query.limit, request.query.offset),
    )

    app.post(
      '/api/words/:id/occurrences',
      {
        schema: {
          params: wordIdParamsSchema,
          body: occurrenceInputSchema,
          response: { 200: addOccurrenceResponseSchema, 201: addOccurrenceResponseSchema },
        },
      },
      async (request, reply) => {
        const result = await addWordOccurrence(v, request.params.id, request.body)
        return reply.code(result.occurrenceAdded ? 201 : 200).send(result)
      },
    )

    app.post(
      '/api/words/:id/translations',
      { schema: { params: wordIdParamsSchema, body: addTranslationBodySchema, response: detail } },
      async (request) => addTranslation(v, request.params.id, request.body.text),
    )

    // Registered before /:tid so "order" is not parsed as an id.
    app.put(
      '/api/words/:id/translations/order',
      { schema: { params: wordIdParamsSchema, body: translationOrderBodySchema, response: detail } },
      async (request) => reorderTranslations(v, request.params.id, request.body.ids),
    )

    app.patch(
      '/api/words/:id/translations/:tid',
      { schema: { params: translationIdParamsSchema, body: patchTranslationBodySchema, response: detail } },
      async (request) => patchTranslation(v, request.params.id, request.params.tid, request.body),
    )

    app.delete(
      '/api/words/:id/translations/:tid',
      { schema: { params: translationIdParamsSchema, response: detail } },
      async (request) => removeTranslation(v, request.params.id, request.params.tid),
    )
  }

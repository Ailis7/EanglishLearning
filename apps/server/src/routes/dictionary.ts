import {
  dictionarySourcesResponseSchema,
  lookupQuerySchema,
  lookupResponseSchema,
  suggestQuerySchema,
  suggestResponseSchema,
} from '@el/contracts'
import { normalizeKey } from '@el/core'
import { listDictionarySources, suggestHeadwords } from '@el/db'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { AppDeps } from '../app.js'
import { lookup } from '../services/lookup.js'
import { findLookupUserWord } from '../services/vocabulary.js'
import { vocabularyDeps } from './words.js'

/** API_SPEC §2–3: dictionary sources, lookup and autocomplete. */
export const dictionaryRoutes =
  (deps: AppDeps): FastifyPluginAsyncZod =>
  async (app) => {
    const v = vocabularyDeps(deps)
    app.get(
      '/api/dictionary/lookup',
      { schema: { querystring: lookupQuerySchema, response: { 200: lookupResponseSchema } } },
      async (request) =>
        lookup(deps.db.pool, request.query.q, {
          sentenceStart: request.query.sentenceStart,
          findUserWord: (keys) => findLookupUserWord(v, keys),
        }),
    )

    app.get(
      '/api/dictionary/suggest',
      { schema: { querystring: suggestQuerySchema, response: { 200: suggestResponseSchema } } },
      async (request) => {
        const prefix = normalizeKey(request.query.q, 'en')
        if (prefix === '') return []
        return suggestHeadwords(deps.db.pool, prefix, request.query.limit)
      },
    )

    app.get(
      '/api/dictionary/sources',
      { schema: { response: { 200: dictionarySourcesResponseSchema } } },
      async () => {
        const rows = await listDictionarySources(deps.db.pool)
        return rows.map((r) => ({ ...r, importedAt: r.importedAt.toISOString() }))
      },
    )
  }

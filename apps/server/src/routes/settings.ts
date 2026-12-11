import { mergeSettings, settingsSchema } from '@el/contracts'
import { readStoredSettings, writeSettings } from '@el/db'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import type { AppDeps } from '../app.js'

export const settingsRoutes =
  (deps: AppDeps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get('/api/settings', { schema: { response: { 200: settingsSchema } } }, async () => {
      return mergeSettings(await readStoredSettings(deps.db.db))
    })

    app.put(
      '/api/settings',
      { schema: { body: settingsSchema, response: { 200: settingsSchema } } },
      async (request) => {
        await writeSettings(deps.db.db, request.body)
        return request.body
      },
    )
  }

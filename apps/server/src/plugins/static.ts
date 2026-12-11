import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance } from 'fastify'
import { problem } from '../problem.js'

/**
 * Serves the generated Nuxt SPA with an SPA fallback: non-/api GET requests that match no file get index.html;
 * /api 404s stay problem+json (ARCHITECTURE §9).
 */
export async function registerStatic(app: FastifyInstance, root: string): Promise<void> {
  if (!existsSync(root)) throw new Error(`Static directory not found: ${root}. Run "pnpm build" first.`)
  await app.register(fastifyStatic, {
    root,
    wildcard: false,
    setHeaders: (reply, filePath) => {
      reply.header(
        'cache-control',
        filePath.replaceAll('\\', '/').includes('/_nuxt/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      )
    },
  })
  app.setNotFoundHandler((request, reply) => {
    const isApi = request.url === '/api' || request.url.startsWith('/api/')
    if (!isApi && (request.method === 'GET' || request.method === 'HEAD')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html')
    }
    return reply
      .code(404)
      .type('application/problem+json')
      .send(problem(404, 'NOT_FOUND', 'Not found', `${request.method} ${request.url}`))
  })
}

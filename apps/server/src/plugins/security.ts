import type { FastifyInstance } from 'fastify'
import { problem } from '../problem.js'

export interface SecurityOptions {
  /** Ports the app is reachable on: the API port and, in development, the Nuxt dev server port. */
  ports: number[]
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * ARCHITECTURE §9: single local user without auth. Defends against DNS rebinding (Host check) and
 * cross-site requests (Origin check on mutating requests, JSON content type required).
 */
export function registerSecurity(app: FastifyInstance, opts: SecurityOptions): void {
  const allowedHosts = new Set(opts.ports.flatMap((p) => [`localhost:${p}`, `127.0.0.1:${p}`, `[::1]:${p}`]))
  const allowedOrigins = new Set([...allowedHosts].map((h) => `http://${h}`))

  app.addHook('onRequest', async (request, reply) => {
    const host = (request.headers.host ?? '').toLowerCase()
    if (!allowedHosts.has(host)) {
      return reply
        .code(403)
        .type('application/problem+json')
        .send(problem(403, 'HOST_NOT_ALLOWED', 'Host not allowed', `Host "${host}" is not served`))
    }
    if (!MUTATING.has(request.method)) return
    const origin = request.headers.origin
    if (origin !== undefined && !allowedOrigins.has(origin.toLowerCase())) {
      return reply
        .code(403)
        .type('application/problem+json')
        .send(problem(403, 'ORIGIN_NOT_ALLOWED', 'Origin not allowed'))
    }
    const hasBody =
      request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0'
    const contentType = request.headers['content-type'] ?? ''
    if (hasBody && !contentType.toLowerCase().startsWith('application/json')) {
      return reply
        .code(415)
        .type('application/problem+json')
        .send(problem(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json'))
    }
  })
}

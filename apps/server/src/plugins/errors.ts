import type { FastifyError, FastifyInstance } from 'fastify'
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod'
import { ApiError, problem } from '../problem.js'

/** Renders every error as application/problem+json (API_SPEC §1). */
export function registerErrorHandling(
  app: FastifyInstance,
  opts: { notFound: boolean } = { notFound: true },
): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    reply.type('application/problem+json')
    if (hasZodFastifySchemaValidationErrors(error)) {
      const errors = error.validation.map((v) => ({
        path: issuePath(v.params) || v.instancePath.replace(/^\//, '').replaceAll('/', '.'),
        message: v.message ?? 'Invalid value',
      }))
      return reply
        .code(400)
        .send(problem(400, 'VALIDATION_ERROR', 'Validation failed', errors[0]?.message, errors))
    }
    if (error instanceof ApiError) {
      return reply
        .code(error.status)
        .send({ ...problem(error.status, error.code, error.title, error.detail), ...error.extra })
    }
    // Framework client errors (invalid JSON, body too large, wrong media type, …) keep their 4xx status.
    const status = error.statusCode ?? 500
    if (status >= 400 && status < 500) {
      const [code, title] =
        status === 413
          ? (['PAYLOAD_TOO_LARGE', 'Payload too large'] as const)
          : status === 415
            ? (['UNSUPPORTED_MEDIA_TYPE', 'Unsupported media type'] as const)
            : status === 404
              ? (['NOT_FOUND', 'Not found'] as const)
              : (['VALIDATION_ERROR', 'Invalid request'] as const)
      return reply.code(status).send(problem(status, code, title, error.message))
    }
    request.log.error({ err: error }, 'unhandled error')
    return reply.code(500).send(problem(500, 'INTERNAL', 'Internal server error'))
  })

  if (!opts.notFound) return
  app.setNotFoundHandler((request, reply) => {
    reply
      .code(404)
      .type('application/problem+json')
      .send(problem(404, 'NOT_FOUND', 'Not found', `${request.method} ${request.url}`))
  })
}

function issuePath(params: unknown): string {
  const issue = (params as { issue?: { path?: readonly PropertyKey[] } } | undefined)?.issue
  return issue?.path?.map(String).join('.') ?? ''
}

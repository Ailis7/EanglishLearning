import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ApiError } from '../src/problem.js'
import { createTestApp, HOST, type TestContext } from './helpers.js'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestApp({}, (app) => {
    // Extra routes only for exercising the error handler.
    app.get('/api/__boom', async () => {
      throw new Error('kaboom')
    })
    app.get('/api/__conflict', async () => {
      throw new ApiError(409, 'CONFLICT', 'Conflict', 'Already active', { activeSessionId: 7 })
    })
    app.post(
      '/api/__validate',
      { schema: { body: z.strictObject({ size: z.union([z.literal(10), z.literal(20)]) }) } },
      async () => ({ ok: true }),
    )
  })
})
afterAll(async () => {
  await ctx.app.close()
  await ctx.db.close()
})

describe('GET /api/health', () => {
  it('reports ok with a reachable database', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: HOST })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ok', db: 'ok', dictionary: { imported: expect.any(Boolean) } })
  })

  it('reports 503 when the database is unreachable', async () => {
    const down = await createTestApp({}, undefined, 'postgres://el:el@127.0.0.1:1/none')
    try {
      const res = await down.app.inject({ method: 'GET', url: '/api/health', headers: HOST })
      expect(res.statusCode).toBe(503)
      expect(res.json()).toEqual({ status: 'error', db: 'error', dictionary: { imported: false } })
    } finally {
      await down.app.close()
      await down.db.close()
    }
  })
})

describe('error handling (API_SPEC §1)', () => {
  it('renders validation errors as 400 problem+json with field paths', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/__validate',
      headers: { ...HOST, 'content-type': 'application/json' },
      payload: { size: 15 },
    })
    expect(res.statusCode).toBe(400)
    expect(res.headers['content-type']).toContain('application/problem+json')
    const body = res.json()
    expect(body).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', title: 'Validation failed' })
    expect(body.errors[0].path).toBe('size')
  })

  it('rejects unknown properties (strict schemas)', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/__validate',
      headers: { ...HOST, 'content-type': 'application/json' },
      payload: { size: 10, extra: true },
    })
    expect(res.statusCode).toBe(400)
  })

  it('renders malformed JSON as 400', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/__validate',
      headers: { ...HOST, 'content-type': 'application/json' },
      payload: '{not json',
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('VALIDATION_ERROR')
  })

  it('renders a body over the size limit as 413 problem+json', async () => {
    const res = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { ...HOST, 'content-type': 'application/json' },
      payload: JSON.stringify({ theme: 'x'.repeat(1_100_000) }),
    })
    expect(res.statusCode).toBe(413)
    expect(res.headers['content-type']).toContain('application/problem+json')
    expect(res.json().code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('renders unknown routes as 404 problem+json', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/nope', headers: HOST })
    expect(res.statusCode).toBe(404)
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND', status: 404 })
  })

  it('renders ApiError with its status, code and extra fields', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/__conflict', headers: HOST })
    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ code: 'CONFLICT', detail: 'Already active', activeSessionId: 7 })
  })

  it('hides internal errors behind a generic 500', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/__boom', headers: HOST })
    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({
      type: 'about:blank',
      title: 'Internal server error',
      status: 500,
      code: 'INTERNAL',
    })
  })
})

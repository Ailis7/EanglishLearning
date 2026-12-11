import { afterAll, describe, expect, it } from 'vitest'
import { createTestApp, HOST, type TestContext } from './helpers.js'

const contexts: TestContext[] = []
afterAll(async () => {
  for (const c of contexts) {
    await c.app.close()
    await c.db.close()
  }
})

describe('test-only endpoints (API_SPEC §10)', () => {
  it('sets and clears the server clock in the test environment', async () => {
    const ctx = await createTestApp()
    contexts.push(ctx)
    const headers = { ...HOST, 'content-type': 'application/json' }
    const set = await ctx.app.inject({
      method: 'POST',
      url: '/api/test/clock',
      headers,
      payload: { now: '2026-12-11T08:00:00.000Z' },
    })
    expect(set.statusCode).toBe(204)
    expect(ctx.clock.now().toISOString()).toBe('2026-12-11T08:00:00.000Z')
    await ctx.app.inject({ method: 'POST', url: '/api/test/clock', headers, payload: { now: null } })
    expect(Math.abs(ctx.clock.now().getTime() - Date.now())).toBeLessThan(5_000)
  })

  it.each(['development', 'production'] as const)('are not registered when NODE_ENV=%s', async (env) => {
    const ctx = await createTestApp({ env })
    contexts.push(ctx)
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/test/reset',
      headers: HOST,
    })
    expect(res.statusCode).toBe(404)
  })
})

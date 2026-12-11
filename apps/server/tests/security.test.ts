import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, HOST, type TestContext } from './helpers.js'

let ctx: TestContext
beforeAll(async () => {
  ctx = await createTestApp()
})
afterAll(async () => {
  await ctx.app.close()
  await ctx.db.close()
})

describe('security hook (ARCHITECTURE §9)', () => {
  it.each(['localhost:3001', '127.0.0.1:3001', 'localhost:3000', '127.0.0.1:3000'])(
    'accepts Host %s',
    async (host) => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: { host } })
      expect(res.statusCode).toBe(200)
    },
  )

  it.each(['evil.example.com', 'localhost', 'localhost:9999', 'rebind.attacker.test:3001'])(
    'rejects Host %s (DNS rebinding defence)',
    async (host) => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: { host } })
      expect(res.statusCode).toBe(403)
      expect(res.json().code).toBe('HOST_NOT_ALLOWED')
    },
  )

  it('rejects mutating requests from a foreign Origin', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/test/reset',
      headers: { ...HOST, origin: 'https://evil.example.com' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().code).toBe('ORIGIN_NOT_ALLOWED')
  })

  it('accepts mutating requests from the app origin', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/test/reset',
      headers: { ...HOST, origin: 'http://localhost:3000' },
    })
    expect(res.statusCode).toBe(204)
  })

  it.each(['null', 'http://localhost:3001.evil.test', 'http://evil.example.com'])(
    'rejects a PUT from Origin %s',
    async (origin) => {
      const res = await ctx.app.inject({
        method: 'PUT',
        url: '/api/settings',
        headers: { ...HOST, origin, 'content-type': 'application/json' },
        payload: '{}',
      })
      expect(res.statusCode).toBe(403)
      expect(res.json().code).toBe('ORIGIN_NOT_ALLOWED')
    },
  )

  it('accepts a body-less POST without Origin (same-origin tools such as curl)', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/test/reset', headers: HOST })
    expect(res.statusCode).toBe(204)
  })

  it('accepts the IPv6 loopback Host', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: { host: '[::1]:3001' } })
    expect(res.statusCode).toBe(200)
  })

  it('rejects a non-JSON body even from an allowed Origin', async () => {
    const res = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: {
        ...HOST,
        origin: 'http://localhost:3001',
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: 'theme=dark',
    })
    expect(res.statusCode).toBe(415)
  })

  it('does not trust the dev-server port in production', async () => {
    const prod = await createTestApp({ env: 'production' })
    try {
      const res = await prod.app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { host: 'localhost:3000' },
      })
      expect(res.statusCode).toBe(403)
    } finally {
      await prod.app.close()
      await prod.db.close()
    }
  })

  it('requires a JSON content type for mutating requests with a body', async () => {
    const res = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { ...HOST, 'content-type': 'text/plain' },
      payload: 'theme=dark',
    })
    expect(res.statusCode).toBe(415)
    expect(res.json().code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })
})

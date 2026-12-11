import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, HOST, type TestContext } from './helpers.js'

let ctx: TestContext
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'el-static-'))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>EL</title>')
  mkdirSync(join(dir, '_nuxt'))
  writeFileSync(join(dir, '_nuxt', 'app.abc123.js'), 'console.log(1)')
  ctx = await createTestApp({ staticDir: dir })
})
afterAll(async () => {
  await ctx.app.close()
  await ctx.db.close()
})

describe('production static serving with SPA fallback (ARCHITECTURE §9)', () => {
  it('serves index.html for deep links', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/practice/session/7', headers: HOST })
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('<title>EL</title>')
    expect(res.headers['cache-control']).toBe('no-cache')
  })

  it('serves hashed assets as immutable', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/_nuxt/app.abc123.js', headers: HOST })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('immutable')
  })

  it('keeps /api 404s as problem+json', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/unknown', headers: HOST })
    expect(res.statusCode).toBe(404)
    expect(res.json().code).toBe('NOT_FOUND')
  })

  it('still serves the API', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: HOST })
    expect(res.statusCode).toBe(200)
  })
})

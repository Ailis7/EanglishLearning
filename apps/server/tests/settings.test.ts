import { DEFAULT_SETTINGS } from '@el/contracts'
import { writeSettings } from '@el/db'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, HOST, resetDb, type TestContext } from './helpers.js'

let ctx: TestContext
beforeAll(async () => {
  ctx = await createTestApp()
})
beforeEach(async () => {
  await resetDb(ctx.db)
})
afterAll(async () => {
  await ctx.app.close()
  await ctx.db.close()
})

const json = { ...HOST, 'content-type': 'application/json' }

describe('settings API (API_SPEC §8)', () => {
  it('returns defaults on an empty database', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/settings', headers: HOST })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual(DEFAULT_SETTINGS)
  })

  it('stores and returns a full settings object', async () => {
    const next = { ...DEFAULT_SETTINGS, theme: 'dark', defaultSessionSize: 30 }
    const put = await ctx.app.inject({ method: 'PUT', url: '/api/settings', headers: json, payload: next })
    expect(put.statusCode).toBe(200)
    const get = await ctx.app.inject({ method: 'GET', url: '/api/settings', headers: HOST })
    expect(get.json()).toMatchObject({ theme: 'dark', defaultSessionSize: 30 })
  })

  it.each([
    ['session size outside 10/20/30/50', { defaultSessionSize: 25 }],
    ['unknown time zone', { timeZone: 'Mars/Olympus' }],
    ['new cards per day too high', { newCardsPerDay: 500 }],
    ['unknown property', { surprise: 1 }],
  ])('rejects %s', async (_label, patch) => {
    const res = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: json,
      payload: { ...DEFAULT_SETTINGS, ...patch },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('VALIDATION_ERROR')
  })

  it('merges an old stored row over defaults (new fields never break old rows)', async () => {
    // Simulates a row written by an older version: missing fields, one obsolete field, one invalid value.
    await writeSettings(ctx.db.db, { theme: 'light', obsolete: true, speech: { rate: 99 } })
    const res = await ctx.app.inject({ method: 'GET', url: '/api/settings', headers: HOST })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light' })
  })
})

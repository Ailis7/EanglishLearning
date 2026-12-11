import { describe, expect, it } from 'vitest'
import { clampNow } from './clock.js'

describe('clampNow (BR-FSRS-07)', () => {
  const last = new Date('2026-12-10T10:00:00Z')

  it('returns now when there is no previous review', () => {
    const now = new Date('2026-12-11T10:00:00Z')
    expect(clampNow(now, null)).toBe(now)
  })

  it('returns now when it is after the last review', () => {
    const now = new Date('2026-12-11T10:00:00Z')
    expect(clampNow(now, last)).toBe(now)
  })

  it('clamps to the last review when the clock moved back', () => {
    const now = new Date('2026-12-09T10:00:00Z')
    expect(clampNow(now, last).toISOString()).toBe(last.toISOString())
  })
})

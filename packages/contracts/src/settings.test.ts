import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings, settingsSchema } from './settings.js'

describe('mergeSettings', () => {
  it('returns defaults for null or non-object input', () => {
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(mergeSettings('garbage')).toEqual(DEFAULT_SETTINGS)
    expect(mergeSettings([1, 2])).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps valid stored values and fills missing ones', () => {
    const merged = mergeSettings({ theme: 'dark', speech: { enLocale: 'en-GB' } })
    expect(merged.theme).toBe('dark')
    expect(merged.speech.enLocale).toBe('en-GB')
    expect(merged.speech.ruLocale).toBe('ru-RU')
  })

  it('drops unknown keys and resets invalid values to defaults', () => {
    const merged = mergeSettings({
      theme: 'neon',
      extra: 1,
      reader: { defaultZoom: 99 },
      defaultSessionSize: 20,
    })
    expect(merged).toEqual(DEFAULT_SETTINGS)
  })

  it('always returns a schema-valid object', () => {
    expect(
      settingsSchema.safeParse(mergeSettings({ speech: 'oops', timeZone: 'Nowhere/Land' })).success,
    ).toBe(true)
  })

  it('does not share nested objects with DEFAULT_SETTINGS', () => {
    const merged = mergeSettings(null)
    merged.speech.rate = 1.5
    expect(DEFAULT_SETTINGS.speech.rate).toBe(1)
  })
})

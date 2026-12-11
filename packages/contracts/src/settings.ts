import { z } from 'zod'
import { SESSION_DIRECTIONS } from './shared.js'

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// API_SPEC §8 / PRODUCT_SPEC F8
export const settingsSchema = z.strictObject({
  theme: z.enum(['light', 'dark', 'system']),
  timeZone: z.string().refine(isValidTimeZone, 'Unknown IANA time zone'),
  defaultDirection: z.enum(SESSION_DIRECTIONS),
  defaultSessionSize: z.union([z.literal(10), z.literal(20), z.literal(30), z.literal(50)]),
  newCardsPerDay: z.number().int().min(0).max(200),
  speech: z.strictObject({
    preferOnDevice: z.boolean(),
    enLocale: z.enum(['en-US', 'en-GB']),
    ruLocale: z.enum(['ru-RU']),
    autoPlayAfterAnswer: z.boolean(),
    autoListenNextCard: z.boolean(),
    enVoice: z.string().max(200).nullable(),
    ruVoice: z.string().max(200).nullable(),
    rate: z.number().min(0.5).max(2),
  }),
  reader: z.strictObject({
    defaultZoom: z.number().min(0.5).max(3),
  }),
})
export type Settings = z.infer<typeof settingsSchema>

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  timeZone: 'Europe/Budapest',
  defaultDirection: 'ru_en',
  defaultSessionSize: 20,
  newCardsPerDay: 20,
  speech: {
    preferOnDevice: true,
    enLocale: 'en-US',
    ruLocale: 'ru-RU',
    autoPlayAfterAnswer: true,
    autoListenNextCard: true,
    enVoice: null,
    ruVoice: null,
    rate: 1,
  },
  reader: { defaultZoom: 1.25 },
}

type Plain = Record<string, unknown>
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Merge a stored settings object over the defaults (DATABASE §3 app_settings): unknown keys are dropped,
 * missing keys get defaults, and invalid stored values fall back to the default for that key, so a schema
 * change never breaks an old row.
 */
export function mergeSettings(stored: unknown): Settings {
  const merged = deepMerge(DEFAULT_SETTINGS as unknown as Plain, isPlain(stored) ? stored : {})
  const parsed = settingsSchema.safeParse(merged)
  if (parsed.success) return parsed.data
  // Reset each invalid top-level/nested field to its default and retry once.
  const repaired = cloneJson(merged)
  for (const issue of parsed.error.issues) {
    const path = issue.path.map(String)
    let target: Plain = repaired
    let source: Plain = DEFAULT_SETTINGS as unknown as Plain
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i] as string
      target = target[key] as Plain
      source = source[key] as Plain
    }
    const last = path[path.length - 1]
    if (last !== undefined && isPlain(target) && isPlain(source)) target[last] = source[last]
  }
  const second = settingsSchema.safeParse(repaired)
  return second.success ? second.data : cloneJson(DEFAULT_SETTINGS)
}

// Settings are plain JSON; this package runs in Node and the browser, so no structuredClone typing needed.
const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function deepMerge(base: Plain, over: Plain): Plain {
  const out: Plain = {}
  for (const [key, baseValue] of Object.entries(base)) {
    const overValue = over[key]
    if (isPlain(baseValue)) out[key] = deepMerge(baseValue, isPlain(overValue) ? overValue : {})
    else out[key] = overValue === undefined ? baseValue : overValue
  }
  return out
}

import { z } from 'zod'

// API_SPEC §3 Dictionary.

/** `sentenceStart`: the selection begins a sentence (proper-noun ranking, BR-DICT-03 step 1). */
export const lookupQuerySchema = z.object({
  // Length is checked by the lookup itself (422 SELECTION_TOO_LONG, BR-DICT-02).
  q: z.string().min(1),
  sentenceStart: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
})
export type LookupQuery = z.input<typeof lookupQuerySchema>

export const MATCH_TYPES = ['exact', 'lemma', 'variant', 'phrase_lemma'] as const
export type MatchType = (typeof MATCH_TYPES)[number]

export const dictionaryTranslationSchema = z.object({
  text: z.string(),
  source: z.string(),
})

export const dictionarySenseSchema = z.object({
  /** English definition; null for translation-only senses. */
  gloss: z.string().nullable(),
  /** Short sense label from the translation table, given for translation-only senses. */
  hint: z.string().nullable(),
  tags: z.array(z.string()),
  examples: z.array(z.object({ text: z.string(), translation: z.string().optional() })),
  translations: z.array(dictionaryTranslationSchema),
})
export type DictionarySense = z.infer<typeof dictionarySenseSchema>

export const dictionaryEntrySchema = z.object({
  pos: z.string(),
  ipa: z.array(z.string()),
  tags: z.array(z.string()),
  senses: z.array(dictionarySenseSchema),
})
export type DictionaryEntry = z.infer<typeof dictionaryEntrySchema>

export const lookupMatchSchema = z.object({
  headword: z.string(),
  matchType: z.enum(MATCH_TYPES),
  /** Grammatical tags of the selected form for lemma/variant matches (`past`, `plural`, `misspelling`, …). */
  formTags: z.array(z.string()).optional(),
  entries: z.array(dictionaryEntrySchema),
})
export type LookupMatch = z.infer<typeof lookupMatchSchema>

export const lookupUserWordSchema = z.object({
  id: z.number().int(),
  text: z.string(),
  lifecycle: z.enum(['active', 'suspended', 'needs_translation']),
  learning: z.enum(['new', 'learning', 'well_learned']),
  translations: z.array(z.string()),
})

export const lookupResponseSchema = z.object({
  query: z.string(),
  matches: z.array(lookupMatchSchema),
  suggestions: z.array(z.object({ headword: z.string(), similarity: z.number() })),
  /** BR-DICT-04; always null until the personal vocabulary exists (Phase 3). */
  userWord: lookupUserWordSchema.nullable(),
})
export type LookupResponse = z.infer<typeof lookupResponseSchema>

export const suggestQuerySchema = z.object({
  q: z.string().min(1).max(80),
  limit: z.coerce.number().int().min(1).max(20).default(10),
})
export const suggestResponseSchema = z.array(z.object({ headword: z.string(), pos: z.array(z.string()) }))
export type SuggestResponse = z.infer<typeof suggestResponseSchema>

export const dictionarySourceSchema = z.object({
  code: z.string(),
  name: z.string(),
  version: z.string(),
  license: z.string(),
  licenseUrl: z.string(),
  attribution: z.string(),
  sourceUrl: z.string(),
  importedAt: z.iso.datetime(),
})
export const dictionarySourcesResponseSchema = z.array(dictionarySourceSchema)
export type DictionarySource = z.infer<typeof dictionarySourceSchema>

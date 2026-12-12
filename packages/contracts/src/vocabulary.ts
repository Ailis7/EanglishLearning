import { z } from 'zod'
import { DIRECTIONS, LEARNING_STATES, LIFECYCLES } from './shared.js'

// API_SPEC §5 Vocabulary.

export const WORD_LIST_SORTS = ['created_desc', 'alpha', 'due_asc', 'mistakes_desc'] as const
export type WordListSort = (typeof WORD_LIST_SORTS)[number]

const id = z.coerce.number().int().min(1).max(2_147_483_647)
export const wordIdParamsSchema = z.object({ id })
export const translationIdParamsSchema = z.object({ id, tid: id })

const isoDate = z.iso.datetime()
// Lengths are checked after trimming and normalization by core (prepareWordText / prepareTranslationText).
const wordText = z.string().min(1).max(400)
const translationText = z.string().min(1).max(400)

export const wordListQuerySchema = z.object({
  search: z.string().max(80).optional(),
  lifecycle: z.enum(LIFECYCLES).optional(),
  learning: z.enum(LEARNING_STATES).optional(),
  /** Words with an occurrence in this PDF (BR-OCC-04). */
  pdfFingerprint: z.string().min(1).max(200).optional(),
  sort: z.enum(WORD_LIST_SORTS).default('created_desc'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})
export type WordListQuery = z.input<typeof wordListQuerySchema>

export const wordListItemSchema = z.object({
  id: z.number().int(),
  text: z.string(),
  lifecycle: z.enum(LIFECYCLES),
  learning: z.enum(LEARNING_STATES),
  translationsPreview: z.array(z.string()),
  /** Earliest due date of the word's reviewed cards; null while both cards are New. */
  nextDueAt: isoDate.nullable(),
  mistakes: z.number().int(),
  createdAt: isoDate,
})
export type WordListItem = z.infer<typeof wordListItemSchema>

export const wordListResponseSchema = z.object({
  items: z.array(wordListItemSchema),
  total: z.number().int(),
})
export type WordListResponse = z.infer<typeof wordListResponseSchema>

export const occurrenceInputSchema = z
  .strictObject({
    readingSessionId: id,
    pageNumber: z.number().int().min(1),
    selectedText: z.string().min(1).max(200),
    // BR-NORM-08: offsets refer to the stored NFC sentence, in UTF-16 code units (JavaScript string indexes).
    contextSentence: z
      .string()
      .transform((s) => s.normalize('NFC'))
      .pipe(z.string().min(1).max(300)),
    selectionStart: z.number().int().min(0),
    selectionEnd: z.number().int().min(1),
  })
  .refine((o) => o.selectionStart < o.selectionEnd && o.selectionEnd <= o.contextSentence.length, {
    message: 'Selection must lie inside the context sentence',
    path: ['selectionEnd'],
  })
export type OccurrenceInput = z.infer<typeof occurrenceInputSchema>

export const addWordBodySchema = z.strictObject({
  text: wordText,
  /** BR-VOC-03/04: headword (and parts of speech) chosen in the popup; null for words not in the dictionary. */
  dictionarySelection: z
    .strictObject({
      headword: z.string().min(1).max(200),
      pos: z.array(z.string().min(1).max(40)).max(20).optional(),
    })
    .nullable()
    .optional(),
  translations: z
    .array(z.strictObject({ text: translationText }))
    .max(20)
    .optional(),
  occurrence: occurrenceInputSchema.optional(),
})
export type AddWordBody = z.infer<typeof addWordBodySchema>

export const wordTranslationSchema = z.object({
  id: z.number().int(),
  text: z.string(),
  pos: z.string().nullable(),
  senseGloss: z.string().nullable(),
  origin: z.enum(['dictionary', 'user']),
  isActive: z.boolean(),
  ordinal: z.number().int(),
})
export type WordTranslation = z.infer<typeof wordTranslationSchema>

export const CARD_STATES = ['new', 'learning', 'review', 'relearning'] as const
export const wordCardSchema = z.object({
  direction: z.enum(DIRECTIONS),
  state: z.enum(CARD_STATES),
  dueAt: isoDate,
  stability: z.number(),
  /** BR-FSRS-08; null for New cards. */
  retrievability: z.number().nullable(),
  reps: z.number().int(),
  lapses: z.number().int(),
  lastReviewAt: isoDate.nullable(),
})
export type WordCard = z.infer<typeof wordCardSchema>

export const occurrenceSchema = z.object({
  id: z.number().int(),
  fileName: z.string(),
  pageNumber: z.number().int(),
  selectedText: z.string(),
  contextSentence: z.string(),
  selectionStart: z.number().int(),
  selectionEnd: z.number().int(),
  createdAt: isoDate,
})
export type Occurrence = z.infer<typeof occurrenceSchema>

export const occurrenceListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(20),
  offset: z.coerce.number().int().min(0).default(0),
})
export const occurrenceListSchema = z.object({ items: z.array(occurrenceSchema), total: z.number().int() })
export type OccurrenceList = z.infer<typeof occurrenceListSchema>

export const wordDetailSchema = z.object({
  id: z.number().int(),
  text: z.string(),
  lifecycle: z.enum(LIFECYCLES),
  learning: z.enum(LEARNING_STATES),
  /** First IPA of the word's dictionary entry, if any. */
  ipa: z.string().nullable(),
  translations: z.array(wordTranslationSchema),
  cards: z.array(wordCardSchema),
  occurrences: occurrenceListSchema,
  stats: z.object({
    attempts: z.number().int(),
    mistakes: z.number().int(),
    lastAttemptAt: isoDate.nullable(),
  }),
  createdAt: isoDate,
  updatedAt: isoDate,
})
export type WordDetail = z.infer<typeof wordDetailSchema>

export const addWordResponseSchema = z.object({
  word: wordDetailSchema,
  created: z.boolean(),
  /** Reuse only (BR-VOC-02): whether the request's occurrence was new. */
  occurrenceAdded: z.boolean().optional(),
})
export type AddWordResponse = z.infer<typeof addWordResponseSchema>

export const addOccurrenceResponseSchema = z.object({
  word: wordDetailSchema,
  /** false when the same (word, PDF, page, sentence) was already stored (BR-OCC-02). */
  occurrenceAdded: z.boolean(),
})
export type AddOccurrenceResponse = z.infer<typeof addOccurrenceResponseSchema>

export const patchWordBodySchema = z
  .strictObject({
    text: wordText.optional(),
    lifecycle: z.enum(['active', 'suspended']).optional(),
  })
  .refine((b) => b.text !== undefined || b.lifecycle !== undefined, { message: 'Nothing to change' })
export type PatchWordBody = z.infer<typeof patchWordBodySchema>

export const addTranslationBodySchema = z.strictObject({ text: translationText })
export const patchTranslationBodySchema = z
  .strictObject({ isActive: z.boolean().optional(), text: translationText.optional() })
  .refine((b) => b.isActive !== undefined || b.text !== undefined, { message: 'Nothing to change' })
export const translationOrderBodySchema = z.strictObject({
  ids: z.array(z.number().int().min(1)).min(1).max(500),
})

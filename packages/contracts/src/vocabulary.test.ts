import { describe, expect, it } from 'vitest'
import {
  addWordBodySchema,
  patchTranslationBodySchema,
  patchWordBodySchema,
  translationOrderBodySchema,
  wordListQuerySchema,
} from './vocabulary.js'

describe('vocabulary contracts (API_SPEC §5, §9)', () => {
  const occurrence = {
    readingSessionId: 1,
    pageNumber: 1,
    selectedText: 'claims',
    contextSentence: 'He claims it.',
    selectionStart: 3,
    selectionEnd: 9,
  }

  it('add: strict body, optional selection, occurrence offsets inside the sentence', () => {
    expect(addWordBodySchema.safeParse({ text: 'claim' }).success).toBe(true)
    expect(addWordBodySchema.safeParse({ text: 'claim', dictionarySelection: null }).success).toBe(true)
    expect(addWordBodySchema.safeParse({ text: 'claim', occurrence }).success).toBe(true)
    expect(addWordBodySchema.safeParse({ text: 'claim', other: 1 }).success).toBe(false)
    expect(addWordBodySchema.safeParse({ text: '' }).success).toBe(false)
    for (const bad of [
      { selectionStart: 5, selectionEnd: 5 },
      { selectionEnd: 14 },
      { pageNumber: 0 },
      { contextSentence: 'x'.repeat(301), selectionEnd: 1, selectionStart: 0 },
    ])
      expect(
        addWordBodySchema.safeParse({ text: 'claim', occurrence: { ...occurrence, ...bad } }).success,
      ).toBe(false)
  })

  it('patches need at least one field', () => {
    expect(patchWordBodySchema.safeParse({}).success).toBe(false)
    expect(patchWordBodySchema.safeParse({ lifecycle: 'suspended' }).success).toBe(true)
    expect(patchWordBodySchema.safeParse({ lifecycle: 'needs_translation' }).success).toBe(false)
    expect(patchTranslationBodySchema.safeParse({}).success).toBe(false)
    expect(patchTranslationBodySchema.safeParse({ isActive: false }).success).toBe(true)
    expect(translationOrderBodySchema.safeParse({ ids: [] }).success).toBe(false)
  })

  it('list query defaults and bounds', () => {
    expect(wordListQuerySchema.parse({})).toEqual({ sort: 'created_desc', limit: 50, offset: 0 })
    expect(wordListQuerySchema.safeParse({ limit: '201' }).success).toBe(false)
    expect(wordListQuerySchema.parse({ limit: '5', offset: '10', lifecycle: 'suspended' })).toMatchObject({
      limit: 5,
      offset: 10,
    })
  })
})

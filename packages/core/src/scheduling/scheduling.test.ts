import { describe, expect, it } from 'vitest'
import {
  clampToLastReview,
  createScheduler,
  forgetCard,
  learningState,
  newCard,
  retrievability,
  type CardFields,
} from './scheduling.js'

const scheduler = await createScheduler({ enableFuzz: false })
const NOW = new Date('2026-12-12T10:00:00Z')

function reviewed(overrides: Partial<CardFields> = {}): CardFields {
  return {
    state: 2,
    scheduleStatus: 'review',
    dueAt: new Date('2026-12-20T10:00:00Z'),
    stability: 25,
    difficulty: 5,
    scheduledDays: 8,
    learningStep: 0,
    reps: 4,
    lapses: 1,
    lastReviewAt: new Date('2026-12-11T10:00:00Z'),
    ...overrides,
  }
}

describe('newCard (BR-FSRS-05)', () => {
  it('is New with zero stability and difficulty, due now, never reviewed', () => {
    expect(newCard(scheduler, { now: NOW, cardId: 7 })).toEqual({
      state: 0,
      scheduleStatus: 'new',
      dueAt: NOW,
      stability: 0,
      difficulty: 0,
      scheduledDays: 0,
      learningStep: 0,
      reps: 0,
      lapses: 0,
      lastReviewAt: null,
    })
  })

  it('does not depend on the card id', () => {
    expect(newCard(scheduler, { now: NOW, cardId: 1 })).toEqual(newCard(scheduler, { now: NOW, cardId: 999 }))
  })

  it('creates a scheduler with fuzz by default', async () => {
    const s = await createScheduler()
    expect(s.config.enableFuzz).toBe(true)
    expect(s.config.learningSteps).toEqual([])
    expect(s.config.relearningSteps).toEqual([])
  })
})

describe('forgetCard (BR-VOC-08)', () => {
  it('re-initialises a reviewed card to New, due now', () => {
    const reset = forgetCard(scheduler, reviewed(), { now: NOW, cardId: 1 })
    expect(reset).toMatchObject({
      state: 0,
      scheduleStatus: 'new',
      stability: 0,
      difficulty: 0,
      reps: 0,
      lapses: 0,
    })
    expect(reset.lastReviewAt).toBeNull()
    expect(reset.dueAt).toEqual(NOW)
  })

  it('clamps a clock that moved back to the last review (BR-FSRS-07)', () => {
    const card = reviewed({ lastReviewAt: new Date('2026-12-13T10:00:00Z') })
    expect(forgetCard(scheduler, card, { now: NOW, cardId: 1 }).dueAt).toEqual(card.lastReviewAt)
    expect(clampToLastReview(card, NOW)).toEqual(card.lastReviewAt)
    expect(clampToLastReview(reviewed(), NOW)).toEqual(NOW)
  })
})

describe('retrievability (BR-FSRS-08)', () => {
  it('is null for New cards', () => {
    expect(retrievability(scheduler, newCard(scheduler, { now: NOW, cardId: 1 }), NOW)).toBeNull()
  })

  it('is 1 on the review day and 0.9 after `stability` days (FSRS-6), counted in UTC calendar days', () => {
    const card = reviewed({ stability: 10, lastReviewAt: new Date('2026-12-02T23:00:00Z') })
    expect(retrievability(scheduler, card, new Date('2026-12-02T23:30:00Z'))).toBe(1)
    // 2026-12-02 23:00 → 2026-12-12 01:00 is 9 days 2 hours, but 10 UTC calendar days.
    expect(retrievability(scheduler, card, new Date('2026-12-12T01:00:00Z'))).toBeCloseTo(0.9, 2)
  })

  it('treats a clock before the last review as no time elapsed', () => {
    const card = reviewed({ lastReviewAt: new Date('2026-12-13T10:00:00Z') })
    expect(retrievability(scheduler, card, NOW)).toBe(1)
  })
})

describe('learningState (BR-STAT-02)', () => {
  it('new / learning / well learned', () => {
    expect(learningState(scheduler, newCard(scheduler, { now: NOW, cardId: 1 }), NOW)).toBe('new')
    expect(learningState(scheduler, reviewed({ stability: 21 }), NOW)).toBe('well_learned')
    expect(learningState(scheduler, reviewed({ stability: 20.9 }), NOW)).toBe('learning')
  })

  it('a long-overdue card with high stability is not well learned (R < 0.80)', () => {
    const card = reviewed({ stability: 21, lastReviewAt: new Date('2026-09-01T10:00:00Z') })
    expect(retrievability(scheduler, card, NOW)!).toBeLessThan(0.8)
    expect(learningState(scheduler, card, NOW)).toBe('learning')
  })
})

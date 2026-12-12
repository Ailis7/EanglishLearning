import type { WordListItem } from '@el/contracts'
import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import WordList from '~/components/vocabulary/WordList.vue'

const item = (over: Partial<WordListItem>): WordListItem => ({
  id: 1,
  text: 'consider',
  lifecycle: 'active',
  learning: 'new',
  translationsPreview: ['рассма́тривать', 'обду́мывать'],
  nextDueAt: null,
  mistakes: 0,
  createdAt: '2026-12-12T10:00:00.000Z',
  ...over,
})

const mountList = (items: WordListItem[]) =>
  mount(WordList, { props: { items }, global: { stubs: { NuxtLink: RouterLinkStub } } })

describe('WordList (UI_SPEC §3)', () => {
  it('renders a row per word with link, translations, status chip, mistakes and dates', () => {
    const wrapper = mountList([
      item({}),
      item({
        id: 2,
        text: 'claim',
        learning: 'well_learned',
        nextDueAt: '2027-01-10T10:00:00.000Z',
        mistakes: 3,
      }),
    ])
    const rows = wrapper.findAll('[data-testid="word-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('рассма́тривать, обду́мывать')
    expect(rows[0]!.find('[data-testid="status-chip"]').text()).toContain('New')
    expect(rows[1]!.find('[data-testid="status-chip"]').text()).toContain('Well learned')
    expect(rows[1]!.text()).toContain('10 Jan 2027')
    expect(rows[1]!.findAll('td')[4]!.text()).toBe('3')
    const links = wrapper.findAllComponents(RouterLinkStub)
    expect(links.map((l) => l.props('to'))).toEqual(['/vocabulary/1', '/vocabulary/2'])
  })

  it('shows the lifecycle instead of learning for suspended and untranslated words', () => {
    const wrapper = mountList([
      item({ lifecycle: 'suspended' }),
      item({ id: 2, lifecycle: 'needs_translation', translationsPreview: [] }),
    ])
    const rows = wrapper.findAll('[data-testid="word-row"]')
    expect(rows[0]!.find('[data-testid="status-chip"]').text()).toContain('Suspended')
    expect(rows[1]!.find('[data-testid="status-chip"]').text()).toContain('Needs translation')
    expect(rows[1]!.text()).toContain('no translation')
  })
})

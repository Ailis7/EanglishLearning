import type { WordTranslation } from '@el/contracts'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TranslationEditor from '~/components/vocabulary/TranslationEditor.vue'

const t = (id: number, text: string, over: Partial<WordTranslation> = {}): WordTranslation => ({
  id,
  text,
  pos: 'verb',
  senseGloss: null,
  origin: 'dictionary',
  isActive: true,
  ordinal: id,
  ...over,
})

const translations = [
  t(1, 'рассма́тривать', { senseGloss: 'To think about seriously.' }),
  t(2, 'обду́мывать', { isActive: false }),
  t(3, 'счита́ть'),
  t(4, 'думать', { origin: 'user', pos: null }),
  t(5, 'полагать'),
]

describe('TranslationEditor (BR-VOC-05)', () => {
  it('shows origin badges, inactive state and marks the first three active translations as prompts', () => {
    const wrapper = mount(TranslationEditor, { props: { translations } })
    const rows = wrapper.findAll('[data-testid="translation-row"]')
    expect(rows).toHaveLength(5)
    expect(rows[0]!.text()).toContain('verb · To think about seriously.')
    expect(rows[3]!.text()).toContain('mine')
    expect(rows[0]!.text()).toContain('dictionary')
    expect((rows[1]!.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    const prompts = rows.map((r) => r.text().includes('prompt'))
    // BR-PROMPT-01: three active translations of the first active one's part of speech (verb).
    expect(prompts).toEqual([true, false, true, false, true])
  })

  it('emits toggle, add (trimmed) and reorder with the full id list', async () => {
    const wrapper = mount(TranslationEditor, { props: { translations } })
    const rows = wrapper.findAll('[data-testid="translation-row"]')
    await rows[1]!.find('input[type="checkbox"]').setValue(true)
    expect(wrapper.emitted('toggle')).toEqual([[2, true]])

    const field = wrapper.find('input[aria-label="New translation"]')
    await field.setValue('  размышлять ')
    await wrapper.find('form:last-of-type').trigger('submit')
    expect(wrapper.emitted('add')).toEqual([['размышлять']])
    // The text stays until the list contains it (a failed add keeps it for correction).
    expect((field.element as HTMLInputElement).value).toBe('  размышлять ')
    await wrapper.setProps({ translations: [...translations, t(6, 'размышлять', { origin: 'user' })] })
    expect((field.element as HTMLInputElement).value).toBe('')

    await rows[0]!.find('button[aria-label="Move рассма́тривать down"]').trigger('click')
    expect(wrapper.emitted('reorder')).toEqual([[[2, 1, 3, 4, 5, 6]]])
    expect(rows[0]!.find('button[aria-label="Move рассма́тривать up"]').attributes('disabled')).toBeDefined()
  })

  it('edit and delete exist only for own translations', async () => {
    const wrapper = mount(TranslationEditor, { props: { translations } })
    const rows = wrapper.findAll('[data-testid="translation-row"]')
    expect(rows[0]!.text()).not.toContain('Edit')
    expect(rows[0]!.text()).not.toContain('Delete')
    const mine = rows[3]!
    await mine
      .findAll('button')
      .find((b) => b.text() === 'Edit')!
      .trigger('click')
    await wrapper.find('input[aria-label="Edit translation"]').setValue('думать о')
    await wrapper.find('input[aria-label="Edit translation"]').trigger('submit')
    expect(wrapper.emitted('edit')).toEqual([[4, 'думать о']])
    await wrapper
      .findAll('[data-testid="translation-row"]')[3]!
      .findAll('button')
      .find((b) => b.text() === 'Delete')!
      .trigger('click')
    expect(wrapper.emitted('remove')).toEqual([[4]])
  })

  it('the checkbox follows the prop, not the click, until the server confirms', async () => {
    const wrapper = mount(TranslationEditor, { props: { translations } })
    const box = wrapper.findAll('input[type="checkbox"]')[0]!
    await box.setValue(false)
    expect(wrapper.emitted('toggle')).toEqual([[1, false]])
    expect((box.element as HTMLInputElement).checked).toBe(true)
    await wrapper.setProps({
      translations: translations.map((x) => (x.id === 1 ? { ...x, isActive: false } : x)),
    })
    expect((box.element as HTMLInputElement).checked).toBe(false)
  })

  it('an empty new translation is not submitted', async () => {
    const wrapper = mount(TranslationEditor, { props: { translations: [] } })
    expect(wrapper.text()).toContain('No translations yet')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('add')).toBeUndefined()
  })
})

import { expect, test } from '@playwright/test'

// Phase 3 acceptance (IMPLEMENTATION_PLAN): manual add → list → detail → edit translation → delete.
test.beforeEach(async ({ request }) => {
  await request.post('/api/test/reset')
})

test('manual add, list, detail, translation editing, suspend and delete', async ({ page }) => {
  await page.goto('/vocabulary')
  await expect(page.getByTestId('word-list-empty')).toContainText('No words yet')

  // Add "considered": the lemma "consider" is chosen by default (BR-VOC-03), with an own translation.
  await page.getByRole('button', { name: '+ Add word' }).click()
  const dialog = page.getByTestId('add-word-dialog')
  await dialog.getByLabel('Word or expression').fill('considered')
  await dialog.getByRole('button', { name: 'Look up' }).click()
  await expect(dialog.getByRole('radio', { name: 'consider (verb)' })).toBeChecked()
  await expect(dialog.getByTestId('add-word-preview')).toContainText('рассма́тривать, рассмотре́ть, обду́мывать')
  await dialog.getByLabel('Your translation').fill('думать')
  await dialog.getByTestId('add-word-save').click()
  await expect(dialog.getByTestId('add-word-result')).toContainText('Added ✓')

  // Adding it again is recognised (BR-VOC-02).
  await dialog.getByLabel('Word or expression').fill('consider')
  await dialog.getByRole('button', { name: 'Look up' }).click()
  await expect(dialog.getByTestId('already-in-vocabulary')).toContainText('Already in your vocabulary')
  await dialog.getByRole('button', { name: 'Close' }).click()

  const rows = page.getByTestId('word-row')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('consider')
  await expect(rows.first()).toContainText('New')

  // Search in Russian.
  await page.getByLabel('Search').fill('думать')
  await expect(rows).toHaveCount(1)
  await page.getByLabel('Search').fill('xyz')
  await expect(page.getByTestId('word-list-empty')).toContainText('No words match')
  await page.getByLabel('Search').fill('')

  await rows.first().getByRole('link', { name: 'consider' }).click()
  await expect(page.getByTestId('word-title')).toHaveText('consider')
  const editor = page.getByTestId('translation-editor')
  const translations = editor.getByTestId('translation-row')
  await expect(translations).toHaveCount(6)
  await expect(page.getByTestId('learning-table')).toContainText('Russian → English')
  await expect(page.getByTestId('dictionary-view')).toContainText('To think about seriously.')

  // Deactivate a dictionary translation, edit and reorder the own one.
  await editor.getByLabel('Use счита́ть in practice').click() // controlled: the state follows the server
  await expect(editor.getByLabel('Use счита́ть in practice')).not.toBeChecked()
  const mine = translations.filter({ hasText: 'думать' })
  await mine.getByRole('button', { name: 'Edit думать' }).click()
  await editor.getByLabel('Edit translation').fill('думать о')
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(mine).toContainText('думать о')
  await editor.getByRole('button', { name: 'Move думать о up' }).click()
  await expect(translations.nth(4)).toContainText('думать о')
  await editor.getByLabel('New translation').fill('размышлять')
  await editor.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(translations).toHaveCount(7)

  // Changes survive a reload (server state).
  await page.reload()
  await expect(page.getByLabel('Use счита́ть in practice')).not.toBeChecked()
  await expect(page.getByTestId('translation-row').nth(4)).toContainText('думать о')

  await page.getByRole('button', { name: 'Suspend' }).click()
  await expect(page.getByTestId('status-chip')).toContainText('Suspended')
  await page.getByRole('button', { name: 'Re-activate' }).click()
  await expect(page.getByTestId('status-chip')).toContainText('New')

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('permanently')
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page).toHaveURL(/\/vocabulary$/)
  await expect(page.getByTestId('word-list-empty')).toBeVisible()
})

test('a word that is not in the dictionary is saved with an own translation', async ({ page }) => {
  await page.goto('/vocabulary')
  await page.getByRole('button', { name: '+ Add word' }).click()
  const dialog = page.getByTestId('add-word-dialog')
  await dialog.getByLabel('Word or expression').fill('zorbify')
  await dialog.getByRole('button', { name: 'Look up' }).click()
  await expect(dialog.getByTestId('add-word-preview')).toContainText('Not in dictionary')
  await dialog.getByLabel('Your translation').fill('зорбить')
  await dialog.getByTestId('add-word-save').click()
  await expect(dialog.getByTestId('add-word-result')).toContainText('Added ✓')
  await dialog.getByRole('link', { name: 'Open' }).click()
  await expect(page.getByTestId('word-title')).toHaveText('zorbify')
  await expect(page.getByTestId('translation-row')).toHaveCount(1)
  await expect(page.getByText('Not in the dictionary.')).toBeVisible()
})

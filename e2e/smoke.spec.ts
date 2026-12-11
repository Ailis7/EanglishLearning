import { expect, test } from '@playwright/test'

test.beforeEach(async ({ request }) => {
  await request.post('/api/test/reset')
})

test('app loads with navigation and every main route renders', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  for (const [label, heading] of [
    ['Vocabulary', 'Vocabulary'],
    ['Practice', 'Practice'],
    ['Statistics', 'Statistics'],
    ['Settings', 'Settings'],
    ['Reader', 'Reader'],
  ]) {
    await page.getByRole('link', { name: label, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  }
})

test('deep link reload works in the production build (SPA fallback)', async ({ page }) => {
  await page.goto('/vocabulary')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Vocabulary' })).toBeVisible()
})

test('theme toggles, persists to the server and survives reload without flash', async ({ page, request }) => {
  await page.goto('/')
  const toggle = page.getByTestId('theme-toggle')
  await expect(toggle).toHaveText('Theme: System')
  await toggle.click() // system -> light
  await expect(toggle).toHaveText('Theme: Light')
  await toggle.click() // light -> dark
  await expect(toggle).toHaveText('Theme: Dark')
  await expect(page.locator('html')).toHaveClass(/dark/)

  await expect.poll(async () => (await (await request.get('/api/settings')).json()).theme).toBe('dark')

  // Hold back the app bundle and the settings request so only the inline boot script can set the class.
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route(/\/_nuxt\/.*\.js$|\/api\/settings$/, async (route) => {
    await held
    await route.continue()
  })
  await page.evaluate(() => Object.assign(window, { __oldDocument: true }))
  await page.reload({ waitUntil: 'commit' })
  // New document, app not mounted yet, class already set by the boot script.
  await expect
    .poll(() =>
      page.evaluate(
        () => !('__oldDocument' in window) && document.documentElement.classList.contains('dark'),
      ),
    )
    .toBe(true)
  expect(await page.getByTestId('theme-toggle').count()).toBe(0)
  release()
  await expect(page.getByTestId('theme-toggle')).toHaveText('Theme: Dark')
})

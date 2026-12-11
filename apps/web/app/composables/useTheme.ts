import type { Settings } from '@el/contracts'

type Theme = Settings['theme']
const STORAGE_KEY = 'el-theme'

function apply(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

// Writes are chained so quick clicks reach the server in order and the last click wins.
let writeChain: Promise<unknown> = Promise.resolve()
// Incremented on every local change; a server sync that started before a change must not overwrite it.
let localVersion = 0

/**
 * Theme state. The database is the source of truth; localStorage mirrors it so the boot script in
 * nuxt.config.ts can apply it before first paint.
 */
export function useTheme() {
  const theme = useState<Theme>(
    'theme',
    () => (localStorage.getItem(STORAGE_KEY) as Theme | null) ?? 'system',
  )

  function setLocal(next: Theme) {
    theme.value = next
    localStorage.setItem(STORAGE_KEY, next)
    apply(next)
  }

  function setTheme(next: Theme): Promise<unknown> {
    localVersion++
    setLocal(next)
    const api = useApi()
    writeChain = writeChain
      .catch(() => undefined)
      .then(async () => {
        const current = await api.get<Settings>('/api/settings')
        await api.put<Settings>('/api/settings', { ...current, theme: next })
      })
    return writeChain
  }

  async function syncFromServer() {
    const startedAt = localVersion
    const settings = await useApi().get<Settings>('/api/settings')
    if (startedAt === localVersion && settings.theme !== theme.value) setLocal(settings.theme)
  }

  return { theme, setTheme, syncFromServer }
}

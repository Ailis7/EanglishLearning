<script setup lang="ts">
const links = [
  { to: '/', label: 'Reader' },
  { to: '/vocabulary', label: 'Vocabulary' },
  { to: '/practice', label: 'Practice' },
  { to: '/stats', label: 'Statistics' },
  { to: '/settings', label: 'Settings' },
]
const { syncFromServer } = useTheme()
onMounted(() => {
  syncFromServer().catch(() => undefined)
})
</script>

<template>
  <div class="min-h-screen">
    <header class="border-b border-slate-200 dark:border-slate-800">
      <nav class="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3" aria-label="Main">
        <span class="font-semibold">English Learning</span>
        <NuxtLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          class="text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          active-class="!text-slate-900 dark:!text-white font-medium"
        >
          {{ link.label }}
        </NuxtLink>
        <div class="ml-auto"><ThemeToggle /></div>
      </nav>
    </header>
    <main class="mx-auto max-w-6xl px-4 py-6">
      <slot />
    </main>
    <footer class="mx-auto max-w-6xl px-4 py-6 text-xs text-slate-500">
      <NuxtLink to="/about" class="underline">About &amp; dictionary attribution</NuxtLink>
    </footer>
  </div>
</template>

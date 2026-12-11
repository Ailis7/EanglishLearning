<script setup lang="ts">
const { theme, setTheme } = useTheme()
const order = ['light', 'dark', 'system'] as const
const labels = { light: 'Light', dark: 'Dark', system: 'System' } as const
const next = () => setTheme(order[(order.indexOf(theme.value) + 1) % order.length] ?? 'system')
</script>

<template>
  <button
    type="button"
    data-testid="theme-toggle"
    class="rounded border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
    :aria-label="`Theme: ${labels[theme]}. Click to change.`"
    @click="next"
  >
    Theme: {{ labels[theme] }}
  </button>
</template>

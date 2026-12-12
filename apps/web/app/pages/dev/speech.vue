<script setup lang="ts">
/*
 * Phase 1 speech spike (IMPLEMENTATION_PLAN.md). Throw-away page: checks Web Speech support in the owner's
 * Chrome and Edge and produces a JSON report. It will be removed when the real adapters land in Phase 6.
 * The Web Speech types are not in lib.dom for every TS version, so this page uses loose typing on purpose.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const LANGS = ['en-US', 'ru-RU'] as const
type Lang = (typeof LANGS)[number]

const w = window as any
const Ctor: any = w.SpeechRecognition ?? w.webkitSpeechRecognition
const report = reactive<Record<string, unknown>>({
  userAgent: navigator.userAgent,
  recognitionSupported: Boolean(Ctor),
  unprefixed: Boolean(w.SpeechRecognition),
  availableApi: Boolean(Ctor?.available),
  onDevice: {} as Record<string, string>,
  cloud: {} as Record<string, string>,
  runs: [] as unknown[],
  installs: [] as unknown[],
  voices: [] as unknown[],
})
const status = ref('')
const busy = ref(false)
let current: { rec: any; finish: (error: string | null) => void } | null = null
const WATCHDOG_MS = 12_000

async function checkOnDevice() {
  if (!Ctor?.available) {
    status.value = 'SpeechRecognition.available() is not supported in this browser.'
    return
  }
  for (const lang of LANGS) {
    try {
      ;(report.onDevice as any)[lang] = await Ctor.available({ langs: [lang], processLocally: true })
      ;(report.cloud as any)[lang] = await Ctor.available({ langs: [lang], processLocally: false })
    } catch (e: any) {
      ;(report.onDevice as any)[lang] = `error: ${e?.name ?? e}`
    }
  }
}

async function install(lang: Lang) {
  try {
    status.value = `Installing on-device model for ${lang}… (may take a minute)`
    const ok = await Ctor.install({ langs: [lang], processLocally: true })
    ;(report.installs as unknown[]).push({ lang, result: ok })
    status.value = `install(${lang}) → ${ok}`
    await checkOnDevice()
  } catch (e: any) {
    ;(report.installs as unknown[]).push({ lang, result: `error: ${e?.name ?? e}` })
    status.value = `install(${lang}) failed: ${e?.name ?? e}`
  }
}

function record(lang: Lang, processLocally: boolean) {
  if (!Ctor) return
  busy.value = true
  status.value = `Listening (${lang}, ${processLocally ? 'on-device' : 'default/cloud'})… say a word`
  const rec = new Ctor()
  rec.lang = lang
  rec.interimResults = false
  rec.continuous = false
  rec.maxAlternatives = 5
  if (processLocally && 'processLocally' in rec) rec.processLocally = true
  const run: any = {
    lang,
    processLocally,
    startedAt: new Date().toISOString(),
    alternatives: [],
    error: null,
  }
  const t0 = performance.now()
  rec.onresult = (ev: any) => {
    const result = ev.results[0]
    for (let i = 0; i < result.length; i++) {
      run.alternatives.push({ transcript: result[i].transcript, confidence: result[i].confidence })
    }
  }
  rec.onerror = (ev: any) => {
    run.error = ev.error + (ev.message ? `: ${ev.message}` : '')
  }
  // Some failures (e.g. on-device model not installed) never fire "end": a watchdog keeps the page usable.
  let done = false
  const finish = (error: string | null) => {
    if (done) return
    done = true
    clearTimeout(watchdog)
    if (error && !run.error) run.error = error
    run.ms = Math.round(performance.now() - t0)
    ;(report.runs as unknown[]).push(run)
    busy.value = false
    current = null
    status.value = run.error ? `Error: ${run.error}` : `Got ${run.alternatives.length} alternative(s)`
  }
  const watchdog = setTimeout(() => {
    try {
      rec.abort()
    } catch {
      /* ignore */
    }
    finish(`timeout: no result/end event within ${WATCHDOG_MS / 1000}s`)
  }, WATCHDOG_MS)
  rec.onend = () => finish(null)
  current = { rec, finish }
  try {
    rec.start()
  } catch (e: any) {
    finish(`start() threw: ${e?.name ?? e}${e?.message ? `: ${e.message}` : ''}`)
  }
}

function stop() {
  if (!current) return
  try {
    current.rec.abort()
  } catch {
    /* ignore */
  }
  current.finish('stopped by user')
}

function loadVoices() {
  const list = speechSynthesis.getVoices()
  report.voices = list
    .filter((v) => v.lang.startsWith('en') || v.lang.startsWith('ru'))
    .map((v) => ({ name: v.name, lang: v.lang, local: v.localService, default: v.default }))
}

function speak(text: string, lang: string) {
  const u = new SpeechSynthesisUtterance(text)
  u.lang = lang
  speechSynthesis.speak(u)
}

const reportJson = computed(() => JSON.stringify(report, null, 2))
async function copyReport() {
  await navigator.clipboard.writeText(reportJson.value)
  status.value = 'Report copied to clipboard'
}

onMounted(() => {
  loadVoices()
  speechSynthesis.onvoiceschanged = loadVoices
  void checkOnDevice()
})
</script>

<template>
  <section class="space-y-4">
    <h1 class="text-2xl font-semibold">Speech check (Phase 1 spike)</h1>
    <p class="text-sm text-slate-600 dark:text-slate-400">
      Click each button and say a short word (e.g. “consider” / «рассматривать»). Then press “Copy report” and
      paste it into the chat. Do it once in Chrome and once in Edge.
    </p>
    <p v-if="!report.recognitionSupported" class="text-red-600">Speech recognition is not supported here.</p>
    <div class="flex flex-wrap gap-2">
      <template v-for="lang in LANGS" :key="lang">
        <button class="btn" :disabled="busy" @click="record(lang, false)">Record {{ lang }} (default)</button>
        <button class="btn" :disabled="busy" @click="record(lang, true)">
          Record {{ lang }} (on-device)
        </button>
        <button class="btn" @click="install(lang)">Install on-device {{ lang }}</button>
      </template>
      <button class="btn" :disabled="!busy" @click="stop">Stop</button>
    </div>
    <div class="flex flex-wrap gap-2">
      <button class="btn" @click="speak('consider', 'en-US')">Speak “consider”</button>
      <button class="btn" @click="speak('рассматривать', 'ru-RU')">Speak «рассматривать»</button>
      <button class="btn" @click="copyReport">Copy report</button>
    </div>
    <p data-testid="spike-status" class="font-medium">{{ status }}</p>
    <pre class="max-h-96 overflow-auto rounded bg-slate-100 p-3 text-xs dark:bg-slate-900">{{
      reportJson
    }}</pre>
  </section>
</template>

<style scoped>
@reference '~/assets/css/main.css';
.btn {
  @apply rounded border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800;
}
</style>

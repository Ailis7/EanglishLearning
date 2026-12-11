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
  voices: [] as unknown[],
})
const status = ref('')
const busy = ref(false)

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
    const ok = await Ctor.install({ langs: [lang], processLocally: true })
    status.value = `install(${lang}) → ${ok}`
    await checkOnDevice()
  } catch (e: any) {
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
    run.error = ev.error
  }
  rec.onend = () => {
    run.ms = Math.round(performance.now() - t0)
    ;(report.runs as unknown[]).push(run)
    busy.value = false
    status.value = run.error ? `Error: ${run.error}` : `Got ${run.alternatives.length} alternative(s)`
  }
  rec.start()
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

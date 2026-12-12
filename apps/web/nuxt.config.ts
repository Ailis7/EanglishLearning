import { existsSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'

// Nuxt runs in apps/web; read the repository-root .env so SERVER_PORT matches the API server.
const rootEnv = new URL('../../.env', import.meta.url)
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const apiPort = Number(process.env.SERVER_PORT ?? 3001)

// Inline script: apply the theme before first paint (ARCHITECTURE §9, no flash of the wrong theme).
const themeBootScript = `(function(){try{var t=localStorage.getItem('el-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}})()`

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false, // ADR-0002: SPA mode
  devtools: { enabled: false },
  telemetry: false,
  devServer: { host: '127.0.0.1', port: Number(process.env.WEB_DEV_PORT ?? 3000) },
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      title: 'English Learning',
      htmlAttrs: { lang: 'en' },
      script: [{ innerHTML: themeBootScript, tagPosition: 'head' }],
    },
  },
  vite: {
    plugins: [tailwindcss()],
    // ADR-0008: PDF.js is ESM with a separate worker file; pre-bundling would break the worker URL.
    optimizeDeps: { exclude: ['pdfjs-dist'] },
  },
  // Dev only: forward /api to the Fastify server. In production Fastify serves the generated files itself.
  routeRules: {
    '/api/**': { proxy: `http://127.0.0.1:${apiPort}/api/**` },
  },
  typescript: { strict: true, typeCheck: false },
})

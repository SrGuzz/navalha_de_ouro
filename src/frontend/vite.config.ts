/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // PWA: service worker próprio (src/sw.ts) com precache dos assets do build.
    // O manifesto NÃO é gerado aqui: /manifest.webmanifest vem do Laravel,
    // por Host (nome de cada barbearia). Desligado no `vite dev` (MSW usa o
    // escopo "/" com public/mockServiceWorker.js).
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: false,
      includeManifestIcons: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
        globIgnores: ['mockServiceWorker.js', 'icons.svg', '**/node_modules/**'],
        // O bundle principal passa de 2 MiB (limite padrão do workbox).
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Testes pesados de userEvent (muitas digitações) estouram o default de 5s
    // quando a suíte roda em paralelo em máquinas mais lentas. 20s dá folga.
    testTimeout: 20000,
    // E2E de UI roda no Playwright (pasta e2e/, arquivos *.e2e.ts), não no vitest.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})

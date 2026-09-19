/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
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

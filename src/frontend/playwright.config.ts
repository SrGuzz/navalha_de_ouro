import { defineConfig, devices } from '@playwright/test'

/**
 * E2E de UI (Fase J). Roda contra um ambiente SERVIDO real — homologação ou a
 * stack local (Nginx + API + SPA). O fluxo de UI e o multi-tenancy são reais;
 * dependências financeiras/Meta podem usar Sandbox/test doubles.
 *
 * Pré-requisitos (fora do `npm ci` normal, para não pesar o build):
 *   npm i -D @playwright/test && npx playwright install chromium
 *
 * Config por env (nada hardcoded):
 *   E2E_BASE_URL       origem do onboarding/app  (ex.: https://app.hml.seudominio.com.br)
 *   E2E_TENANT_BASE    domínio-base dos tenants  (ex.: hml.seudominio.com.br)
 *
 *   E2E_BASE_URL=https://app.hml.seudominio.com.br npm run test:e2e
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})

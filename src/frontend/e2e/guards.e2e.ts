import { test, expect } from '@playwright/test'

/**
 * E2E seguro (sem credenciais, sem dados, sem integrações externas): rotas
 * protegidas rejeitam quem não tem sessão, redirecionando ao login certo.
 * Cobre a parte "rota protegida rejeita" dos cenários de Auth/Platform.
 *
 *   E2E_BASE_URL=https://navalha.albert.dev.br npx playwright test guards.e2e.ts
 */
test('/admin sem sessão → login do painel', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login/)
})

test('/platform sem sessão → login da plataforma', async ({ page }) => {
  await page.goto('/platform')
  await expect(page).toHaveURL(/\/platform\/login/)
})

test('/conta (cliente) sem sessão → login do cliente', async ({ page }) => {
  await page.goto('/conta')
  await expect(page).toHaveURL(/\/login(\?|$)/)
})

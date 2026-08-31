import { test, expect } from '@playwright/test'

/**
 * Smoke SEGURO contra HML: carrega a vitrine pública de um tenant já existente.
 * Sem login, sem OTP, sem criar tenant, sem pagamento — não gera custo (Meta/
 * Asaas) nem depende de wildcard DNS/credenciais. Valida que o SPA é servido e
 * renderiza sem erros de console (Fases 33/36).
 *
 *   E2E_BASE_URL=https://navalha.albert.dev.br npx playwright test smoke.e2e.ts
 */
test('vitrine pública do tenant carrega e renderiza sem erros de console', async ({ page }) => {
  // Erros de JS não capturados (pageerror) e rejeições — sempre bugs de código.
  const jsErros: string[] = []
  // console.error — pode incluir ruído AMBIENTAL (recurso/rede/cookies) contra um
  // site ao vivo; filtramos esse ruído e reprovamos só o que é relevante.
  const consoleErros: string[] = []
  page.on('pageerror', (e) => jsErros.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErros.push(m.text())
  })

  const resp = await page.goto('/', { waitUntil: 'networkidle' })
  expect(resp, 'sem resposta de navegação').toBeTruthy()
  expect(resp!.status(), 'status HTTP da vitrine').toBeLessThan(400)

  await expect(page).toHaveTitle(/Navalha/i)
  await expect(page.locator('#root')).not.toBeEmpty()

  // Bug de código (exceção não tratada) reprova sempre.
  expect(jsErros, `erros de JS não tratados:\n${jsErros.join('\n')}`).toEqual([])

  // console.error: ignora ruído ambiental (favicon, cookies de terceiros, preload,
  // falha de carregamento de recurso/rede) — reprova só erro de app relevante.
  const RUIDO = /favicon|third-party cookie|preload|Failed to load resource|net::|ERR_|status of (4|5)\d\d|analytics|gtag|Manifest|Download the React DevTools/i
  const relevantes = consoleErros.filter((e) => !RUIDO.test(e))
  expect(relevantes, `erros de console relevantes:\n${relevantes.join('\n')}`).toEqual([])
})

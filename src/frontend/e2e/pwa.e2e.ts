import { test, expect, type Page, type BrowserContext } from '@playwright/test'

/**
 * PWA por Host — SEGURO contra HML: sem login, sem criar nada e sem enviar
 * mutation (o teste de offline só confirma que nada sai nem fica enfileirado).
 *
 *   E2E_PWA_TENANT_URL=https://navalha.albert.dev.br \
 *   E2E_PWA_PLATFORM_URL=https://app.albert.dev.br \
 *   E2E_PWA_APEX_URL=https://albert.dev.br \
 *   [E2E_PWA_TENANT2_URL=https://outra.albert.dev.br] \
 *   npx playwright test pwa.e2e.ts
 *
 * Para rodar contra um servidor local HTTP com hosts *.test, passe também
 * E2E_PWA_INSECURE_ORIGINS (lista separada por vírgula) e
 * E2E_PWA_HOST_RULES (ex.: "MAP *.awcode.test 127.0.0.1, MAP awcode.test 127.0.0.1").
 */
const TENANT = process.env.E2E_PWA_TENANT_URL ?? ''
const TENANT2 = process.env.E2E_PWA_TENANT2_URL ?? ''
const PLATFORM = process.env.E2E_PWA_PLATFORM_URL ?? ''
const APEX = process.env.E2E_PWA_APEX_URL ?? ''

const argsLocais = [
  ...(process.env.E2E_PWA_INSECURE_ORIGINS ? [`--unsafely-treat-insecure-origin-as-secure=${process.env.E2E_PWA_INSECURE_ORIGINS}`] : []),
  ...(process.env.E2E_PWA_HOST_RULES ? [`--host-resolver-rules=${process.env.E2E_PWA_HOST_RULES}`] : []),
]
if (argsLocais.length) test.use({ launchOptions: { args: argsLocais } })

test.skip(!TENANT, 'defina E2E_PWA_TENANT_URL')

const UA_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

/** Dispara um beforeinstallprompt sintético (o Chromium headless não emite o real). */
async function simularElegivel(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __promptChamado: boolean }
    w.__promptChamado = false
    const evento = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>
      userChoice: Promise<{ outcome: string; platform: string }>
    }
    evento.prompt = async () => {
      w.__promptChamado = true
    }
    evento.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' })
    window.dispatchEvent(evento)
  })
}

async function swControlando(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload({ waitUntil: 'networkidle' })
  }
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
}

/**
 * GET pela rede do navegador (respeita as regras de host do launch), numa aba
 * separada para não mexer na página do teste.
 */
async function obter(page: Page, url: string) {
  const aba = await page.context().newPage()
  try {
    const resp = await aba.goto(url)
    if (!resp) throw new Error(`sem resposta para ${url}`)
    return { status: resp.status(), headers: resp.headers(), texto: await resp.text() }
  } finally {
    await aba.close()
  }
}

async function obterJson<T>(page: Page, url: string): Promise<T> {
  const r = await obter(page, url)
  expect(r.status, url).toBe(200)
  return JSON.parse(r.texto) as T
}

async function nomeDaBarbearia(page: Page, origem: string): Promise<string> {
  return (await obterJson<{ nome: string }>(page, `${origem}/api/barbearia`)).nome
}

test.describe('manifesto por subdomínio', () => {
  test('a barbearia recebe o próprio nome, sem dados pessoais', async ({ page }) => {
    const resp = await obter(page, `${TENANT}/manifest.webmanifest`)
    expect(resp.status).toBe(200)
    expect(resp.headers['content-type']).toContain('application/manifest+json')
    expect(resp.headers['vary'] ?? '').toMatch(/host/i)
    const manifesto = JSON.parse(resp.texto) as Record<string, unknown>
    expect(manifesto.name).toBe(await nomeDaBarbearia(page, TENANT))
    expect(manifesto).toMatchObject({ display: 'standalone', start_url: '/', scope: '/', lang: 'pt-BR' })
    const texto = JSON.stringify(manifesto)
    for (const proibido of ['cnpj', 'whatsapp', 'endereco', 'email', 'token']) expect(texto).not.toContain(proibido)
    expect(texto).not.toMatch(/https?:\/\//) // tudo relativo à própria origem
  })

  test('outra barbearia recebe outro manifesto', async ({ page }) => {
    test.skip(!TENANT2, 'defina E2E_PWA_TENANT2_URL')
    const a = await obterJson<{ name: string }>(page, `${TENANT}/manifest.webmanifest`)
    const b = await obterJson<{ name: string }>(page, `${TENANT2}/manifest.webmanifest`)
    expect(a.name).not.toBe(b.name)
    expect(b.name).toBe(await nomeDaBarbearia(page, TENANT2))
  })

  test('painel central tem manifesto próprio e o institucional não é instalável', async ({ page }) => {
    test.skip(!PLATFORM || !APEX, 'defina E2E_PWA_PLATFORM_URL e E2E_PWA_APEX_URL')
    expect(await obterJson<{ name: string; start_url: string }>(page, `${PLATFORM}/manifest.webmanifest`)).toMatchObject({
      name: 'AW Code — Administração',
      start_url: '/platform',
    })

    const apex = await obter(page, `${APEX}/manifest.webmanifest`)
    expect(apex.status).toBe(404)
    expect(apex.headers['content-type']).toContain('application/json')
    expect(apex.texto).not.toContain('<html')
  })
})

test.describe('service worker e instalação', () => {
  test('registra no subdomínio da barbearia com o manifesto do próprio Host', async ({ page }) => {
    await page.goto(`${TENANT}/`, { waitUntil: 'networkidle' })
    const script = await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.active?.scriptURL ?? ''))
    expect(new URL(script).pathname).toBe('/sw.js')
    expect(new URL(script).origin).toBe(new URL(TENANT).origin)
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
    await expect(page).toHaveTitle(await nomeDaBarbearia(page, TENANT))
  })

  test('o Chromium considera a barbearia e o painel instaláveis', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'checagem via CDP do Chromium')
    for (const origem of [TENANT, PLATFORM].filter(Boolean)) {
      await page.goto(`${origem}/`, { waitUntil: 'networkidle' })
      await page.evaluate(() => navigator.serviceWorker.ready)
      const cdp = await page.context().newCDPSession(page)
      const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as {
        installabilityErrors: { errorId: string }[]
      }
      expect(installabilityErrors.map((e) => e.errorId), origem).toEqual([])
      await cdp.detach()
    }
  })

  test('site institucional não registra service worker nem convida a instalar', async ({ page }) => {
    test.skip(!APEX, 'defina E2E_PWA_APEX_URL')
    await page.goto(`${APEX}/`, { waitUntil: 'networkidle' })
    await simularElegivel(page)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0)
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Instalar aplicativo' })).toHaveCount(0)
  })

  test('CTA aparece quando o navegador é elegível e só abre o prompt no clique', async ({ page }) => {
    await page.goto(`${TENANT}/`, { waitUntil: 'networkidle' })
    await expect(page.getByRole('region', { name: 'Instalar aplicativo' })).toHaveCount(0)
    await simularElegivel(page)
    const convite = page.getByRole('region', { name: 'Instalar aplicativo' })
    await expect(convite).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __promptChamado: boolean }).__promptChamado)).toBe(false)
    await convite.getByRole('button', { name: 'Instalar' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __promptChamado: boolean }).__promptChamado)).toBe(true)
  })

  test('em modo standalone o CTA fica oculto', async ({ browser }) => {
    const ctx = await browser.newContext()
    await ctx.addInitScript(() => {
      const original = window.matchMedia.bind(window)
      window.matchMedia = (q: string) =>
        q.includes('display-mode: standalone') ? ({ ...original(q), matches: true, media: q } as MediaQueryList) : original(q)
    })
    const page = await ctx.newPage()
    await page.goto(`${TENANT}/`, { waitUntil: 'networkidle' })
    await simularElegivel(page)
    await page.waitForTimeout(500)
    await expect(page.getByRole('region', { name: 'Instalar aplicativo' })).toHaveCount(0)
    await ctx.close()
  })

  test('iPhone mostra as instruções do Safari', async ({ browser }) => {
    const ctx = await browser.newContext({ userAgent: UA_IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true })
    const page = await ctx.newPage()
    await page.goto(`${TENANT}/`, { waitUntil: 'networkidle' })
    await page.getByRole('region', { name: 'Instalar aplicativo' }).getByRole('button', { name: 'Instalar' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Instalar no iPhone ou iPad' })
    await expect(dialogo).toBeVisible()
    for (const passo of ['Safari', 'Compartilhar', 'Adicionar à Tela de Início', 'Abrir como Web App']) {
      await expect(dialogo.getByText(passo, { exact: false }).first()).toBeVisible()
    }
    await ctx.close()
  })
})

test.describe('rotas, offline e cache', () => {
  test('rotas profundas continuam abrindo a SPA', async ({ page }) => {
    for (const caminho of ['/servicos', '/planos', '/agendar', '/conta', '/admin/login']) {
      const resp = await page.goto(`${TENANT}${caminho}`, { waitUntil: 'domcontentloaded' })
      expect(resp?.status(), caminho).toBeLessThan(400)
      await expect(page.locator('#root'), caminho).not.toBeEmpty()
    }
    if (PLATFORM) {
      const resp = await page.goto(`${PLATFORM}/platform/login`, { waitUntil: 'domcontentloaded' })
      expect(resp?.status()).toBeLessThan(400)
      await expect(page.locator('#root')).not.toBeEmpty()
    }
  })

  test('offline abre o shell com aviso honesto e nada fica enfileirado', async ({ browser }) => {
    const ctx: BrowserContext = await browser.newContext()
    const page = await ctx.newPage()
    await page.goto(`${TENANT}/`, { waitUntil: 'networkidle' })
    await swControlando(page)

    const escritas: string[] = []
    page.on('request', (r) => {
      if (r.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/')) escritas.push(`${r.method()} ${r.url()}`)
    })

    // A conexão cai com o app aberto: aviso honesto na hora.
    await ctx.setOffline(true)
    await expect(page.getByRole('status').filter({ hasText: 'Você está sem conexão' })).toBeVisible()

    // Navegar offline abre o shell pelo service worker; os dados não vêm de cache
    // (a tela mostra o erro de conexão, não uma lista antiga). Obs.: depois de
    // navegar, a emulação do Playwright volta a reportar navigator.onLine=true —
    // num aparelho realmente offline o aviso continua aparecendo.
    await page.goto(`${TENANT}/servicos`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('#root')).not.toBeEmpty()
    await expect(page.getByText('Não foi possível carregar', { exact: false })).toBeVisible()

    // Uma escrita offline falha na hora: o service worker não responde nem guarda.
    const resultado = await page.evaluate(async () => {
      try {
        await fetch('/api/agendamentos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        return 'enviado'
      } catch {
        return 'falhou'
      }
    })
    expect(resultado).toBe('falhou')
    const tags = await page.evaluate(async () => {
      const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & { sync?: { getTags(): Promise<string[]> } }
      try {
        return reg.sync ? await reg.sync.getTags() : []
      } catch {
        return [] // Background Sync desativado no navegador: nada pode estar registrado
      }
    })
    expect(tags).toEqual([])

    escritas.length = 0
    await ctx.setOffline(false)
    await page.waitForTimeout(3000)
    expect(escritas, 'nenhuma mutation reenviada ao voltar a conexão').toEqual([])
    await ctx.close()
  })

  test('Cache Storage só tem arquivos estáticos da própria origem', async ({ page }) => {
    await page.goto(`${TENANT}/`, { waitUntil: 'networkidle' })
    await swControlando(page)
    await page.goto(`${TENANT}/servicos`, { waitUntil: 'networkidle' })
    await page.goto(`${TENANT}/planos`, { waitUntil: 'networkidle' })

    const { nomes, urls } = await page.evaluate(async () => {
      const nomes = await caches.keys()
      const urls: string[] = []
      for (const nome of nomes) for (const req of await (await caches.open(nome)).keys()) urls.push(req.url)
      return { nomes, urls }
    })
    expect(urls.length).toBeGreaterThan(0)
    for (const nome of nomes) expect(nome).toMatch(/^navalha-pwa-/)
    for (const url of urls) {
      expect(new URL(url).origin, url).toBe(new URL(TENANT).origin)
      expect(new URL(url).pathname, url).not.toMatch(/^\/api\//)
      expect(url).not.toContain('manifest.webmanifest')
    }
  })
})

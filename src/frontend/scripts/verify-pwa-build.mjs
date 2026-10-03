// Confere o build da PWA (rode depois de `npm run build`):
//   node scripts/verify-pwa-build.mjs
// Falha (exit 1) se algo sair do combinado em docs/pwa.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const erros = []
const ok = (msg) => console.log(`  ok  ${msg}`)
const falha = (msg) => erros.push(msg)

// 1) Service worker gerado; manifesto NÃO estático (vem do Laravel por Host).
const swPath = join(DIST, 'sw.js')
if (!existsSync(swPath)) falha('dist/sw.js não foi gerado')
else ok('dist/sw.js gerado')
if (existsSync(join(DIST, 'manifest.webmanifest')) || existsSync(join(DIST, 'manifest.json'))) {
  falha('há um manifesto estático no build — ele esconderia o /manifest.webmanifest dinâmico')
} else ok('nenhum manifesto estático no build')

// 2) Precache: só caminhos relativos de arquivos estáticos; nada de API/MSW.
const sw = existsSync(swPath) ? readFileSync(swPath, 'utf8') : ''
const urls = [...sw.matchAll(/"?url"?:"([^"]+)"/g)].map((m) => m[1])
if (urls.length === 0) falha('não encontrei a lista de precache no sw.js')
for (const url of urls) {
  if (/^[a-z]+:|^\/\//i.test(url)) falha(`precache com URL absoluta: ${url}`)
  if (/(^|\/)api\//.test(url)) falha(`precache com rota de API: ${url}`)
  if (/mockServiceWorker/.test(url)) falha('mockServiceWorker.js entrou no precache')
  if (/manifest\.webmanifest/.test(url)) falha('manifest.webmanifest entrou no precache')
}
if (!urls.includes('index.html')) falha('index.html (shell) fora do precache')
ok(`precache com ${urls.length} entradas, todas relativas e estáticas`)

// 3) Sem runtime cache nem background sync no service worker.
for (const proibido of ['BackgroundSyncPlugin', 'workbox-background-sync', 'StaleWhileRevalidate', 'NetworkFirst(', 'CacheFirst(', 'sync.register']) {
  if (sw.includes(proibido)) falha(`sw.js contém ${proibido}`)
}
ok('sem runtime cache e sem background sync')

// 4) Ícones PNG com as dimensões declaradas.
function dimensoesPng(arquivo) {
  const buf = readFileSync(arquivo)
  const assinatura = buf.subarray(0, 8).toString('hex')
  if (assinatura !== '89504e470d0a1a0a') return null
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}
for (const [arquivo, lado] of [
  ['pwa-192x192.png', 192],
  ['pwa-512x512.png', 512],
  ['pwa-maskable-512x512.png', 512],
  ['apple-touch-icon-180x180.png', 180],
  ['favicon-32x32.png', 32],
]) {
  const caminho = join(DIST, arquivo)
  if (!existsSync(caminho)) {
    falha(`ícone ausente: ${arquivo}`)
    continue
  }
  const dim = dimensoesPng(caminho)
  if (!dim) falha(`${arquivo} não é PNG`)
  else if (dim[0] !== lado || dim[1] !== lado) falha(`${arquivo} tem ${dim.join('x')}, esperado ${lado}x${lado}`)
}
ok('ícones PNG com as dimensões corretas')

// 5) Nada que pareça segredo nos arquivos gerados.
const SEGREDOS = [
  /\$aact_[A-Za-z0-9]/, // chave da API Asaas
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /APP_KEY\s*=/,
  /\bsk_live_[A-Za-z0-9]/,
  /DB_PASSWORD/,
]
function arquivos(dir) {
  return readdirSync(dir).flatMap((nome) => {
    const p = join(dir, nome)
    return statSync(p).isDirectory() ? arquivos(p) : [p]
  })
}
for (const arquivo of arquivos(DIST).filter((f) => /\.(js|css|html|json|webmanifest|txt)$/.test(f))) {
  const conteudo = readFileSync(arquivo, 'utf8')
  for (const re of SEGREDOS) if (re.test(conteudo)) falha(`possível segredo em ${relative(DIST, arquivo)} (${re})`)
}
ok('nenhum padrão de segredo nos arquivos gerados')

if (erros.length) {
  console.error('\nFalhas:\n' + erros.map((e) => `  - ${e}`).join('\n'))
  process.exit(1)
}
console.log('\nBuild da PWA conferido.')

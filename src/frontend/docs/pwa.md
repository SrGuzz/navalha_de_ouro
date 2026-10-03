# PWA — instalação, offline e atualizações

O app pode ser instalado no Android, iPhone/iPad e desktop. Cada subdomínio é
uma origem e uma instalação independentes:

| Host | O que instala | Nome |
|------|---------------|------|
| `<barbearia>.<domínio>` | site + área do cliente + painel da barbearia | nome cadastrado da barbearia |
| `app.<domínio>` | administração central | "AW Code — Administração" |
| `<domínio>` / `www` | nada (site institucional não é instalável) | — |

## Como funciona

- **Manifesto dinâmico** — `GET /manifest.webmanifest` é gerado pelo Laravel
  pelo `Host` (`App\Http\Controllers\Pwa\WebManifestController`). A resolução
  do Host usa o mesmo `TenantHostResolver` do middleware `ResolveTenant`:
  tenant inexistente responde 404, tenant indisponível 403, apex 404 — sempre
  JSON, nunca o HTML da SPA e nunca o manifesto de outra barbearia. Só usa o
  nome da barbearia (nada de CNPJ, telefone, endereço, e-mail). Responde com
  `Content-Type: application/manifest+json`, `Vary: Host` e cache curto
  (`max-age=300, must-revalidate`). Fica fora do grupo `web` (sem sessão nem
  cookie). O Vite **não** gera manifesto estático (ele esconderia este).
- **Ícones** — `public/pwa-192x192.png`, `pwa-512x512.png`,
  `pwa-maskable-512x512.png` (safe zone de 80%), `apple-touch-icon-180x180.png`,
  `favicon.svg` e `favicon-32x32.png`. Compartilhados por todas as barbearias;
  a marca por tenant (upload de logo/cores) ainda não existe — quando existir,
  troque em `WebManifestBuilder` (backend) e `src/pwa/head.ts` (frontend).
- **`<head>` por Host** — `src/pwa/head.ts` liga o link do manifesto, ajusta
  `theme-color`, as tags `apple-mobile-web-app-*` e o título. Na barbearia o
  título e o nome do ícone no iOS são o nome real (`GET /api/barbearia`). No
  institucional o manifesto e as tags de web app são removidos.
- **Service worker** — `src/sw.ts`, gerado pelo `vite-plugin-pwa`
  (`injectManifest`, `registerType: 'prompt'`):
  - precache só do shell (`index.html`), assets com hash, fontes e ícones
    (cache-first);
  - navegação da SPA network-first, sem guardar a resposta; sem rede, devolve
    o shell;
  - **nenhum runtime cache**: `/api/**`, autenticação, Firebase, Google,
    Maps, Asaas, PIX, cartão e webhooks vão sempre direto à rede; requisições
    não-GET e com `Authorization` nunca passam por cache;
  - **sem background sync**;
  - caches versionados (`navalha-pwa-*-v1`); versões antigas são apagadas no
    `activate`. As regras ficam em `src/pwa/sw-rules.ts` (testadas).
- **Interface** — `src/pwa/`: `PwaProvider` (contexto), `InstallAppButton`
  (opção permanente: conta do cliente, menu do painel e da plataforma),
  `InstallBanner` (convite discreto na vitrine, com "Agora não" por 14 dias por
  origem), `IosInstallDialog`, `UpdatePrompt` e `OfflineIndicator`.

## Instalar no Android (Chrome/Edge/Samsung Internet)

1. Abra o endereço da barbearia (ex.: `https://navalha.albert.dev.br`).
2. Toque em **Instalar** no convite da página inicial — ou em
   **Instalar aplicativo** em *Minha conta*.
3. Confirme no diálogo do navegador.

O botão só aparece quando o navegador avisa que a instalação é possível
(`beforeinstallprompt`) e o prompt só abre depois do toque. No desktop
(Chrome/Edge) o fluxo é o mesmo; o botão também está no menu lateral do painel.

## Instalar no iPhone/iPad (Safari)

O iOS não tem prompt de instalação. O botão **Instalar aplicativo** abre as
instruções:

**Abra no Safari → Compartilhar → Adicionar à Tela de Início → Abrir como Web App**

Depois de instalado (aberto pela Tela de Início) as instruções somem.

## Offline

- Sem conexão aparece o aviso "Você está sem conexão…".
- O shell abre offline, mas **nenhum dado vem de cache**: as telas mostram o
  erro de conexão em vez de dados antigos (nada de dados pessoais no Cache
  Storage).
- Agendar, pagar (PIX/cartão), assinar e alterar a conta ficam bloqueados:
  os botões desabilitam e `lib/http` recusa qualquer POST/PATCH/DELETE offline
  (status 0, "A ação não foi enviada"). As mutations do React Query usam
  `networkMode: 'always'` — falham na hora, **nunca** ficam pausadas para
  reenvio automático.
- Quando a conexão volta, as consultas são refeitas (React Query); nenhuma ação
  é reenviada sozinha.

## Atualizações

1. Depois de um deploy, o navegador baixa o `sw.js` novo (sempre revalidado).
2. Aparece **"Nova versão disponível"** com **Atualizar agora** e **Depois**.
3. Só depois do clique o worker em espera é ativado e a página recarrega.
4. Durante agendamento, PIX, cartão, checkout, cadastros, login e edição da
   conta o aviso espera a pessoa sair do fluxo — nunca há reload automático.
5. Se um chunk antigo sumir após o deploy (aba aberta há muito tempo), o app
   mostra o mesmo aviso em vez de quebrar.

## Cabeçalhos HTTP (Caddy / Laravel)

| Recurso | Cache-Control |
|---------|---------------|
| `/sw.js` | `no-cache, max-age=0, must-revalidate` |
| `/`, `/index.html` e rotas da SPA (fallback do Laravel) | `no-cache` |
| `/assets/*` | `public, max-age=31536000, immutable` |
| ícones/favicon | `public, max-age=86400` |
| `/api/*` | `no-store, private` (inalterado) |
| `/manifest.webmanifest` | `public, max-age=300, must-revalidate` + `Vary: Host` |

A CSP ganhou `worker-src 'self'` e `manifest-src 'self'` (Caddyfile e
`SecurityHeaders`).

## Limitações atuais

- Ícones e cores são os mesmos para todas as barbearias (não há upload de marca).
- Sem Web Push / notificações (fica para uma entrega própria).
- iOS: instalação só manual pelo Safari; não há evento de "instalado".
- O painel da barbearia (`/admin`) e o site público dividem a mesma instalação
  do subdomínio (abre na vitrine; o painel fica a um toque).

## Testar localmente sem conflitar com o MSW

- `npm run dev` **não** registra o service worker nem liga o manifesto (o MSW
  usa o escopo `/` com `public/mockServiceWorker.js`, que nunca entra no
  precache).
- Para testar a PWA: `npm run build && npm run verify:pwa` e sirva o `dist/`
  atrás do Laravel (o manifesto vem dele). Em localhost o manifesto é genérico
  ("Navalha de Ouro (local)").
- Para forçar o registro no dev (sem MSW, com API real): `VITE_PWA_DEV=true`.
- `npm run verify:pwa` confere o build: `sw.js` gerado, nenhum manifesto
  estático, precache só com caminhos relativos estáticos (sem `/api`, sem
  `mockServiceWorker.js`), sem runtime cache/background sync, dimensões dos
  ícones e ausência de padrões de segredo.

## Validar em homologação

```bash
E2E_PWA_TENANT_URL=https://navalha.albert.dev.br \
E2E_PWA_PLATFORM_URL=https://app.albert.dev.br \
E2E_PWA_APEX_URL=https://albert.dev.br \
npx playwright test pwa.e2e.ts
```

O teste é seguro (sem login, sem criar nada, sem enviar mutation) e confere:
manifesto por subdomínio, painel com identidade própria, institucional sem
instalação, registro do service worker, CTA só quando elegível, standalone sem
CTA, instruções do iPhone, rotas profundas, shell offline sem dados em cache,
nenhuma escrita enfileirada e Cache Storage sem `/api`.
`E2E_PWA_TENANT2_URL` (outra barbearia) compara dois manifestos.

Manualmente, no Chrome: DevTools → Application → Manifest (nome da barbearia,
ícones, "installable") e Service Workers (escopo `/`, `sw.js`).

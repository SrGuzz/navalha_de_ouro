# Frontend — Auditoria, Baseline e Estabilização

Fase exclusiva de **testes, estabilização e regressão** do frontend. **Sem features
novas.** Este doc é o artefato vivo: baseline (para comparar depois), matriz de
cobertura, bugs encontrados/corrigidos e log de progresso.

---

## Fase 2 — BASELINE (antes de qualquer alteração)

Data: 2026-08-30. Node 22.19, npm 11.5. Rodado em `src/frontend`.

| Verificação | Comando | Resultado |
|---|---|---|
| Build | `npm run build` (`tsc -b && vite build`) | ✅ PASS (2.92s) — 1 warning pré-existente: chunk > 500 kB (`index-*.js` 1.48 MB / gzip 430 kB) |
| TypeScript | `npx tsc -b` | ✅ PASS — 0 erros |
| Lint | `npm run lint` (oxlint) | ✅ PASS — 0 erros, **11 warnings** (preservar como baseline) |
| Testes | `npx vitest run` | ✅ **105 testes / 17 arquivos** PASS (~63s) |
| E2E | Playwright | ⛔ **NÃO INSTALADO** — `@playwright/test` ausente do package.json; sem `node_modules/.bin/playwright` |

### Warnings do lint (baseline — NÃO corrigir sem necessidade)
- `react(only-export-components)` ×8: MapaLocalizacao.tsx, badge.tsx, tabs.tsx, button.tsx, StatusPill.tsx (fast-refresh; cosmético).
- `typescript(triple-slash-reference)` ×1: vite.config.ts.
- `react-hooks(exhaustive-deps)` ×2: `ClientesListPage.tsx:88` (falta `nomePlano`), `:97` (dep desnecessária `planos`). ← único de risco funcional; avaliar na fase de clientes.

---

## Fase 1 — MAPA DA ARQUITETURA

### Rotas (`src/app/router.tsx`)
| Grupo | Rotas |
|---|---|
| PUBLIC | `/` (SitePage), `/login`, `/login/google`, `/cadastrar`, `/admin/login`, `/platform/login`, `/cadastrar-barbearia`, `/politica-de-privacidade`, `/termos-de-uso`, `/exclusao-de-dados` |
| ONBOARDING | `/cadastrar-barbearia` (OnboardingPage) → handoff em `RequireAdmin` (`?onboarding_handoff=CODE`) → `/admin/primeiros-passos` |
| TENANT (RequireAdmin→AdminLayout) | `/admin` (Dashboard), `primeiros-passos`, `agenda`, `clientes`, `clientes/:id`, `assinaturas`, `servicos`, `equipe`, `caixa`, `estoque`, `relatorios`, `configuracoes` |
| PLATFORM (RequirePlatformAdmin→PlatformLayout) | `/platform` (Dashboard), `tenants`, `tenants/:id`, `planos`, `assinaturas`, `faturas`, `pagamentos`, `whatsapp`, `admins`, `auditoria` |
| CLIENTE (ClientLayout) | `/` público; `RequireCliente`: `conta`, `assinar/:planoId`, `assinar/sucesso`; `RequireTelefone`: `agendar`, `agendar/pix`, `agendar/sucesso` |
| FALLBACK | `*` → `<Navigate to="/" replace/>` (⚠️ sem página 404) |

### Camadas
- **Guards**: `RequireAdmin` (+handoff), `RequireCliente`, `RequireTelefone`, `RequirePlatformAdmin`. Checam **presença** de `admin`/`cliente`/`platform` no store — **não** validam o token.
- **Layouts**: ClientLayout, AdminLayout (+AdminSidebar/AdminTopbar), PlatformLayout (+PlatformSidebar).
- **Auth/estado**: `store/auth-store.ts` (3 sessões separadas admin/cliente/platform, persistidas em `localStorage: navalha-auth`; token escolhido por `window.location.pathname`). `store/session-store.ts`, `store/ui-store.ts`.
- **API client**: `lib/http.ts` (`apiGet/Post/Patch/Delete`, Bearer via `getAuthToken()`, erro → `Error(message)` do Laravel). Cada feature tem seu `api.ts` (React Query). **Nenhum componente chama `fetch`/http direto** ✅.
- **React Query**: `lib/query-client.ts` — `staleTime 30s`, `retry 1`, `refetchOnWindowFocus false`; `MutationCache.onError` → toast global.
- **MSW**: `mocks/handlers.ts` (34 KB) + `mocks/data/*`. Só em **dev sem `VITE_API_URL`** (demo). Desligado em prod/HML (backend real). Em test: ver `test/setup.ts` (hoje só stub de ResizeObserver — **MSW não está plugado no vitest**; os testes mockam via `vi.mock` dos `api.ts`).

---

## Fase 1 — ACHADOS DA AUDITORIA

1. **Sem tratamento global de 401** (CRÍTICO). `http.ts` lança `Error` genérico; guards só checam presença. Token expirado → guard passa → página monta → queries falham 401 → toast, mas a sessão inválida **permanece** no localStorage. Risco de página quebrada/estados presos. Único "logout" é manual (AdminTopbar/PlatformSidebar/ContaPage).
2. **Catch-all sem 404** (MÉDIO). `*` → redireciona para `/`. Deep-link/typo em `/admin/*` ou `/platform/*` não mostra 404 claro (a verificar: rota inexistente sob layout).
3. **Query keys não escopadas por tenant** (VERIFICAR na Fase 5). Ex.: `['clientes']`, `['servicos']`, `['agendamentos']`. Seguro hoje só porque cada tenant é um **subdomínio/origin distinto** (cache+localStorage isolados pelo browser). Risco real fica no **platform admin** vendo vários tenants (`/platform/tenants/:id`) — conferir se as keys incluem o `:id`.
4. **APIs direto em componentes**: nenhum (padrão `feature/api.ts`) ✅.
5. **MSW vs backend** (VERIFICAR, Fase 32): comparar `handlers.ts` com rotas reais (`routes/api.php`).
6. **Estados duplicados** (VERIFICAR): token por-path em `auth-store` + presença nos guards (fontes separadas de "estou logado").

---

## Matriz de cobertura (Feature | Teste? | Tipo | Criticidade | Ação)

Tipo: U=unit/lógica, C=componente, I=integração(fluxo), E=e2e.

| Feature / Página | Teste hoje | Tipo | Criticidade | Ação |
|---|---|---|---|---|
| **Auth — guards (Require*)** | ❌ | — | **CRÍTICO** | Testar guard + 401 handling; corrigir 401 global |
| **Auth — ClienteLogin** | ✅ | C | ALTO | Ampliar (401/422/429/loading/redirect) |
| **Auth — ClienteRegister** | ✅ | C | MÉDIO | Revisar validações |
| **Auth — AdminLogin** | ❌ | — | ALTO | Criar teste (login ok/erro/redirect) |
| **Auth — Platform login** | ❌ | — | ALTO | Criar teste |
| **Auth — Google callback** | ❌ | — | MÉDIO | Teste de callback ok/erro |
| **Onboarding (wizard completo)** | ❌ | — | **CRÍTICO** | Testar passos/validações/OTP/double-submit |
| **PrimeirosPassos/readiness** | ✅ | C | ALTO | Ampliar estados backend + erro API |
| **Booking público (wizard)** | parcial (store/availability U) | U | **CRÍTICO** | Testar fluxo, conflito/concorrência, "sem preferência" |
| **Cancelamento/Reagendamento** | ❌ | — | ALTO | Testar regras I.1 + 422/403 |
| **Agenda (painel)** | parcial (constants U) | U | ALTO | Teste de AppointmentSidePanel/NewAppointment |
| **Serviços — página** | ❌ | — | MÉDIO | Teste list/empty/erro |
| **Serviços — dialog** | ✅ | C | MÉDIO | Valores monetários (0/0,01/negativo/NaN) |
| **Equipe — página** | ❌ | — | MÉDIO | Teste list + limite `max_barbers` (erro backend) |
| **Equipe — dialog** | ✅ | C | MÉDIO | OK |
| **Usuários/papéis (UsuarioDialog)** | ✅ | C | ALTO | Menus/ações por papel + 403; nunca platform_admin |
| **Horários (HorariosTab)** | ✅ | C | MÉDIO | Abertura>fechamento, persistência |
| **Regras agendamento** | ✅ | C | ALTO | 422 sem estado fantasma |
| **Exceções de agenda** | ❌ | — | MÉDIO | (verificar se há UI) criar/editar/remover |
| **Configurações (page/tabs)** | parcial | C | ALTO | IntegracoesTab sem teste |
| **Pagamentos/PIX (UI)** | ❌ | — | ALTO | Estados pending→paid…, nunca marcar paid manual |
| **Asaas/PIX (QR/copia-cola)** | ❌ | — | ALTO | Render QR/copia-cola/erro provider |
| **WhatsApp (config UI)** | ❌ | — | ALTO | Nunca expor token/secret |
| **SaaS Billing (assinaturas)** | ❌ | — | ALTO | Estados trialing…suspended; grace |
| **Troca de plano** | ❌ | — | ALTO | Envia só plan_id; loading/409/422 |
| **Platform admin (todas as páginas)** | ❌ | — | ALTO | Dashboard/tabelas/detalhe/ações; sem secrets |
| **Tabelas admin** | ❌ | — | MÉDIO | loading/empty/erro/paginação/volume |
| **Multi-tenancy (isolamento cache)** | ❌ | — | **CRÍTICO** | Keys por tenant no platform; sem leak A→B |
| **MSW handlers vs backend** | ❌ | — | **CRÍTICO** | Auditar divergências (Fase 32) |
| **Empty/Loading/Error states** | ❌ | — | MÉDIO | Cobrir features críticas |
| **Responsividade (375/768/1024/1440)** | ❌ | — | MÉDIO | Páginas prioritárias |
| **A11y básica** | parcial (via testing-library) | C | BAIXO | getByRole/labels |
| **Legal/Relatórios/Estoque/Caixa/Dashboard** | ❌ | — | BAIXO | Smoke depois |

---

## Plano — ordem de ataque (críticos primeiro)
1. **Auth + guards + 401** (corrigir 401 global com teste que reproduz).
2. **Multi-tenancy no platform admin** (keys por tenant).
3. **Booking público** (fluxo + concorrência + "sem preferência").
4. **Onboarding** (validações/OTP/double-submit).
5. **MSW vs backend** (base para confiar nos mocks).
Depois ALTO → MÉDIO → BAIXO.

---

## Bugs encontrados / corrigidos

### BUG-01 — Sessão expirada (401) não era limpa (CRÍTICO)
- **Descrição:** qualquer 401 (token expirado/inválido) só lançava um `Error`; a sessão continuava no `localStorage`. Como os guards checam apenas *presença* de sessão, a página montava com token morto → toast de erro em loop / "logado" fantasma, sem caminho de volta ao login.
- **Causa:** `lib/http.ts` não tratava 401; nenhum interceptor global.
- **Correção:** `limparSessaoPorContexto()` em `lib/http.ts` — no 401, limpa a sessão do contexto atual (por caminho: `/platform`→platform, `/admin`→admin, resto→cliente) e propaga o erro. Os guards assinam a sessão no store → limpar dispara re-render → `Navigate` para o login certo (sem navegação forçada, sem loop; login usa 422, não 401).
- **Teste:** `src/lib/http.test.ts` (4) — reproduzia (3 falhas antes do fix) e agora passa.

## Fase 33 — E2E (Playwright)
Playwright instalado (`@playwright/test` + chromium). Scripts: `npm run test:e2e`.

| Cenário | Status | Observação |
|---|---|---|
| `smoke.e2e.ts` (vitrine pública de tenant existente) | ✅ **PASS contra HML** | `E2E_BASE_URL=https://navalha.albert.dev.br` — SPA carrega, `#root` renderiza, título ok, **sem erros de console** (Fases 33/36). |
| `main-flow.e2e.ts` (onboarding→tenant→booking) | ⛔ **BLOCKED** | Cria subdomínio novo → exige **wildcard DNS** (HML free tier não tem); e dispara **OTP real de WhatsApp (custo)**. Rota corrigida (`/onboarding`→`/cadastrar-barbearia`); seletores ainda a ajustar. |
| `payment.e2e.ts` (PIX+webhook) | ⛔ **BLOCKED** | Exige tenant provisionado + Asaas Sandbox + webhook; UI de PIX hoje é placeholder (ver RISCO-01). Seletores stale ("aguardando pagamento" não existe). |
| `reminder.e2e.ts` (remarcar) | ⛔ **BLOCKED** | Vai a `/admin/agenda` sem login → exige credenciais (não disponíveis; não devo digitar senha). |

**Bloqueios do E2E completo contra HML (reais):** wildcard DNS ausente (free tier), credenciais de admin/cliente indisponíveis (e não devo inserir senhas), custo de WhatsApp no OTP, e setup de Asaas Sandbox. O smoke seguro cobre "app servido e saudável".

## Achados de produto / risco

### RISCO-01 — Frontend marcava pagamento como pago — ✅ CORRIGIDO
**Antes:** o front assertava pagamento em 3 lugares: `PixPage` ("simular pagamento" → `PATCH pago:true, status:'confirmado'`, **sem gate**, em produção); `BookingWizardPage.criarAgendamento` (`pago: forma !== 'local'` → cartão/plano criavam com `pago:true`); `NewAppointmentDialog` (admin, `pago: formaPagamento === 'antecipado'` — mas "antecipado" só ENVIA um link PIX, pagamento ainda não ocorreu).
**Correção (o status de pagamento é do backend/webhook):**
- `PixPage.tsx` reescrito: sem `useUpdateAgendamento`, sem qualquer escrita de "pago". `demo = import.meta.env.DEV && !VITE_API_URL` (= condição do MSW; **sempre false em HML/prod**). Em demo: QR/copia-e-cola de exemplo + botão "simular" que **apenas navega** (nenhuma escrita). Em produção: estado honesto "aguardando confirmação" + **polling de leitura** (`useAgendamentosDoCliente(..., { refetchInterval: 8000 })`) que avança ao sucesso **só quando o backend confirma** (`pago===true || status==='confirmado'`).
- `BookingWizardPage`: `pago: false` sempre (cartão/plano não marcam pago).
- `NewAppointmentDialog`: `pago: false` (o link PIX é enviado; o pagamento chega depois via webhook).
- `agenda/api.ts`: `useAgendamentosDoCliente` ganhou `refetchInterval` opcional (só leitura; ContaPage inalterada).
**Testes:** `PixPage.test.tsx` (3): produção não expõe "simular"; demo só navega (nunca PATCH); produção avança só com confirmação do backend. `BookingWizardPage.test.tsx` +1: cartão envia `pago:false`.
**Risco restante (feature, não corrigido):** a **geração real da cobrança PIX (QR/copia-e-cola do Asaas)** e o **processamento de cartão** não estão implementados — o caminho de cartão ainda mostra tela de "Pagamento confirmado" sem processar de fato (mas **não** marca mais o banco como pago). Implementar Asaas PIX/cartão é fase própria. `NewAppointmentDialog` não tem teste dedicado (form com calendário/combobox é frágil de dirigir) — coberto pelo mesmo princípio + typecheck.

### RISCO-02 — Troca de papel (perfil) pela UI em produção — ✅ CORRIGIDO
`AdminTopbar` tinha o menu **"Demonstrar perfil de acesso"** (showcase de demo, com personas fixas) que deixava qualquer staff logado **trocar o próprio papel na UI** (ex.: `recepcao` → `dono`) e ver menus de outro papel. Cosmético (o backend enforça 403), mas confuso e indevido em produção. **Correção:** o seletor foi **gated para demo** (`import.meta.env.DEV && !VITE_API_URL`); em produção o perfil vem só da sessão autenticada (`admin.perfil`, já sincronizado pelo `AdminLayout`), restando apenas "Sair da conta". **Teste:** `app/layouts/AdminTopbar.test.tsx` (2). *(Não era bug de refresh: `AdminLayout` já sincroniza `perfil` de `admin.perfil`.)*

### Achado-02 — Cancelar/Reagendar não refletem as regras do tenant (Fase 17, MÉDIO)
`features/booking/ContaPage.tsx` mostra "Reagendar"/"Cancelar" **sempre**, sem consultar `allow_cancellation`/`allow_reschedule`/`cancellation_limit_hours`. É **seguro** (o backend I.1 rejeita e o `MutationCache.onError` global mostra o toast com o motivo), mas a UI não antecipa a regra. Refletir na UI exigiria buscar as regras de agendamento aqui (feature) — deixado como melhoria de UX. `cancelar()` também mostra sempre "crédito devolvido" no sucesso, mesmo quando fora do prazo (copy dependente do backend).

## Lote P0–P5 (estados financeiros + regras de negócio)

### P0 — Estado visual falso de pagamento — ✅ CORRIGIDO
- **Cartão:** `BookingWizardPage` mostrava "Pagar com cartão" que criava o agendamento e navegava para "Pagamento confirmado!" **sem processar nada**. Agora o botão está **desabilitado** e rotulado **"Método ainda não disponível"** (sem onClick, sem escrita, sem sucesso falso).
- **Local/Plano mislabel:** `criarAgendamento` **não** gravava `formaPagamento` no store → a tela de sucesso caía no ramo "pago" e mostrava "Pagamento confirmado!" até para "pagar na barbearia". Agora `setFormaPagamento(forma)` é chamado; `BookingSuccessPage` só trata **PIX** como pago (e PIX só chega ao sucesso após confirmação do backend) — qualquer outra forma (local/indefinido) = "Horário reservado!".
- **Testes:** `BookingWizardPage.test.tsx` (cartão desabilitado; "local" grava formaPagamento) + `BookingSuccessPage.test.tsx` (4: local/plano/pix/indefinido nunca afirmam pagamento inexistente).

### P1 — Limite `max_barbers` — ✅ tratado (com limitação)
- `useCreateBarbeiro`/`useUpdateBarbeiro` agora invalidam em **`onSettled`** → uma recusa do backend (limite do plano/concorrência) **reatualiza a lista/uso** e o diálogo permanece aberto, sem barbeiro fantasma (a mensagem vem do handler global). **Teste:** `BarbeiroDialog.test.tsx` (+1, rejeição 422).
- **Limitação (não corrigida — precisaria de backend):** o app do tenant **não recebe** `used/limit` de barbeiros (a API de barbeiros só retorna a lista; `usage` existe só no platform admin). Logo, não dá para exibir "3 de 3" nem desabilitar proativamente sem um campo do backend/`UsageLimitManager`. A segurança segue no backend; a UI trata a recusa graciosamente.

### P2 — Regras de agendamento + 422 — ✅ CORRIGIDO
- `RegrasAgendamentoTab` mantinha o rascunho recusado após 422 (estado fantasma). Agora `onError` **descarta o rascunho**, voltando ao último valor confirmado pelo backend (Salvar desabilita). **Teste:** `RegrasAgendamentoTab.test.tsx` (+1, 422 reverte).

### P3 — Cancelamento/reagendamento em `ContaPage` — ✅ validado
- Comportamento já correto: sem update otimista (agendamento intacto na recusa), `ConfirmDialog` fecha ao confirmar (**double-submit prevenido**), sucesso só no `onSuccess`, erro via toast global. Reforço: `useUpdateAgendamento` agora invalida em **`onSettled`** (re-sincroniza em 403/422/concorrência). "Reagendar" reusa o wizard (fluxo de criação — coberto no P4). **Teste:** `ContaPage.test.tsx` (cancelar 422 → agendamento intacto, PATCH único, sem cancelamento fantasma).

### P4 — Conflito de agendamento no submit — ✅ (já corrigido + ampliado)
- Já resolvido (volta ao passo do horário, limpa o slot, `onSettled` reatualiza). Ampliado para o fluxo **"sem preferência"**. **Teste:** `BookingWizardPage.test.tsx` (+1, conflito com `barbeiroId="any"`).

### P5 — Auditoria de estados financeiros — ✅ limpo
Varredura por `pago`/`paid`/`confirmado`/`aprovado`/inferências. Após o P0, **todas** as exibições de pago/confirmado derivam do status do **backend** (agenda, dashboard, perfil do cliente, faturas/pagamentos do platform). Nenhuma inferência de pagamento por método escolhido, presença de QR, navegação concluída ou agendamento criado. Sem alteração de código necessária.

## Lote P6–P9 + cache multi-tenant + E2E

### AUDITORIA CRÍTICA — cache multi-tenant — ✅ CORRIGIDO
- **Achado:** `QueryClient` é singleton, keys NÃO são tenant-scoped (`['servicos']`, `['clientes']`…), e **nenhum** logout limpava o cache → dados de uma sessão/tenant sobreviviam para a próxima (inclusive durante loading).
- **Correção (central):** limpar o cache do React Query **no login** (garantia forte: a sessão que ENTRA começa limpa — `ClienteLoginPage`/`AdminLoginPage`/`PlatformLoginPage`, **e também `ClienteRegisterPage` + `GoogleCallbackPage`**, que são entradas de sessão de cliente) **e no logout** (defense-in-depth — `AdminTopbar`/`PlatformSidebar`/`ContaPage`), via `qc.clear()`.
- **Fechamento técnico:** auditoria dos pontos de troca de identidade confirmou que **todos** que abrem sessão limpam o cache; o único `setAdmin` sem clear é o **handoff do onboarding** (`RequireAdmin`), que aterrissa num **subdomínio/origin novo** (QueryClient já nasce vazio) — coberto pela fronteira de origin.
- **Testes:** `src/app/cache-isolation.test.tsx` (5): logout admin/platform zera o cache; login cliente/admin/platform começa sem dados do tenant anterior. (Login-clears é a garantia definitiva; logout evita repopulação de corrida.)

### P6 — Loading/Empty/Error — ✅ bug sistêmico CORRIGIDO
- **Achado:** 11 telas usavam `{isLoading || !data ? Carregando : …}` → em **erro** de query (isLoading=false, data=undefined) ficavam em **"Carregando…" infinito** (nunca tratavam `isError`).
- **Correção:** `lib/http.ts` ganhou `mensagemErro(error)` (diferencia 401/403/404/409/422/429/5xx/rede) e novo `components/shared/QueryError` (mensagem + "Tentar novamente"). Aplicado em: platform Dashboard/Tenants/TenantDetail/Plans/Subscriptions/Invoices/Payments/WhatsApp/Admins/Audit + `RegrasAgendamentoTab`.
- **Teste:** `InvoicesPage.test.tsx` (erro 500 → estado de erro, não loading infinito). Empty/loading já cobertos (EmptyState/"Carregando…").

### P7 — Tabelas/paginação/filtros — ✅ sem bug (coberto)
- Todas as listas do platform admin já: paginam no **servidor** (`page/perPage`, render de `data.data`, `current_page/last_page/total`), resetam `setPage(1)` na troca de filtro, usam `keepPreviousData`, e têm empty/loading.
- **Teste:** `InvoicesPage.test.tsx` (4): paginação server-side, ir p/ página 2, filtro reseta p/ página 1, filtro sem resultado → empty.

### PIX polling — ✅ coberto
`PixPage.test.tsx` (5): produção sem "simular"; demo só navega; **pending** aguarda (não navega/não marca pago); **paid** avança só com confirmação do backend; intervalo **8000ms** (não-agressivo) em prod, **false** (desligado) em demo; unmount encerra (React Query).

### P8 — Responsividade — ✅ spot-check limpo (páginas acessíveis)
375px, sem overflow horizontal em `/` (vitrine), `/login`, `/cadastrar-barbearia` (medido via browser: scrollWidth == viewport). Tabelas do platform usam `overflow-x-auto`; `AdminLayout` colapsa a sidebar ≤1024px. Admin/platform ao vivo: BLOCKED (sem credenciais) — layout responsivo por Tailwind + overflow-x nas tabelas.

### P9 — Acessibilidade básica — ✅ onboarding corrigido
- **Achado:** inputs do onboarding sem `label`↔`input` (não achável por `getByLabelText`).
- **Correção:** `htmlFor`/`id` em todos os campos do wizard (proprietário, barbearia, subdomínio, OTP). **Teste:** `OnboardingPage.test.tsx` (+1, `getByLabelText`). Login/dialogs já tinham labels associadas.

### E2E (Playwright contra HML) — 4 PASS, demais BLOCKED
| Cenário | Status | Nota |
|---|---|---|
| `smoke.e2e.ts` (vitrine pública) | ✅ PASS | robusto: reprova erro de JS; ignora ruído ambiental de console |
| `guards.e2e.ts` /admin, /platform, /conta sem sessão → login | ✅ PASS (3) | cobre "rota protegida rejeita" (E2E 1/6) |
| E2E auth login / setup / booking / conflito / cancelamento / platform data / cache A→B | ⛔ BLOCKED | exigem **credenciais** (não disponíveis; não devo digitar senha), dados reais no HML, custo de WhatsApp (OTP) e wildcard DNS. **Cobertos por testes de componente/integração** (auth, guards, booking conflito+sem-preferência, cancelamento, isolamento de cache). |

### Console/Network findings
- Console (vitrine HML): sem erro de JS; ruído ambiental de recurso/rede filtrado (não é bug de app).
- Network: paginação é server-side (sem dataset inteiro); PIX polling = leitura a cada 8s e encerra no unmount (sem loop agressivo/after-unmount). Sem 4xx/5xx inesperado ou request duplicado observado nas telas acessíveis.

## Fechamento técnico (pré-commit)

Revisão do working tree antes do commit (sem novos testes/funcionalidades):

- **Classificação das mudanças:** BUG FIX — `lib/http.ts`, `features/booking/{BookingWizardPage,BookingSuccessPage,PixPage,ContaPage}.tsx`, `features/agenda/{api.ts,NewAppointmentDialog.tsx}`, `features/catalogo/api.ts`, `features/configuracoes/RegrasAgendamentoTab.tsx`, `features/onboarding/OnboardingPage.tsx`, `features/auth/{AdminLoginPage,ClienteLoginPage,ClienteRegisterPage,GoogleCallbackPage}.tsx`, `features/platform/*` (10 páginas + PlatformLoginPage), `app/layouts/{AdminTopbar,PlatformSidebar}.tsx`. TEST — todos os `*.test.tsx`/`*.test.ts`. TEST INFRA — `e2e/{smoke,guards,main-flow}.e2e.ts`, `package.json`/`package-lock.json` (@playwright/test), `.gitignore` (ignora `test-results`/`playwright-report`). DOCUMENTATION — `docs/frontend-test-audit.md`. NOVO COMPARTILHADO — `components/shared/QueryError.tsx` (bug fix do P6).
- **Sem lixo acidental:** nenhum `console.log`/`debugger`/`.only`/`fdescribe`/`fit`, fixture temporária, token ou código de diagnóstico nas mudanças. *(Nota: `AdminLoginPage` mantém o pré-preenchimento demo `senha1234` — PRÉ-EXISTENTE, fora do escopo desta fase; ver Riscos restantes.)*
- **Limpeza:** removidos artefatos não versionáveis — `node_modules/` na raiz (cache `.vite` órfão) e `src/frontend/test-results/` (screenshots do Playwright); ambos agora ignorados.
- **MSW:** `main.tsx` inalterado — ativo só em dev sem `VITE_API_URL`; desligado em build HML/produção (`import.meta.env.PROD || VITE_API_URL`).
- **QueryClient:** `qc.clear()` em todas as 6 transições de identidade listadas + registro/Google (cliente). Handoff do onboarding aterrissa em origin novo (cache já vazio).
- **Estado financeiro:** nenhuma escrita de pagamento pelo frontend (`pago:true`/`status:'confirmado'` só existem em dados de mock/demo e em LEITURAS do status do backend).

## Resultado final desta passada

| Verificação | Baseline | Final |
|---|---|---|
| Vitest | 105 (17 arq.) | **155 (31 arq.)** — +50 |
| TypeScript (`tsc -b`) | PASS | **PASS** |
| Lint (oxlint) | PASS · 11 warn | **PASS · 11 warn** (nenhum novo) |
| Build | PASS | **PASS** |
| E2E Playwright (HML) | — | **4/4 PASS** (smoke + 3 guards); demais BLOCKED (credenciais/WhatsApp/wildcard) |

**Bugs/riscos corrigidos (com teste):** BUG-01 (401/sessão), BUG-02 (conflito de agendamento + `ApiError`), BUG-03 (OTP silencioso), **RISCO-01 (front nunca marca pago; demo isolada; status do backend)**, **RISCO-02 (troca de papel só em demo)**.

### Testes adicionados nesta rodada (pagamentos + papéis)
- `features/booking/PixPage.test.tsx` (3): produção sem "simular"; demo só navega (sem PATCH); avança só com confirmação do backend.
- `features/booking/BookingWizardPage.test.tsx` (+1): cartão envia `pago:false`.
- `app/layouts/AdminTopbar.test.tsx` (2): troca de papel só em demo.
- `features/configuracoes/IntegracoesTab.test.tsx` (3): reflete plano (`canUseCustom`) e conta (`hasActiveAccount`); nenhum segredo renderizado (Fase 20).

## Testes adicionados

### Auth / Guards (crítico #1) — +11 testes
- `src/lib/http.test.ts` (4): 401 limpa sessão do contexto (GET e DELETE), 422 não limpa, `/platform` limpa só platform.
- `src/app/guards/guards.test.tsx` (7): RequireAdmin/Cliente/PlatformAdmin redirecionam sem sessão e renderizam com sessão; RequireTelefone manda completar telefone / libera agendar.

### Auth ALTO (AdminLogin/PlatformLogin) — +4 testes
- `src/features/auth/AdminLoginPage.test.tsx` (2): login OK guarda sessão + respeita `?redirect`; 422 mostra erro e não abre sessão.
- `src/features/platform/PlatformLoginPage.test.tsx` (2): login OK guarda sessão platform + vai para `/platform`; 422 mostra erro e não abre sessão.

**Total vitest:** 105 → **116** (19 arquivos). Sem regressões.

### BUG-02 — Conflito de concorrência no agendamento não atualizava a disponibilidade (CRÍTICO)
- **Descrição:** ao confirmar um agendamento cujo horário acabou de ser ocupado (409/422), aparecia o toast de erro, mas (a) a disponibilidade **não** era refeita (o slot continuava "livre" por até 30s de staleTime) e (b) o cliente ficava preso no passo 4 retentando um slot morto.
- **Causa:** `useCreateAgendamento` invalidava `['agendamentos']` só em `onSuccess`; e `lib/http.ts` lançava `Error` **sem status**, então o wizard não sabia distinguir um conflito.
- **Correção:**
  1. `lib/http.ts` — novo `ApiError extends Error` com `status` + `errors` (base para distinguir 401/403/409/422/429/500 — Fase 28). *(Obs.: `erasableSyntaxOnly` do projeto proíbe parameter properties; campos declarados explícitos.)*
  2. `features/agenda/api.ts` — `useCreateAgendamento` invalida em `onSettled` (sucesso **e** erro) → o slot ocupado reaparece como indisponível.
  3. `BookingWizardPage` — em 409/422, volta ao passo do horário e limpa o horário morto, **preservando** serviço/profissional/data (não reseta o formulário).
- **Teste:** `src/features/booking/BookingWizardPage.test.tsx` (2): conflito 409 → volta ao passo 3 + horário limpo + serviço/barbeiro preservados; "sem preferência" → POST com `barbeiroId="any"`.

### Multi-tenancy (crítico #2) — sem bug, coberto
- Isolamento por **subdomínio/origin** (cache+localStorage separados por construção). Única superfície same-origin multi-tenant = platform admin; `TenantDetailPage` usa `['platform','tenant',id]` (escopado) e envia só `saasPlanId` na troca de plano.
- **Teste:** `src/features/platform/TenantDetailPage.test.tsx` (1): trocar `:id` mostra o tenant novo, nunca o cache do anterior.

**Total vitest:** 116 → **119** (21 arquivos). tsc/lint/build verdes.

### BUG-03 — OTP incorreto no onboarding falhava em silêncio (ALTO)
- **Descrição:** no passo do telefone, um código errado retornado como `200 { verified:false }` (sem throw) não gerava nenhuma mensagem — o usuário ficava sem feedback.
- **Causa:** `verificarOtp` só tratava `r.verified === true`; sem `else`.
- **Correção:** `OnboardingPage.verificarOtp` — `else setErro('Código inválido. Verifique e tente novamente.')`.
- **Teste:** `src/features/onboarding/OnboardingPage.test.tsx` (2): validações do proprietário (obrigatórios/senha fraca/confirmação) + OTP incorreto mostra erro. Double-submit já é evitado (`disabled={enviando || !aceite}` + `setEnviando`), loading com spinner — comportamento confirmado por leitura.

**Total vitest:** 119 → **121** (22 arquivos). tsc/lint/build verdes.

### Achado a tratar (a11y — Fase 30)
- **Onboarding sem associação label↔input** (sem `htmlFor`/`id`): inputs do wizard não são localizáveis por `getByLabelText`. Registrado para a passada de a11y (Fase 30); os testes atuais usam role/placeholder.

### Fase 32 — MSW × backend (crítico #5): SEM divergência nociva
Comparadas as rotas do `src/mocks/handlers.ts` com `routes/*.php` (backend registra sob `/api`):
- **Todas** as rotas que o frontend chama e que o MSW deve mockar (app do tenant) estão mockadas; nenhuma rota do MSW ficou órfã (sem par no backend).
- Rotas do backend que o MSW **não** mocka — `/api/dashboard`, `/api/schedule-exceptions`, `/api/billing`, `/api/agendamentos/disponibilidade`, `/api/agendamentos/{id}/pagamentos` — **não são chamadas pelo frontend** (dashboard/relatórios usam dados locais; slots são calculados no cliente; PIX usa `POST /api/agendamentos`). Logo, sem quebra de demo.
- MSW é **só demo** (dev sem `VITE_API_URL`) e **não** é exercido pela suíte (os testes mockam `api.ts`/`fetch`). Observação: os handlers não simulam status de erro (401/409/422/429/500) — irrelevante para os testes atuais; se um dia a demo precisar exercitar erros, ampliar.
- **Achados de produto (não-bug):** não há UI de tenant para `schedule-exceptions` (Fase 12 é backend-only) nem tela de billing SaaS do tenant consumindo `/api/billing` (Fase 21 é coberta no platform admin).

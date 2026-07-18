# Navalha de Ouro — Gestão

SaaS de gestão para barbearias: área administrativa (desktop-first) e área do
cliente (mobile-first agendamento sem login), em português do Brasil.

## Stack

- **Vite + React 19 + TypeScript strict**
- **Tailwind CSS v4** + **shadcn/ui** (Radix) para componentes acessíveis
- **React Router** (data router) — layouts separados para admin e cliente
- **TanStack Query** para data-fetching/cache · **TanStack Table** para a tabela de clientes
- **Zustand** para estado de UI leve (perfil ativo/RBAC, sidebar, wizard de agendamento)
- **React Hook Form + Zod** para formulários e validação
- **Recharts** para gráficos · **Framer Motion** para transições
- **MSW** (Mock Service Worker) simulando uma API REST, ligado por padrão em dev
- **Vitest + Testing Library** para testes · **oxlint + Prettier** para lint/format

## Rodando o projeto

```bash
npm install
npm run dev       # http://localhost:5173
npm run test      # vitest
npm run build      # type-check + build de produção
npm run lint       # oxlint
```

Não é necessário nenhum backend: o MSW intercepta as chamadas `/api/*` no
navegador e responde com dados mockados (ver `src/mocks`).

### Consumindo o backend real (Laravel + PostgreSQL)

Existe uma API Laravel equivalente em `src/backend` (Docker). Para usá-la no
lugar dos mocks, suba o backend (`cd ../backend && docker compose up -d --build`)
e crie `.env.local` aqui com:

```
VITE_API_URL=http://localhost:8000
```

Com essa variável o MSW é desligado e o app passa a consumir a API real — o
contrato JSON é idêntico, então nenhuma outra mudança é necessária.

## Estrutura

```
src/
  app/            # router, providers globais, layouts (AdminLayout, ClientLayout)
  components/ui/  # primitivas shadcn/ui
  components/shared/  # StatusPill, KpiCard, EmptyState, ConfirmDialog, PageHeader...
  features/       # um módulo por domínio (dashboard, agenda, booking, clientes, catalogo...)
    <feature>/api.ts       # hooks TanStack Query/Mutation daquele domínio
    <feature>/*Page.tsx    # telas
  lib/            # query client, formatação (moeda/data), cliente HTTP
  mocks/          # handlers MSW + dados de seed realistas
  store/          # zustand: sessão/RBAC, UI
  types/domain.ts # tipos centrais do domínio
```

## Decisões de arquitetura

- **RBAC de demonstração**: `store/session-store.ts` guarda o perfil ativo
  (Dono/Admin, Gerente, Barbeiro, Recepcionista) e deriva os itens de
  navegação visíveis — o seletor de perfil no topbar troca a visão em tempo
  real, sem exigir login real por perfil.
- **Sem login real**: `/login` navega direto para `/admin`; é uma tela de
  demonstração. A área do cliente (`/`, `/agendar`, `/conta`...) não exige
  login, conforme o fluxo de agendamento público.
- **Identidade do cliente demo**: o fluxo de agendamento público cria os
  agendamentos em nome de "Thiago Prado" (`DEMO_CLIENTE_ID` em
  `features/booking/store.ts`), o mesmo cliente usado na área logada da
  conta — mantém a demonstração coerente entre o site público e o painel.
- **Classes Tailwind sempre literais**: nunca construa nomes de classe via
  concatenação/`.replace()` em runtime — o Tailwind só gera CSS para tokens
  que aparecem como texto literal no código-fonte. Os mapas de status (ex.:
  `STATUS_META` em `components/shared/StatusPill.tsx`) expõem uma string
  completa por variante (`bg-status-agendado-bg`, `border-l-status-agendado-border`...)
  em vez de montá-las dinamicamente.
- **Design tokens**: paleta e tipografia (Marcellus + Inter) vivem como CSS
  vars em `src/index.css`, mapeadas para o namespace `--color-*` do Tailwind
  v4 (`@theme inline`) — inclui tokens dedicados para os 6 status de
  agendamento e para as cores de acento da marca.

## Estado atual

Todas as 17 telas do briefing estão implementadas:

- **Área administrativa**: Login, Dashboard, Agenda (visão dia, criação/
  cancelamento/início de atendimento), Clientes/CRM (tabela + perfil),
  Assinaturas (planos + assinantes), Serviços e Combos, Equipe/Comissões
  (com visão reduzida para o perfil Barbeiro), Comandas/Caixa, Estoque,
  Relatórios (5 abas + exportação CSV real) e Configurações (5 abas).
- **Área do cliente**: site público, wizard de agendamento (4 passos),
  pagamento PIX simulado, checkout de assinatura, e a conta logada do
  cliente (próximo agendamento, uso do ciclo, fidelidade, créditos,
  avaliação pós-atendimento, histórico).

RBAC funcional: o seletor de perfil no topbar (Dono/Admin, Gerente, Barbeiro,
Recepcionista) filtra a navegação e adapta Agenda/Equipe em tempo real.
Responsivo: a sidebar do admin colapsa automaticamente abaixo de 1024px (e
pode ser alternada manualmente); a área do cliente é mobile-first (max-width
430px centralizado).

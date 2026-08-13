# Navalha de Ouro — API (Laravel)

Backend REST da Barbearia Navalha de Ouro. Implementa **exatamente o mesmo
contrato** que o SPA em `src/frontend` já consome (os mesmos endpoints
`/api/*` e o mesmo formato JSON camelCase dos mocks MSW), então trocar do mock
para a API real é só apontar uma variável de ambiente no frontend.

## Stack

- **Laravel 13** (PHP 8.4)
- **PostgreSQL 16**
- **Laravel Sanctum** — autenticação por token
- **spatie/laravel-permission** — RBAC (dono, gerente, barbeiro, recepcao, cliente)
- **Docker + Docker Compose** — banco e API containerizados
- **PHPUnit** — testes de feature das regras de negócio

## Subindo com Docker (recomendado)

Pré-requisito: Docker Desktop rodando.

```bash
cd src/backend
docker compose up -d --build
```

Isso sobe dois containers:

- **navalha_db** — PostgreSQL 16 (porta 5432)
- **navalha_api** — a API Laravel (porta 8000)

O container da API, no primeiro boot, cria o `.env` a partir de `.env.docker`,
gera o `APP_KEY`, espera o banco ficar pronto, roda as migrations, popula os
seeders (idempotentes) e sobe o servidor em <http://localhost:8000>.

> A config da API (banco em pgsql, Faker pt_BR) mora no `.env.docker`, não no
> bloco `environment:` do compose — assim as variáveis não vazam como env de
> sistema e não atropelam o `phpunit.xml` ao rodar os testes no container.

Testar:

```bash
curl http://localhost:8000/api/barbeiros
curl "http://localhost:8000/api/agendamentos?data=$(date +%Y-%m-%d)"
```

Parar: `docker compose down` (ou `down -v` para apagar o volume do banco).

## Dados de demonstração (seed)

O seed roda em duas camadas:

1. **Núcleo canônico** (`b1`, `c1`, `s1`, `ag1`…): os mesmos nomes/preços/planos
   dos mocks do frontend, com IDs idênticos — paridade 1:1 com o SPA. É
   idempotente (`updateOrCreate`), então reaplica sem duplicar.
2. **Volume fictício** (`DadosFicticiosSeeder`): via **model factories** com
   Faker **pt_BR**, gera dados verossímeis *por cima* do núcleo — ~46 clientes
   extras (parte assinantes), ~1 mês de agenda passada (concluídos/no-show +
   bloqueios) e 2 semanas futuras, sem sobreposição por barbeiro/dia, avaliações
   ligadas aos atendimentos e comandas fechadas. Isso dá massa e tendência
   realistas ao Dashboard e aos Relatórios (KPIs calculados do banco).

O volume fictício roda **uma vez, na primeira subida** (detecta os próprios
registros pelo prefixo `f-` e não repete em reinícios) e **nunca** em produção
nem em testes. Para regerar do zero: `docker compose down -v && docker compose up -d`.

## Conectando o frontend

Por padrão o SPA usa os mocks MSW. Para consumi-lo contra esta API:

```bash
cd src/frontend
echo "VITE_API_URL=http://localhost:8000" > .env.local
npm run dev
```

Com `VITE_API_URL` definida o MSW é desligado e todas as chamadas vão para o
Laravel. O CORS já libera a origem `http://localhost:5173`.

## Endpoints

Públicos (site do cliente / agendamento sem login):

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/auth/login` | Login (retorna token Sanctum) |
| GET | `/api/barbeiros` | Equipe ativa |
| GET | `/api/servicos` | Catálogo de serviços/combos |
| GET | `/api/planos` | Planos de assinatura |
| GET | `/api/agendamentos?data=&clienteId=&barbeiroId=` | Agenda filtrada |
| POST | `/api/agendamentos` | Cria agendamento (valida conflito de horário) |
| PATCH | `/api/agendamentos/{id}` | Atualiza status/pagamento (concluir credita fidelidade) |
| DELETE | `/api/agendamentos/{id}` | Cancela (horário pago gera crédito ao cliente) |
| GET | `/api/clientes/{id}` | Perfil do cliente |
| PATCH | `/api/clientes/{id}` | Atualiza (ex.: vincular plano no checkout) |
| GET | `/api/assinantes` | Lista de assinantes |
| POST | `/api/avaliacoes` | Avaliação pós-atendimento |

Operação do painel (abertas nesta demo; proteja com `auth:sanctum` + `role:` em produção):

| Método | Rota |
|---|---|
| GET | `/api/dashboard` (KPIs agregados reais) |
| GET/POST | `/api/clientes` |
| POST/PATCH | `/api/servicos`, `/api/servicos/{id}` |
| POST/PATCH | `/api/planos`, `/api/planos/{id}` |
| PATCH | `/api/assinantes/{id}` |
| GET/PATCH | `/api/produtos`, `/api/produtos/{id}` |
| GET/PATCH | `/api/comandas`, `/api/comandas/{id}` |
| GET/POST | `/api/auth/me`, `/api/auth/logout` (Sanctum) |

## Regras de negócio implementadas

- **Anti-conflito de agenda**: `POST /agendamentos` recusa (422) horário que
  sobrepõe outro do mesmo barbeiro no dia.
- **Política de reembolso**: cancelar um horário pago devolve o valor do
  serviço como crédito na conta do cliente.
- **Fidelidade**: concluir um atendimento incrementa visitas e selos (até 10).
- **Dashboard**: KPIs (MRR, assinantes ativos, no-show, estoque baixo)
  calculados do banco.

## Decisões de arquitetura

- **Drop-in com o frontend**: as API Resources emitem JSON camelCase idêntico
  aos tipos em `src/frontend/src/types/domain.ts`, e o envelope `{ "data": ... }`
  é desligado (`JsonResource::withoutWrapping()` em `AppServiceProvider`), pois
  o SPA consome arrays crus.
- **IDs string semânticos**: chaves primárias string (trait `HasStringId`)
  permitem os IDs dos seeds (`b1`, `c1`, `p2`...) idênticos aos do mock; novos
  registros ganham um ULID.
- **Multi-tenant desde já**: todas as tabelas carregam `barbearia_id`
  (single-tenant nesta demo via `config/barbearia.php`), então evoluir depois
  é trivial.
- **Seeders espelham o mock**: os dados são os mesmos nomes/preços/planos de
  `src/frontend/src/mocks`, para paridade total entre os dois lados.
- **RBAC**: os 6 usuários de demonstração (senha `senha1234`) recebem os
  papéis do frontend; o barbeiro é vinculado ao seu registro em `barbeiros`.

## Rodando os testes

```bash
# dentro do container
docker exec navalha_api php artisan test

# ou localmente (ver phpunit.xml)
php artisan test
```

A suíte roda **isolada em SQLite `:memory:`** (`force="true"` no `phpunit.xml`),
então rodar os testes **não toca** no banco PostgreSQL nem apaga os dados
semeados. Cobrem o formato do JSON, criação de agendamento, bloqueio de
conflito e o crédito de cancelamento.

## Rodando sem Docker (opcional)

Requer PHP 8.4 + PostgreSQL local. Ajuste `.env` (`DB_HOST=127.0.0.1`) e:

```bash
composer install
php artisan migrate --seed
php artisan serve
```

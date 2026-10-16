<?php

/**
 * Opt-in standalone: PHASE7_LOCAL_PG=1 php -d extension=pdo_pgsql .../this.php
 * PostgreSQL descartável EXATO; não usa RefreshDatabase nem altera phpunit.xml.
 * Dois processos PHP, requisição real de reserva, espera de lock observada no PG.
 */
use App\Enums\TenantStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaVinculo;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Organization;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\PlanoServicoUnidade;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Memberships\MembershipManager;
use App\Support\Payments\AsaasWebhookHandler;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

$root = dirname(__DIR__, 2);
if (getenv('PHASE7_LOCAL_PG') !== '1' || file_exists($root.'/.env') || file_exists($root.'/bootstrap/cache/config.php')) {
    throw new RuntimeException('Exige opt-in PHASE7_LOCAL_PG=1, sem .env/config cache.');
}
$safeEnv = [
    'APP_ENV' => 'testing', 'APP_KEY' => 'base64:'.base64_encode('01234567890123456789012345678901'),
    'DB_CONNECTION' => 'pgsql', 'DB_URL' => '', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => '55437',
    'DB_DATABASE' => 'navalha_fase7_tests', 'DB_USERNAME' => 'navalha_fase7', 'DB_PASSWORD' => '',
    'DB_SSLMODE' => 'disable', 'DB_EMULATE_PREPARES' => 'true', 'CACHE_STORE' => 'array',
    'QUEUE_CONNECTION' => 'sync', 'SESSION_DRIVER' => 'array', 'MAIL_MAILER' => 'array',
    'TENANT_DOMAIN' => 'phase7.test', 'TENANT_LOCAL_SUBDOMAIN' => '',
];
foreach ($safeEnv as $key => $value) {
    putenv($key.'='.$value);
    $_ENV[$key] = $_SERVER[$key] = $value;
}
require $root.'/vendor/autoload.php';
$app = require $root.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $error): never {
    fwrite(STDERR, $error->getMessage().PHP_EOL.$error->getTraceAsString().PHP_EOL);
    exit(1);
});
$connection = config('database.connections.pgsql');
if ($connection['host'] !== '127.0.0.1' || (string) $connection['port'] !== '55437'
    || $connection['database'] !== 'navalha_fase7_tests' || ! empty($connection['url'])) {
    throw new RuntimeException('Conexão fora do banco local descartável recusada.');
}
Http::preventStrayRequests();
Http::fake(['*' => Http::response(['deleted' => true])]);
Mail::fake();
Carbon::setTestNow(Carbon::parse('2026-10-15 12:00:00', 'America/Sao_Paulo'));

function ensure(bool $ok, string $message): void
{
    if (! $ok) {
        throw new RuntimeException($message);
    }
}

function waitUntil(callable $ready, string $message): void
{
    $deadline = microtime(true) + 25;
    while (! $ready()) {
        if (microtime(true) > $deadline) {
            throw new RuntimeException($message);
        }
        usleep(20_000);
    }
}

if (($argv[1] ?? '') === 'worker') {
    $context = json_decode(file_get_contents($argv[2]), true, flags: JSON_THROW_ON_ERROR);
    $directory = $context['directory'];
    $label = $context['label'];
    file_put_contents($directory.'/'.$label.'.pid', (string) DB::selectOne('select pg_backend_pid() as pid')->pid);
    $paused = false;
    DB::listen(function ($query) use ($context, $directory, &$paused) {
        if (! $context['hold'] || $paused || ! str_contains(strtolower($query->sql), 'for update')
            || ! str_contains($query->sql, '"'.$context['lockTable'].'"')
            || ! in_array($context['lockId'], $query->bindings, true)) {
            return;
        }
        $paused = true;
        file_put_contents($directory.'/locked', '1');
        waitUntil(fn () => file_exists($directory.'/release'), 'Release não chegou.');
    });
    $tenant = Tenant::findOrFail($context['tenant']);
    app(CurrentTenant::class)->set($tenant);
    if ($context['operation'] === 'reserve') {
        $request = Request::create('http://'.$tenant->subdomain.'.phase7.test/api/agendamentos', 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_AUTHORIZATION' => 'Bearer '.$context['token'],
        ], json_encode($context['payload'], JSON_THROW_ON_ERROR));
        $kernel = app(HttpKernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);
        $result = ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true)];
    } elseif ($context['operation'] === 'webhook') {
        app(CurrentTenant::class)->forget();
        app(AsaasWebhookHandler::class)->handle($context['payload']);
        $result = ['status' => 200];
    } elseif ($context['operation'] === 'cancel') {
        MembershipManager::for($tenant)->cancel(Cliente::findOrFail($context['cliente']), Assinatura::findOrFail($context['assinatura']));
        $result = ['status' => 200];
    } else {
        // Reproduz F2: plano local inserido/revogação não commitados enquanto a
        // reserva vê o conjunto local vazio. A reserva deve esperar Cliente.
        DB::transaction(function () use ($context) {
            Cliente::whereKey($context['cliente'])->lockForUpdate()->firstOrFail();
            AssinaturaVinculo::where('cliente_id', $context['cliente'])->update(['revogado_em' => now(), 'revogado_motivo' => 'fixture_race']);
            $plan = Plano::create(['nome' => 'Local concorrente', 'preco_mensal' => 70, 'ciclo' => 'mensal']);
            Assinatura::create(['cliente_id' => $context['cliente'], 'plano_id' => $plan->id, 'status' => 'ativo']);
        });
        $result = ['status' => 200];
    }
    file_put_contents($directory.'/'.$label.'.result', json_encode($result, JSON_THROW_ON_ERROR));
    exit(0);
}

// Aditiva somente, nunca fresh/wipe; o guard acima vale antes do primeiro SQL.
$app->make(Kernel::class)->call('migrate', ['--force' => true, '--no-interaction' => true]);
ensure(DB::selectOne('select current_database() as db')->db === 'navalha_fase7_tests', 'Banco incorreto.');

function fixture(): array
{
    $prefix = 'pg7'.strtolower(Str::random(10));
    $organization = Organization::create(['nome' => $prefix, 'status' => Organization::STATUS_ACTIVE]);
    $tenants = $clients = $services = $barbers = $tokens = [];
    for ($i = 0; $i < 3; $i++) {
        $tenant = Tenant::create([
            'id' => $prefix.$i, 'nome' => $prefix.$i, 'subdomain' => $prefix.$i,
            'timezone' => 'America/Sao_Paulo', 'status' => TenantStatus::Active,
            'horarios' => array_fill(0, 7, ['aberto' => true, 'abre' => '00:00', 'fecha' => '23:59']),
        ]);
        $tenant->forceFill(['organization_id' => $organization->id])->save();
        app(CurrentTenant::class)->set($tenant);
        $client = Cliente::factory()->create();
        $service = Servico::create(['nome' => 'Corte', 'duracao_min' => 30, 'preco' => 40, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true]);
        $barber = Barbeiro::create([
            'nome' => 'Barbeiro', 'iniciais' => 'BB', 'cor' => '#C9A227', 'especialidades' => 'Corte',
            'horario' => 'Todos os dias', 'ativo' => true, 'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 0, 'fim_min' => 1440,
        ]);
        $tenants[] = $tenant;
        $clients[] = $client;
        $services[] = $service;
        $barbers[] = $barber;
        $tokens[] = $client->createToken('pg7-local')->plainTextToken;
    }
    $organization->forceFill(['primary_tenant_id' => $tenants[0]->id])->save();
    app(CurrentTenant::class)->set($tenants[0]);
    $plan = Plano::create(['nome' => 'Último uso', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
    $plan->itens()->create(['servico_id' => $services[0]->id, 'servico_nome' => 'Corte', 'quantidade' => 1]);
    $subscription = Assinatura::create([
        'cliente_id' => $clients[0]->id, 'plano_id' => $plan->id, 'status' => 'ativo', 'provider' => 'asaas',
        'provider_subscription_id' => 'sub_'.$prefix, 'billing_cycle' => 'mensal', 'contracted_price' => 99,
        'ciclo_pago_em' => '2026-10-01', 'ciclo_pago_ate' => '2026-11-01', 'ciclo_pagamento_id' => 'pay_'.$prefix,
    ]);
    PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'fake', 'status' => 'active', 'credit_card_enabled' => true]);
    for ($i = 1; $i < 3; $i++) {
        PlanoServicoUnidade::create([
            'tenant_id' => $tenants[0]->id, 'plano_id' => $plan->id, 'servico_origem_id' => $services[0]->id,
            'unidade_tenant_id' => $tenants[$i]->id, 'servico_local_id' => $services[$i]->id,
        ]);
        AssinaturaVinculo::create([
            'assinatura_id' => $subscription->id, 'origem_tenant_id' => $tenants[0]->id,
            'tenant_id' => $tenants[$i]->id, 'cliente_id' => $clients[$i]->id, 'vinculado_em' => now(),
        ]);
    }

    return compact('tenants', 'clients', 'services', 'barbers', 'tokens', 'subscription');
}

function reservation(array $f, int $i): array
{
    return [
        'operation' => 'reserve', 'tenant' => $f['tenants'][$i]->id, 'token' => $f['tokens'][$i],
        'payload' => ['servicoId' => $f['services'][$i]->id, 'servicoNome' => 'Corte',
            'barbeiroId' => $f['barbers'][$i]->id, 'data' => '2026-10-20', 'inicioMin' => 600,
            'duracaoMin' => 30, 'formaPagamento' => 'plano'],
    ];
}

function race(array $first, array $second, string $table, string $id): array
{
    $directory = sys_get_temp_dir().'/phase7-pg-'.Str::random(12);
    mkdir($directory);
    $processes = [];
    try {
        foreach (['a' => $first, 'b' => $second] as $label => $context) {
            $file = $directory.'/'.$label.'.json';
            file_put_contents($file, json_encode($context + ['directory' => $directory, 'label' => $label,
                'hold' => $label === 'a', 'lockTable' => $table, 'lockId' => $id], JSON_THROW_ON_ERROR));
            $processes[$label] = new Process([PHP_BINARY, '-d', 'extension_dir='.ini_get('extension_dir'), '-d', 'extension=pdo_pgsql', __FILE__, 'worker', $file], dirname(__DIR__, 2));
            $processes[$label]->setTimeout(45);
        }
        $processes['a']->start();
        waitUntil(fn () => file_exists($directory.'/locked') || ! $processes['a']->isRunning(), 'Primeiro processo não travou.');
        ensure(file_exists($directory.'/locked'), 'A falhou: '.$processes['a']->getErrorOutput().$processes['a']->getOutput());
        $processes['b']->start();
        waitUntil(fn () => file_exists($directory.'/b.pid'), 'B não iniciou.');
        $pidB = (int) file_get_contents($directory.'/b.pid');
        waitUntil(fn () => DB::selectOne("select count(*) as n from pg_stat_activity where pid = ? and wait_event_type = 'Lock'", [$pidB])->n > 0
            || ! $processes['b']->isRunning(), 'B não disputou o lock.');
        ensure($processes['b']->isRunning(), 'B terminou sem disputa: '.$processes['b']->getErrorOutput().$processes['b']->getOutput());
        file_put_contents($directory.'/release', '1');
        foreach ($processes as $label => $process) {
            $process->wait();
            ensure($process->isSuccessful(), $label.' falhou: '.$process->getErrorOutput().$process->getOutput());
        }

        return ['a' => json_decode(file_get_contents($directory.'/a.result'), true),
            'b' => json_decode(file_get_contents($directory.'/b.result'), true),
            'pids' => [(int) file_get_contents($directory.'/a.pid'), $pidB], 'lockObserved' => true];
    } finally {
        file_put_contents($directory.'/release', '1');
        foreach ($processes as $process) {
            if ($process->isRunning()) {
                $process->stop();
            }
        }
        foreach (glob($directory.'/*') as $file) {
            unlink($file);
        }
        rmdir($directory);
    }
}

$results = [];
for ($iteration = 0; $iteration < 3; $iteration++) {
    $f = fixture();
    $r = race(reservation($f, 1), reservation($f, 2), 'assinaturas', $f['subscription']->id);
    ensure($r['a']['status'] === 201 && $r['b']['status'] === 422, 'Último uso: '.json_encode($r));
    ensure(Agendamento::withoutGlobalScopes()->where('assinatura_id', $f['subscription']->id)->count() === 1, 'Consumo excedido.');
    app(CurrentTenant::class)->set($f['tenants'][0]);
    $balance = app(MembershipEntitlementService::class)->forService($f['clients'][0], $f['services'][0]->id, '2026-10-20');
    ensure($balance['used'] === 1 && $balance['remaining'] === 0, 'Saldo inconsistente.');
    $results[] = ['case' => 'ultimo_uso_duas_filiais', 'pids' => $r['pids'], 'statuses' => [201, 422], 'lockObserved' => true, 'used' => 1, 'remaining' => 0];
}
$f = fixture();
$r = race(['operation' => 'local-create', 'tenant' => $f['tenants'][1]->id, 'cliente' => $f['clients'][1]->id], reservation($f, 1), 'clientes', $f['clients'][1]->id);
ensure($r['b']['status'] === 422, 'Reserva ignorou plano local concorrente.');
ensure(Agendamento::withoutGlobalScopes()->where('assinatura_id', $f['subscription']->id)->count() === 0, 'Reserva F2 indevida.');
$results[] = ['case' => 'F2_cliente_vinculo_releitura', 'pids' => $r['pids'], 'lockObserved' => true, 'reserveStatus' => 422];

function webhook(array $f, string $date): array
{
    return ['operation' => 'webhook', 'tenant' => $f['tenants'][0]->id,
        'payload' => ['id' => (string) Str::ulid(), 'event' => 'PAYMENT_CONFIRMED',
            'payment' => ['id' => 'pay_'.Str::random(12), 'subscription' => $f['subscription']->provider_subscription_id,
                'status' => 'CONFIRMED', 'confirmedDate' => $date, 'value' => 99, 'billingType' => 'CREDIT_CARD']]];
}
$f = fixture();
$r = race(webhook($f, '2026-11-01'), webhook($f, '2026-10-15'), 'assinaturas', $f['subscription']->id);
ensure($f['subscription']->fresh()->ciclo_pago_em->toDateString() === '2026-11-01', 'Webhook regrediu âncora.');
$results[] = ['case' => 'confirmacoes_charges_distintas', 'pids' => $r['pids'], 'lockObserved' => true, 'cycleStart' => '2026-11-01'];
$f = fixture();
$r = race(['operation' => 'cancel', 'tenant' => $f['tenants'][0]->id,
    'cliente' => $f['clients'][0]->id, 'assinatura' => $f['subscription']->id], webhook($f, '2026-11-01'), 'assinaturas', $f['subscription']->id);
ensure($f['subscription']->fresh()->status === 'cancelado', 'Confirmação reativou cancelada.');
ensure($f['subscription']->fresh()->ciclo_pago_em->toDateString() === '2026-11-01', 'Pagamento não preservou ciclo da cancelada.');
$results[] = ['case' => 'cancelamento_vs_confirmacao', 'pids' => $r['pids'], 'lockObserved' => true, 'status' => 'cancelado'];
echo json_encode(['result' => 'passed', 'database' => '127.0.0.1:55437/navalha_fase7_tests', 'cases' => $results], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE).PHP_EOL;

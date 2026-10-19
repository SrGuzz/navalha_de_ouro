<?php

/**
 * Opt-in disposable PostgreSQL only: BUG007_LOCAL_PG=1 php this.php.
 * Real HTTP kernel, separate PHP processes, simulated provider, observed PG locks.
 * No .env/config cache, no external HTTP, no migrate:fresh or application seeders.
 */
use App\Enums\PaymentStatus;
use App\Enums\TenantStatus;
use App\Events\PaymentPaid;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\PaymentRefundOperation;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentRefundService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;
use Symfony\Component\Process\Process;

$root = dirname(__DIR__, 2);
if (getenv('BUG007_LOCAL_PG') !== '1' || file_exists($root.'/.env') || file_exists($root.'/bootstrap/cache/config.php')) {
    throw new RuntimeException('Requires BUG007_LOCAL_PG=1 and no .env/config cache.');
}
$safeEnv = [
    'APP_ENV' => 'testing', 'APP_DEBUG' => 'false',
    'APP_KEY' => 'base64:'.base64_encode('01234567890123456789012345678901'),
    'DB_CONNECTION' => 'pgsql', 'DB_URL' => '', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => '55439',
    'DB_DATABASE' => 'navalha_bug007_tests', 'DB_USERNAME' => 'navalha_bug007', 'DB_PASSWORD' => '',
    'DB_SSLMODE' => 'disable', 'DB_EMULATE_PREPARES' => 'true',
    'CACHE_STORE' => 'array', 'QUEUE_CONNECTION' => 'sync', 'SESSION_DRIVER' => 'array', 'MAIL_MAILER' => 'array',
    'TENANT_DOMAIN' => 'bug007.test', 'TENANT_LOCAL_SUBDOMAIN' => '',
    'ASAAS_WEBHOOK_TOKEN' => 'bug007-local-webhook', 'LOG_CHANNEL' => 'stderr',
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
if (config('database.default') !== 'pgsql' || $connection['host'] !== '127.0.0.1'
    || (string) $connection['port'] !== '55439' || $connection['database'] !== 'navalha_bug007_tests'
    || $connection['username'] !== 'navalha_bug007' || ! empty($connection['url'])) {
    throw new RuntimeException('Refusing connection outside exact disposable local database.');
}
ensure(DB::selectOne('select current_database() as db')->db === 'navalha_bug007_tests', 'Wrong database.');
Http::preventStrayRequests();
Mail::fake();
Carbon::setTestNow(Carbon::parse('2026-10-19 12:00:00', 'America/Sao_Paulo'));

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

function httpRequest(array $context, string $method, string $path, array $payload, bool $webhook = false): array
{
    $headers = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'];
    $headers[$webhook ? 'HTTP_ASAAS_ACCESS_TOKEN' : 'HTTP_AUTHORIZATION'] = $webhook
        ? 'bug007-local-webhook' : 'Bearer '.$context['token'];
    $request = Request::create('http://'.$context['subdomain'].'.bug007.test'.$path, $method, [], [], [], $headers,
        json_encode($payload, JSON_THROW_ON_ERROR));
    $kernel = app(HttpKernel::class);
    $response = $kernel->handle($request);
    $kernel->terminate($request, $response);

    return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true)];
}

if (($argv[1] ?? '') === 'worker') {
    $context = json_decode(file_get_contents($argv[2]), true, flags: JSON_THROW_ON_ERROR);
    $directory = $context['directory'];
    $label = $context['label'];
    file_put_contents($directory.'/'.$label.'.pid', (string) DB::selectOne('select pg_backend_pid() as pid')->pid);
    app(CurrentTenant::class)->set(Tenant::findOrFail($context['tenant']));
    Event::listen(PaymentPaid::class, fn () => file_put_contents($directory.'/paid-events', "paid\n", FILE_APPEND | LOCK_EX));
    Http::fake(function ($request) use ($context, $directory, $label) {
        ensure(str_contains($request->url(), '/payments/'), 'Unexpected simulated provider URL.');
        file_put_contents($directory.'/http', $request->method()."\n", FILE_APPEND | LOCK_EX);
        if ($request->method() === 'POST') {
            ensure(str_ends_with($request->url(), '/refund'), 'Unexpected POST.');
            ensure(DB::transactionLevel() === 0, 'Provider POST was enclosed in transaction.');
            file_put_contents($directory.'/'.$label.'.http-entered', 'committed-before-post');
            if ($context['holdHttp'] ?? false) {
                waitUntil(fn () => file_exists($directory.'/release'), 'Provider barrier release missing.');
            }
        } else {
            ensure($request->method() === 'GET', 'Only GET/POST refund fakes permitted.');
        }
        $done = ($context['operation'] ?? '') === 'recover';

        return Http::response(['id' => $context['providerPayment'], 'status' => $done ? 'REFUNDED' : 'RECEIVED',
            'refunds' => [['status' => $done ? 'DONE' : 'PENDING', 'value' => 50]]]);
    });
    $paused = $faulted = false;
    $locks = [];
    DB::listen(function ($query) use ($context, $directory, $label, &$paused, &$faulted, &$locks) {
        $sql = strtolower($query->sql);
        if (str_contains($sql, 'for update')) {
            $locks[] = str_contains($sql, '"agendamentos"') ? 'A' : (str_contains($sql, '"payments"') ? 'P' : 'other');
            file_put_contents($directory.'/'.$label.'.locks', json_encode($locks));
            if (($context['holdLock'] ?? false) && ! $paused && str_contains($sql, '"agendamentos"')
                && in_array($context['appointment'], $query->bindings, true)) {
                $paused = true;
                file_put_contents($directory.'/locked', 'A');
                waitUntil(fn () => file_exists($directory.'/release'), 'Lock release missing.');
            }
        }
        if (($context['faultFinalize'] ?? false) && ! $faulted && str_starts_with($sql, 'update "agendamentos"')
            && in_array('cancelado', $query->bindings, true)) {
            $faulted = true;
            file_put_contents($directory.'/fault-injected', 'appointment update executed, transaction must roll back');
            throw new RuntimeException('BUG007 simulated local finalization failure');
        }
    });
    if ($context['operation'] === 'cancel') {
        $result = httpRequest($context, 'PATCH', '/api/agendamentos/'.$context['appointment'], ['status' => 'cancelado']);
    } elseif ($context['operation'] === 'recover') {
        app(PaymentRefundService::class)->reconcile(Payment::findOrFail($context['payment']));
        $result = ['status' => 200];
    } else {
        app(CurrentTenant::class)->forget();
        $done = $context['operation'] === 'complete';
        $payload = ['id' => (string) Str::ulid(), 'event' => $done ? 'PAYMENT_REFUNDED' : 'PAYMENT_REFUND_IN_PROGRESS',
            'payment' => ['id' => $context['providerPayment'], 'status' => $done ? 'REFUNDED' : 'RECEIVED',
                'refunds' => [['status' => $done ? 'DONE' : 'PENDING', 'value' => 50]]]];
        $result = httpRequest($context, 'POST', '/api/webhooks/payments/asaas', $payload, true);
        if (! $done) {
            $result['latePaid'] = httpRequest($context, 'POST', '/api/webhooks/payments/asaas',
                ['id' => (string) Str::ulid(), 'event' => 'PAYMENT_RECEIVED',
                    'payment' => ['id' => $context['providerPayment'], 'status' => 'RECEIVED']], true);
        }
    }
    file_put_contents($directory.'/'.$label.'.result', json_encode($result, JSON_THROW_ON_ERROR));
    exit(0);
}

// All migrations are additive on this named disposable database only. Exercise
// down/up exclusively for the two new empty tables, before any runner fixture.
ensure($app->make(Kernel::class)->call('migrate', ['--force' => true, '--no-interaction' => true]) === 0, 'Migrate failed.');
$roundTrip = DB::table('payment_refund_operations')->count() === 0 && DB::table('payment_refund_movements')->count() === 0;
if ($roundTrip) {
    $migration = require $root.'/database/migrations/2026_10_18_160000_create_payment_refund_operations.php';
    $migration->down();
    ensure(! Schema::hasTable('payment_refund_operations') && ! Schema::hasTable('payment_refund_movements'), 'New tables down failed.');
    $migration->up();
    ensure(Schema::hasTable('payment_refund_operations') && Schema::hasTable('payment_refund_movements'), 'New tables up failed.');
}
$constraints = DB::select("select conname, contype from pg_constraint where conrelid in ('payment_refund_operations'::regclass, 'payment_refund_movements'::regclass)");
ensure(count(array_filter($constraints, fn ($c) => $c->contype === 'f')) === 4, 'Expected four new FKs.');
ensure(count(array_filter($constraints, fn ($c) => $c->contype === 'u')) === 2, 'Expected payment and cumulative unique constraints.');

function fixture(): array
{
    $prefix = 'pg007'.strtolower(Str::random(10));
    $tenant = Tenant::create(['id' => $prefix, 'nome' => $prefix, 'subdomain' => $prefix,
        'timezone' => 'America/Sao_Paulo', 'status' => TenantStatus::Active, 'auto_confirm_after_payment' => true]);
    app(CurrentTenant::class)->set($tenant);
    Role::findOrCreate('dono', 'web');
    $user = User::factory()->create();
    $user->syncRoles(['dono']);
    $token = $user->createToken('bug007-pg-local')->plainTextToken;
    $client = Cliente::factory()->create(['creditos' => 0]);
    $barber = Barbeiro::create(['nome' => 'Local', 'iniciais' => 'BB', 'cor' => '#C9A227', 'ativo' => true,
        'especialidades' => 'Corte', 'horario' => 'Todos os dias', 'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6],
        'inicio_min' => 480, 'fim_min' => 1200]);
    $account = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'fake-local-only', 'status' => 'active']);
    $appointment = Agendamento::create(['cliente_id' => $client->id, 'barbeiro_id' => $barber->id, 'servico_nome' => 'Corte',
        'data' => '2026-10-25', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'confirmado', 'pago' => true, 'forma_pagamento' => 'pix']);
    $payment = Payment::create(['agendamento_id' => $appointment->id, 'cliente_id' => $client->id,
        'payment_account_id' => $account->id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_'.$prefix,
        'amount' => '50.00', 'platform_fee' => '0.00', 'net_amount' => '50.00', 'method' => 'pix',
        'status' => PaymentStatus::Paid, 'paid_at' => now()->subDay()]);

    return ['tenant' => $tenant->id, 'subdomain' => $tenant->subdomain, 'token' => $token,
        'appointment' => $appointment->id, 'payment' => $payment->id, 'client' => $client->id,
        'providerPayment' => $payment->provider_payment_id];
}

function processFor(array $context, string $directory, string $label): Process
{
    $file = $directory.'/'.$label.'.json';
    file_put_contents($file, json_encode($context + ['directory' => $directory, 'label' => $label], JSON_THROW_ON_ERROR));
    $process = new Process([PHP_BINARY, '-d', 'extension_dir='.ini_get('extension_dir'), '-d', 'extension=pdo_pgsql', __FILE__, 'worker', $file], dirname(__DIR__, 2));
    $process->setTimeout(45);

    return $process;
}

function finishProcess(Process $process, string $directory, string $label): array
{
    $process->wait();
    ensure($process->isSuccessful(), $label.' process failed: '.$process->getErrorOutput().$process->getOutput());

    return json_decode(file_get_contents($directory.'/'.$label.'.result'), true, flags: JSON_THROW_ON_ERROR);
}

function race(array $first, array $second, string $directory): array
{
    $a = processFor($first + ['holdLock' => true], $directory, 'a');
    $b = processFor($second, $directory, 'b');
    try {
        $a->start();
        waitUntil(fn () => file_exists($directory.'/locked') || ! $a->isRunning(), 'A did not reach appointment lock.');
        ensure(file_exists($directory.'/locked'), 'A failed before lock: '.$a->getErrorOutput());
        $b->start();
        waitUntil(fn () => file_exists($directory.'/b.pid') || ! $b->isRunning(), 'B did not connect.');
        ensure(file_exists($directory.'/b.pid'), 'B failed before connect: '.$b->getErrorOutput());
        $pid = (int) file_get_contents($directory.'/b.pid');
        waitUntil(fn () => DB::selectOne("select count(*) as n from pg_stat_activity where pid = ? and wait_event_type = 'Lock'", [$pid])->n > 0
            || ! $b->isRunning(), 'B did not wait on PG lock.');
        ensure($b->isRunning(), 'B ended without lock wait: '.$b->getErrorOutput().$b->getOutput());
        $wait = DB::selectOne('select wait_event_type, wait_event, query from pg_stat_activity where pid = ?', [$pid]);
        ensure($wait->wait_event_type === 'Lock' && str_contains($wait->query, 'agendamentos'), 'Expected real appointment lock wait.');
        file_put_contents($directory.'/release', '1');

        return ['a' => finishProcess($a, $directory, 'a'), 'b' => finishProcess($b, $directory, 'b'),
            'pids' => [(int) file_get_contents($directory.'/a.pid'), $pid], 'lockObserved' => $wait->wait_event_type];
    } finally {
        file_put_contents($directory.'/release', '1');
        foreach ([$a, $b] as $process) {
            if ($process->isRunning()) {
                $process->stop();
            }
        }
    }
}

function countHttp(string $directory, string $method): int
{
    return file_exists($directory.'/http') ? count(array_filter(file($directory.'/http', FILE_IGNORE_NEW_LINES), fn ($line) => $line === $method)) : 0;
}

$directories = $results = [];
try {
    $directory = sys_get_temp_dir().'/bug007-pg-'.Str::random(12);
    mkdir($directory);
    $directories[] = $directory;
    $f = fixture();
    $r = race($f + ['operation' => 'cancel'], $f + ['operation' => 'cancel'], $directory);
    ensure($r['a']['status'] === 200 && $r['b']['status'] === 200, 'Cancel race response: '.json_encode($r));
    ensure(countHttp($directory, 'POST') === 1, 'Concurrent cancellation duplicated POST.');
    ensure(PaymentRefundOperation::where('payment_id', $f['payment'])->count() === 1, 'Duplicate operation.');
    ensure(Agendamento::findOrFail($f['appointment'])->status === 'cancelado', 'Cancellation not finalized.');
    ensure((float) Cliente::findOrFail($f['client'])->creditos === 0.0, 'Cancellation created credit.');
    $locks = json_decode(file_get_contents($directory.'/a.locks'), true);
    ensure(array_slice($locks, 0, 2) === ['A', 'P'], 'Claim did not lock A then P.');
    $results[] = ['case' => 'cancel_cancel', 'pids' => $r['pids'], 'lockObserved' => 'Lock', 'claimLocks' => ['A', 'P'], 'posts' => 1];

    $directory = sys_get_temp_dir().'/bug007-pg-'.Str::random(12);
    mkdir($directory);
    $directories[] = $directory;
    $f = fixture();
    $a = processFor($f + ['operation' => 'cancel', 'holdHttp' => true, 'faultFinalize' => true], $directory, 'a');
    try {
        $a->start();
        waitUntil(fn () => file_exists($directory.'/a.http-entered') || ! $a->isRunning(), 'POST barrier missing.');
        ensure(file_exists($directory.'/a.http-entered'), 'A failed before HTTP: '.$a->getErrorOutput());
        // Independent parent connection sees claim while provider POST is paused.
        $op = PaymentRefundOperation::where('payment_id', $f['payment'])->firstOrFail();
        ensure($op->status === 'requested' && $op->intent !== null && DB::transactionLevel() === 0, 'Claim not durably committed.');
        file_put_contents($directory.'/release', '1');
        $r = finishProcess($a, $directory, 'a');
        ensure($r['status'] === 500 && file_exists($directory.'/fault-injected'), 'Finalization fault was not exercised.');
    } finally {
        file_put_contents($directory.'/release', '1');
        if ($a->isRunning()) {
            $a->stop();
        }
    }
    ensure(Agendamento::findOrFail($f['appointment'])->status === 'confirmado', 'Failed local transaction was not rolled back.');
    ensure($op->fresh()->accepted_at !== null && $op->fresh()->finalized_at === null, 'Accepted durable result was lost.');
    $b = processFor($f + ['operation' => 'recover'], $directory, 'b');
    $b->start();
    finishProcess($b, $directory, 'b');
    ensure($op->fresh()->status === 'completed' && $op->fresh()->finalized_at !== null, 'GET recovery did not finalize.');
    ensure(Agendamento::findOrFail($f['appointment'])->status === 'cancelado', 'Recovery failed to cancel appointment.');
    ensure(countHttp($directory, 'POST') === 1 && countHttp($directory, 'GET') === 1, 'Recovery was not GET-only.');
    $results[] = ['case' => 'claim_commit_finalization_rollback_get_recovery', 'posts' => 1, 'gets' => 1,
        'postOutsideTransaction' => true, 'claimVisibleFromIndependentConnection' => true, 'injectedHttpStatus' => 500];

    $directory = sys_get_temp_dir().'/bug007-pg-'.Str::random(12);
    mkdir($directory);
    $directories[] = $directory;
    $f = fixture();
    $seed = processFor($f + ['operation' => 'cancel'], $directory, 'seed');
    $seed->start();
    ensure(finishProcess($seed, $directory, 'seed')['status'] === 200, 'Pending fixture cancel failed.');
    $r = race($f + ['operation' => 'complete'], $f + ['operation' => 'pending'], $directory);
    ensure($r['a']['status'] === 200 && $r['b']['status'] === 200 && $r['b']['latePaid']['status'] === 200, 'Webhook kernel response: '.json_encode($r));
    $payment = Payment::findOrFail($f['payment']);
    ensure($payment->status === PaymentStatus::Refunded && $payment->refunded_at !== null, 'Pending/latePaid regressed completed refund.');
    ensure($payment->refundOperation->status === 'completed' && $payment->refundOperation->confirmed_amount === '50.00', 'Refund fact regressed.');
    ensure($payment->refundOperation->movements()->count() === 1 && (float) $payment->refundOperation->movements()->sum('amount') === 50.0, 'Duplicate refund money movement.');
    ensure(! file_exists($directory.'/paid-events') && (float) Cliente::findOrFail($f['client'])->creditos === 0.0, 'Late paid event or duplicate credit.');
    ensure(countHttp($directory, 'POST') === 1, 'Webhook caused additional refund POST.');
    $results[] = ['case' => 'completed_pending_late_paid', 'pids' => $r['pids'], 'lockObserved' => 'Lock',
        'status' => 'refunded', 'movements' => 1, 'confirmed' => '50.00', 'credit' => '0.00', 'paymentPaidEvents' => 0];

    echo json_encode(['result' => 'passed', 'database' => '127.0.0.1:55439/navalha_bug007_tests',
        'migration' => ['roundTrip' => $roundTrip, 'foreignKeys' => 4, 'uniques' => 2], 'cases' => $results], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE).PHP_EOL;
} finally {
    foreach ($directories as $directory) {
        foreach (glob($directory.'/*') as $file) {
            unlink($file);
        }
        rmdir($directory);
    }
}

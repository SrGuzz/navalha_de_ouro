<?php

// Local-only concurrency evidence. No credentials, remote endpoints or env files.
use App\Enums\TenantStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\Plano;
use App\Models\Servico;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Contracts\Console\Kernel as ConsoleKernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Spatie\Permission\Models\Role;
use Symfony\Component\Process\Process;

$backend = dirname(__DIR__, 2);
if (getenv('PROFESSIONALS_LOCAL_PG') !== '1' || is_file($backend.'/.env') || is_file($backend.'/bootstrap/cache/config.php')) {
    throw new RuntimeException('Explicit local opt-in and no env/config cache required.');
}
require $backend.'/vendor/autoload.php';
$schema = $argv[2] ?? 'prof_'.bin2hex(random_bytes(6));
if (! preg_match('/^prof_[0-9a-f]{12}$/D', $schema)) {
    throw new RuntimeException('Invalid isolated schema.');
}
foreach (['APP_ENV' => 'testing', 'APP_KEY' => 'base64:MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=', 'DB_URL' => '', 'DB_CONNECTION' => 'pgsql', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => '55443', 'DB_DATABASE' => 'navalha_professionals_tests', 'DB_USERNAME' => 'navalha_professionals', 'DB_PASSWORD' => '', 'CACHE_STORE' => 'array', 'SESSION_DRIVER' => 'array', 'QUEUE_CONNECTION' => 'sync', 'MAIL_MAILER' => 'array'] as $key => $value) {
    putenv($key.'='.$value);
    $_ENV[$key] = $_SERVER[$key] = $value;
}
$app = require $backend.'/bootstrap/app.php';
$app->make(ConsoleKernel::class)->bootstrap();
set_exception_handler(function (Throwable $e) {
    fwrite(STDERR, get_class($e).': '.$e->getMessage().PHP_EOL);
    exit(1);
});
config(['database.default' => 'pgsql', 'database.connections.pgsql' => ['driver' => 'pgsql', 'url' => null, 'host' => '127.0.0.1', 'port' => 55443, 'database' => 'navalha_professionals_tests', 'username' => 'navalha_professionals', 'password' => '', 'charset' => 'utf8', 'prefix' => '', 'search_path' => $schema, 'sslmode' => 'disable', 'options' => [PDO::ATTR_EMULATE_PREPARES => true]], 'cache.default' => 'array', 'session.driver' => 'array', 'queue.default' => 'sync', 'mail.default' => 'array', 'tenant.domain' => 'navalha.test', 'tenant.local_subdomain' => null, 'tenant.https' => true]);
DB::purge('pgsql');
$identity = DB::selectOne('select current_database() as db, current_user as usr');
if ($identity->db !== 'navalha_professionals_tests' || $identity->usr !== 'navalha_professionals') {
    throw new RuntimeException('Wrong local DB identity.');
}
Carbon::setTestNow(Carbon::parse('2026-10-19 08:00', 'America/Sao_Paulo'));
Http::preventStrayRequests();
function check(bool $ok, string $message): void
{
    if (! $ok) {
        throw new RuntimeException($message);
    }
}
function awaitFile(string $path): void
{
    $deadline = microtime(true) + 40;
    while (! is_file($path)) {
        check(microtime(true) < $deadline, 'Barrier timeout '.$path);
        usleep(10000);
    }
}
function qaRequest(string $method, string $path, string $token, array $body = []): array
{
    app(CurrentTenant::class)->forget();
    app('auth')->forgetGuards();
    $r = Request::create('https://qa.navalha.test'.$path, $method, [], [], [], ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json', 'HTTP_AUTHORIZATION' => 'Bearer '.$token], json_encode($body));
    $k = app(HttpKernel::class);
    $response = $k->handle($r);
    $k->terminate($r, $response);

    return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true)];
}
if (($argv[1] ?? '') === 'worker') {
    $data = json_decode(file_get_contents($argv[3]), true, flags: JSON_THROW_ON_ERROR);
    $role = $argv[4];
    $holder = $role === 'holder';
    $paused = false;
    DB::selectOne("select set_config('application_name', ?, false)", [$schema.'.'.$role]);
    DB::listen(function ($q) use ($data, $holder, &$paused) {
        if ($holder && ! $paused && str_contains($q->sql, 'from "assinaturas"') && str_contains($q->sql, 'for update')) {
            $paused = true;
            touch($data['barrier'].'.locked');
            awaitFile($data['barrier'].'.release');
        }
    });
    $payload = $data[$holder ? 'a' : 'b'];
    echo json_encode(qaRequest($data[$holder ? 'methodA' : 'methodB'] ?? $data['method'] ?? 'POST', $data[$holder ? 'pathA' : 'pathB'] ?? '/api/agendamentos', $data['token'], $payload));
    exit;
}
$dir = __DIR__.'/'.$schema;
check(! file_exists($dir), 'Unexpected directory');
mkdir($dir);
$processes = [];
DB::statement('CREATE SCHEMA '.$schema);
try {
    check(Artisan::call('migrate', ['--force' => true]) === 0, 'Migrations failed locally');
    check(Artisan::call('migrate:rollback', ['--force' => true, '--step' => 1]) === 0, 'Empty feature rollback failed');
    $tenant = Tenant::create(['id' => 'qa', 'nome' => 'QA', 'subdomain' => 'qa', 'status' => TenantStatus::Active, 'timezone' => 'America/Sao_Paulo', 'horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 0, 'fimMin' => 1440])]);
    app(CurrentTenant::class)->set($tenant);
    $user = User::factory()->create();
    Role::findOrCreate('dono', 'web');
    $user->assignRole('dono');
    $token = $user->createToken('spa')->plainTextToken;
    foreach (['a', 'b', 'c', 'd'] as $id) {
        Barbeiro::create(['id' => $id, 'nome' => 'QA '.$id, 'iniciais' => strtoupper($id), 'cor' => '#C9A227', 'especialidades' => 'Cortes', 'horario' => 'Todos os dias', 'ativo' => true, 'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 0, 'fim_min' => 1440]);
    }
    $service = Servico::create(['id' => 's', 'nome' => 'Corte QA', 'duracao_min' => 30, 'preco' => 25, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true]);
    $legacyClient = Cliente::create(['id' => 'legacy', 'nome' => 'Legacy QA', 'cliente_desde' => '2026-10-01']);
    $legacyPlan = Plano::create(['id' => 'legacy', 'nome' => 'Legacy QA', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
    $legacyPlan->itens()->create(['servico_id' => 's', 'servico_nome' => 'Corte QA', 'quantidade' => 2]);
    $legacySubscription = Assinatura::create(['id' => 'legacy', 'cliente_id' => $legacyClient->id, 'plano_id' => $legacyPlan->id, 'status' => 'ativo', 'uso_ciclo_label' => '0 usos', 'proxima_cobranca' => '01/11']);
    check(Artisan::call('migrate', ['--force' => true]) === 0, 'Incremental feature upgrade failed');
    check($legacyPlan->fresh()->benefit_version_id === null && $legacySubscription->fresh()->benefit_version_id === null && $legacyPlan->itens()->first()->quantidade === 2, 'Migration changed legacy contract');
    echo 'PASS migration: empty up/down and incremental up with existing plan/subscription; legacy data preserved'.PHP_EOL;
    foreach (['group', 'general', 'rebook', 'comanda'] as $case) {
        app(CurrentTenant::class)->set($tenant);
        $client = Cliente::create(['id' => 'c-'.$case, 'nome' => 'QA '.$case, 'cliente_desde' => '2026-10-01']);
        $rule = ['mode' => 'flexible', 'barberIds' => [], 'groups' => [['id' => 'shared', 'barberIds' => ['a', 'b'], 'limit' => 1]]];
        if ($case === 'general') {
            $rule = ['mode' => 'any', 'barberIds' => [], 'groups' => []];
        }
        $created = qaRequest('POST', '/api/planos', $token, ['nome' => 'QA '.$case, 'precoMensal' => 99, 'servicosIncluidos' => [['servicoId' => 's', 'quantidade' => $case === 'general' ? 1 : 4, 'professionalRule' => $rule]]]);
        check($created['status'] === 201, 'Plan creation failed '.json_encode($created));
        app(CurrentTenant::class)->set($tenant);
        $plan = Plano::findOrFail($created['body']['id']);
        $subscription = Assinatura::create(['id' => 'as-'.$case, 'cliente_id' => $client->id, 'plano_id' => $plan->id, 'benefit_version_id' => $plan->benefit_version_id, 'status' => 'ativo', 'uso_ciclo_label' => '0 usos', 'proxima_cobranca' => '01/11', 'billing_cycle' => 'mensal', 'created_at' => '2026-10-01', 'ciclo_pago_em' => '2026-10-01', 'ciclo_pago_ate' => '2026-11-01']);
        $date = ['group' => '2026-10-20', 'general' => '2026-10-21', 'rebook' => '2026-10-22', 'comanda' => '2026-10-23'][$case];
        $base = ['clienteId' => $client->id, 'servicoId' => 's', 'servicoNome' => 'Corte QA', 'data' => $date, 'duracaoMin' => 30, 'formaPagamento' => 'plano'];
        $data = ['token' => $token, 'barrier' => $dir.'/'.$case, 'a' => $base + ['barbeiroId' => 'a', 'inicioMin' => 600], 'b' => $base + ['barbeiroId' => 'b', 'inicioMin' => 660]];
        if ($case === 'rebook') {
            $ids = [];
            foreach (['c' => 720, 'd' => 780] as $barber => $start) {
                $saved = qaRequest('POST', '/api/agendamentos', $token, $base + ['barbeiroId' => $barber, 'inicioMin' => $start]);
                check($saved['status'] === 201, 'Initial booking failed '.json_encode($saved));
                $ids[] = $saved['body']['id'];
            }
            $data += ['method' => 'PATCH', 'pathA' => '/api/agendamentos/'.$ids[0], 'pathB' => '/api/agendamentos/'.$ids[1]];
            $data['a'] = ['barbeiroId' => 'a'];
            $data['b'] = ['barbeiroId' => 'b'];
        }
        if ($case === 'comanda') {
            $saved = qaRequest('POST', '/api/agendamentos', $token, $base + ['barbeiroId' => 'c', 'inicioMin' => 720]);
            check($saved['status'] === 201, 'Initial appointment failed');
            $id = $saved['body']['id'];
            $data += ['methodA' => 'PATCH', 'methodB' => 'POST', 'pathA' => '/api/agendamentos/'.$id, 'pathB' => '/api/comandas'];
            $data['a'] = ['barbeiroId' => 'a'];
            $data['b'] = ['agendamentoId' => $id];
        }
        $path = $dir.'/'.$case.'.json';
        file_put_contents($path, json_encode($data));
        $spawn = function (string $role) use ($schema, $path, &$processes) {
            $p = new Process([PHP_BINARY, '-d', 'extension_dir=C:/laragon/bin/php/php-8.5.2-nts-Win32-vs17-x64/ext', '-d', 'extension=pdo_pgsql', __FILE__, 'worker', $schema, $path, $role], dirname(__DIR__, 2));
            $p->setTimeout(70);
            $p->start();
            $processes[] = $p;

            return $p;
        };
        $holder = $spawn('holder');
        awaitFile($data['barrier'].'.locked');
        $racer = $spawn('racer');
        $deadline = microtime(true) + 35;
        do {
            $waiting = DB::selectOne("select count(*) as n from pg_stat_activity where datname=current_database() and application_name=? and wait_event_type='Lock' and state='active'", [$schema.'.racer']);
            if ((int) $waiting->n === 1) {
                break;
            }check($racer->isRunning() && microtime(true) < $deadline, 'No PostgreSQL lock wait: '.$racer->getOutput());
            usleep(10000);
        } while (true);
        touch($data['barrier'].'.release');
        $results = [];
        foreach ([$holder, $racer] as $p) {
            $p->wait();
            check($p->isSuccessful(), 'Worker failed '.$p->getErrorOutput());
            $results[] = json_decode($p->getOutput(), true, flags: JSON_THROW_ON_ERROR);
        }
        check(array_column($results, 'status') === ($case === 'comanda' ? [200, 201] : ($case === 'rebook' ? [200, 422] : [201, 422])), 'Wrong concurrency result '.json_encode($results));
        app(CurrentTenant::class)->set($tenant);
        $bookings = Agendamento::where('assinatura_id', $subscription->id)->where('status', '!=', 'cancelado')->get();
        check($bookings->count() === ($case === 'rebook' ? 2 : 1), 'Wrong general consumption');
        check($bookings->whereIn('barbeiro_id', ['a', 'b'])->count() === 1, 'Group exceeded quota');
        if ($case === 'comanda') {
            check(Comanda::where('agendamento_id', $id)->value('barbeiro_id') === 'a', 'Bill kept stale professional');
            check(Comanda::where('agendamento_id', $id)->first()->itens()->where('coberto', true)->count() === 1, 'Main treatment lost confirmed coverage');
        }
        $retry = qaRequest(in_array($case, ['rebook', 'comanda'], true) ? 'PATCH' : 'POST', in_array($case, ['rebook', 'comanda'], true) ? $data['pathA'] : '/api/agendamentos', $token, $data['a']);
        check($retry['status'] === (in_array($case, ['rebook', 'comanda'], true) ? 200 : 422), 'Repeated request inconsistent '.json_encode($retry));
        check(Agendamento::withoutGlobalScopes()->where('assinatura_id', $subscription->id)->count() === ($case === 'rebook' ? 2 : 1), 'Repeat created another usage');
        echo 'PASS '.$case.': '.implode('/', array_column($results, 'status')).'; Lock wait observed; one group usage; repeat safe'.PHP_EOL;
    }
} finally {
    foreach ($processes as $p) {
        if ($p->isRunning()) {
            $p->stop();
        }
    }
    DB::statement('DROP SCHEMA '.$schema.' CASCADE');
    foreach (glob($dir.'/*') as $file) {
        unlink($file);
    }rmdir($dir);
}

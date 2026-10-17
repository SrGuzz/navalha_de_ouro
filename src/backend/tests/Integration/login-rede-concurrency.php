<?php

/**
 * Opt-in destructive test, ONLY the disposable local PostgreSQL named below.
 * Run with LOCAL_LOGIN_REDE_PG=1 and PHP pdo_pgsql. Never reads a DB URL.
 * Each run migrates an isolated random schema and removes only that schema.
 */

use App\Enums\TenantStatus;
use App\Models\Organization;
use App\Models\OrganizationLoginBinding as Binding;
use App\Models\OrganizationLoginExchange as Exchange;
use App\Models\OrganizationLoginGroup as Group;
use App\Models\PasswordReset;
use App\Models\Tenant;
use App\Models\User;
use App\Support\Auth\LoginRede;
use App\Support\Auth\PasswordResetService;
use App\Support\CurrentTenant;
use Illuminate\Contracts\Console\Kernel as ConsoleKernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\PersonalAccessToken;
use Spatie\Permission\Models\Role;
use Symfony\Component\Process\Process;

require dirname(__DIR__, 2).'/vendor/autoload.php';

if (getenv('LOCAL_LOGIN_REDE_PG') !== '1') {
    fwrite(STDERR, "Skipped: requires LOCAL_LOGIN_REDE_PG=1 for disposable loopback PostgreSQL.\n");
    exit(77);
}
if (is_file(dirname(__DIR__, 2).'/bootstrap/cache/config.php') || is_file(dirname(__DIR__, 2).'/.env')) {
    throw new RuntimeException('Refusing environment/config cache files in local concurrency harness.');
}
$schema = $argv[2] ?? 'login_rede_'.bin2hex(random_bytes(6));
if (! preg_match('/^login_rede_[0-9a-f]{12}$/D', $schema)) {
    throw new RuntimeException('Invalid isolated schema.');
}
foreach (['APP_ENV' => 'testing', 'APP_KEY' => 'base64:MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=',
    'DB_URL' => '', 'DB_CONNECTION' => 'pgsql', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => '55438',
    'DB_DATABASE' => 'navalha_login_rede_tests', 'DB_USERNAME' => 'navalha_test', 'DB_PASSWORD' => 'local-test-only',
    'CACHE_STORE' => 'array', 'SESSION_DRIVER' => 'array', 'QUEUE_CONNECTION' => 'sync', 'MAIL_MAILER' => 'array',
] as $key => $value) {
    putenv($key.'='.$value);
    $_ENV[$key] = $_SERVER[$key] = $value;
}
$app = require dirname(__DIR__, 2).'/bootstrap/app.php';
$app->make(ConsoleKernel::class)->bootstrap();
set_exception_handler(function (Throwable $e): never {
    fwrite(STDERR, get_class($e).': '.$e->getMessage()."\n");
    exit(1);
});
config(['database.default' => 'pgsql', 'database.connections.pgsql' => [
    'driver' => 'pgsql', 'url' => null, 'host' => '127.0.0.1', 'port' => 55438,
    'database' => 'navalha_login_rede_tests', 'username' => 'navalha_test',
    'password' => 'local-test-only', 'charset' => 'utf8', 'prefix' => '',
    'search_path' => $schema, 'sslmode' => 'disable', 'options' => [PDO::ATTR_EMULATE_PREPARES => true],
], 'cache.default' => 'array', 'session.driver' => 'array', 'queue.default' => 'sync',
    'mail.default' => 'array', 'hashing.bcrypt.rounds' => 4,
    'tenant.domain' => 'navalha.test', 'tenant.platform_host' => 'app.navalha.test',
    'tenant.local_subdomain' => null, 'tenant.https' => true, 'sanctum.expiration' => 10080]);
DB::purge('pgsql');
$identity = DB::selectOne('select current_database() as db, current_user as usr');
if ($identity->db !== 'navalha_login_rede_tests' || $identity->usr !== 'navalha_test') {
    throw new RuntimeException('Local DB identity guard failed.');
}
Http::preventStrayRequests();
Http::fake();

function demand(bool $ok, string $message): void
{
    if (! $ok) {
        throw new RuntimeException($message);
    }
}

function awaitFile(string $file): void
{
    $end = microtime(true) + 20;
    while (! is_file($file)) {
        demand(microtime(true) < $end, 'Barrier timed out.');
        usleep(10000);
    }
}

function api(string $sub, string $method, string $path, array $data = [], ?string $token = null): array
{
    app(CurrentTenant::class)->forget();
    app('auth')->forgetGuards();
    $r = Request::create('https://'.$sub.'.navalha.test'.$path, $method, [], [], [], [
        'HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json',
        'HTTP_AUTHORIZATION' => $token ? 'Bearer '.$token : '',
    ], json_encode($data));
    $kernel = app(HttpKernel::class);
    $response = $kernel->handle($r);
    $kernel->terminate($r, $response);

    return [$response->getStatusCode(), json_decode($response->getContent(), true)];
}

if (($argv[1] ?? '') === 'worker') {
    $data = json_decode(file_get_contents($argv[3]), true, flags: JSON_THROW_ON_ERROR);
    $action = $argv[4];
    DB::selectOne("select set_config('application_name', ?, false)", [$schema.'.'.basename($data['barrier']).'.'.$action]);
    if ($action === 'hold-reset' || $action === 'hold-logout') {
        DB::transaction(function () use ($data, $action) {
            $t = Tenant::whereKey($data['tenantId'])->lockForUpdate()->firstOrFail();
            app(CurrentTenant::class)->set($t);
            $u = User::whereKey($data['userId'])->lockForUpdate()->firstOrFail();
            touch($data['barrier'].'.locked');
            awaitFile($data['barrier'].'.release');
            if ($action === 'hold-reset') {
                app(PasswordResetService::class)->reset($t, 'user', $u->email, 'reset-proof-local', 'nova-senha-local');
            } else {
                $pat = PersonalAccessToken::findToken($data['root']);
                app(LoginRede::class)->logout($u, $pat);
            }
        });
        echo json_encode(['status' => 204]);
    } else {
        touch($data['barrier'].'.ready-'.getmypid());
        awaitFile($data['barrier'].'.start');
        if ($action === 'exchange') {
            [$status] = api('b', 'POST', '/api/auth/rede/trocar', $data['exchange']);
        } else {
            [$status] = api('a', 'POST', '/api/auth/login', ['email' => 'gestor@local.test', 'password' => 'senha-local']);
        }
        echo json_encode(['status' => $status]);
    }
    exit;
}

$dir = sys_get_temp_dir().DIRECTORY_SEPARATOR.$schema;
demand(! file_exists($dir), 'Unexpected temporary path.');
mkdir($dir);
DB::statement('CREATE SCHEMA '.$schema);
$processes = [];
try {
    demand(Artisan::call('migrate', ['--force' => true]) === 0, 'Migrations failed in isolated local schema.');
    Role::findOrCreate('dono', 'web');
    Role::findOrCreate('gerente', 'web');
    $org = Organization::create(['nome' => 'Rede local PG', 'status' => 'active']);
    $group = Group::create(['organization_id' => $org->id, 'nome' => 'Gestor comprovado']);
    $units = [];
    $users = [];
    foreach (['a' => 'dono', 'b' => 'gerente'] as $sub => $role) {
        $t = Tenant::create(['id' => $sub, 'nome' => $sub, 'subdomain' => $sub, 'status' => TenantStatus::Active]);
        $t->forceFill(['organization_id' => $org->id])->save();
        app(CurrentTenant::class)->set($t);
        $u = User::create(['name' => 'Gestor local '.$sub, 'email' => 'gestor@local.test', 'password' => 'senha-local']);
        $u->syncRoles([$role]);
        Binding::create(['organization_id' => $org->id, 'group_id' => $group->id,
            'tenant_id' => $t->id, 'user_id' => $u->id, 'granted_by' => 'local-fixture',
            'granted_at' => now(), 'evidencia' => 'Comprovação fictícia do teste isolado.']);
        $units[$sub] = $t;
        $users[$sub] = $u;
    }
    $spawn = function (string $path, string $action) use ($schema, &$processes): Process {
        $p = new Process([PHP_BINARY, '-d', 'extension_dir='.ini_get('extension_dir'), '-d', 'extension=pdo_pgsql',
            __FILE__, 'worker', $schema, $path, $action], dirname(__DIR__, 2), timeout: 30);
        $p->start();
        $processes[] = $p;

        return $p;
    };
    $finish = function (Process $p): int {
        $p->wait();
        demand($p->isSuccessful(), 'Worker failed: '.$p->getErrorOutput());
        $result = json_decode($p->getOutput(), true, flags: JSON_THROW_ON_ERROR);

        return $result['status'];
    };
    $fixture = function (string $name) use ($users, $units, $dir): array {
        app(CurrentTenant::class)->set($units['a']);
        $users['a']->forceFill(['password' => 'senha-local'])->save();
        $root = $users['a']->createToken('spa')->plainTextToken;
        $verifier = LoginRede::random();
        $state = LoginRede::random();
        $intent = LoginRede::random();
        [$status, $p] = api('b', 'POST', '/api/auth/rede/iniciar', ['origemUnidadeId' => 'a',
            'intencao' => $intent, 'state' => $state, 'codeChallenge' => LoginRede::base64url(hash('sha256', $verifier, true)), 'codeChallengeMethod' => 'S256']);
        demand($status === 201, 'Fixture iniciar failed: '.$status.' '.json_encode($p));
        [$status, $a] = api('a', 'POST', '/api/auth/rede/autorizar', ['transacaoId' => $p['transacaoId'],
            'destinoUnidadeId' => 'b', 'intencao' => $intent, 'state' => $state], $root);
        demand($status === 200, 'Fixture autorizar failed: '.$status.' '.json_encode($a));
        parse_str(parse_url($a['callbackUrl'], PHP_URL_FRAGMENT), $exchange);
        $exchange['codeVerifier'] = $verifier;
        $data = ['tenantId' => 'a', 'userId' => $users['a']->id, 'root' => $root,
            'exchange' => $exchange, 'barrier' => $dir.DIRECTORY_SEPARATOR.$name];
        $path = $dir.DIRECTORY_SEPARATOR.$name.'.json';
        file_put_contents($path, json_encode($data));

        return [$path, $data];
    };

    [$path, $data] = $fixture('oneuse');
    $p1 = $spawn($path, 'exchange');
    $p2 = $spawn($path, 'exchange');
    $end = microtime(true) + 20;
    while (count(glob($data['barrier'].'.ready-*')) !== 2) {
        demand(microtime(true) < $end, 'Workers failed to reach exchange barrier.');
        usleep(10000);
    }
    touch($data['barrier'].'.start');
    $statuses = [$finish($p1), $finish($p2)];
    sort($statuses);
    demand($statuses === [200, 422], 'Concurrent exchange must have one winner and one replay rejection.');
    demand(PersonalAccessToken::where('name', 'spa-rede')->count() === 1, 'Concurrent exchange issued more than one PAT.');
    echo "PASS PostgreSQL: concurrent one-use exchange 200/422, exactly one PAT.\n";

    foreach (['logout', 'reset', 'login-reset'] as $name) {
        [$path, $data] = $fixture($name);
        app(CurrentTenant::class)->set($units['a']);
        PasswordReset::create(['guard' => 'user', 'email' => $users['a']->email,
            'token_hash' => Hash::make('reset-proof-local'), 'expires_at' => now()->addHour()]);
        $holder = $spawn($path, $name === 'logout' ? 'hold-logout' : 'hold-reset');
        awaitFile($data['barrier'].'.locked');
        $racer = $spawn($path, $name === 'login-reset' ? 'login' : 'exchange');
        $end = microtime(true) + 20;
        while (count(glob($data['barrier'].'.ready-*')) !== 1) {
            demand(microtime(true) < $end, 'Racer did not start.');
            usleep(10000);
        }
        touch($data['barrier'].'.start');
        $applicationName = $schema.'.'.$name.'.'.($name === 'login-reset' ? 'login' : 'exchange');
        $end = microtime(true) + 20;
        do {
            $waiting = DB::selectOne("select count(*) as n from pg_stat_activity where datname = current_database()
                and application_name = ? and wait_event_type = 'Lock' and state = 'active'", [$applicationName]);
            if ((int) $waiting->n === 1) {
                break;
            }
            demand($racer->isRunning() && microtime(true) < $end, 'Racer did not demonstrably wait on a PostgreSQL lock.');
            usleep(10000);
        } while (true);
        touch($data['barrier'].'.release');
        demand($finish($holder) === 204, 'Revocation holder failed.');
        $status = $finish($racer);
        demand($name === 'login-reset' ? $status === 422 : in_array($status, [401, 422], true), 'Revocation race allowed stale credential/session.');
        demand(Exchange::findOrFail($data['exchange']['transacaoId'])->consumed_at !== null, 'Revocation failed to invalidate pending exchange.');
        echo 'PASS PostgreSQL: '.$name.' pg_stat_activity Lock observed; stale request denied '.$status.".\n";
    }
} finally {
    foreach ($processes as $p) {
        if ($p->isRunning()) {
            $p->stop();
        }
    }
    DB::statement('DROP SCHEMA '.$schema.' CASCADE');
    foreach (glob($dir.DIRECTORY_SEPARATOR.'*') as $file) {
        unlink($file);
    }
    rmdir($dir);
}

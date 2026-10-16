<?php

use App\Http\Controllers\Api\SiteDaRedeController;
use App\Http\Controllers\Pwa\WebManifestController;
use App\Http\Controllers\SeoController;
use App\Http\Middleware\CheckTenantSubscription;
use App\Http\Middleware\EnsurePlatformAdmin;
use App\Http\Middleware\EnsurePlatformHost;
use App\Http\Middleware\EnsureTenantPrincipal;
use App\Http\Middleware\EnsureTenantStaff;
use App\Http\Middleware\LimitRequestSize;
use App\Http\Middleware\ResolveTenant;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\ThrottleRequestsPorRota;
use App\Support\Http\ApiErrorResponses;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Spatie\Permission\Middleware\PermissionMiddleware;
use Spatie\Permission\Middleware\RoleMiddleware;
use Spatie\Permission\Middleware\RoleOrPermissionMiddleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function () {
            // TENANT: subdomínio → ResolveTenant ANTES do grupo api (portanto
            // antes do SubstituteBindings), para que o route model binding já
            // seja isolado por tenant. CheckTenantSubscription (gate de billing)
            // roda logo após, com o tenant já resolvido.
            Route::middleware([
                ResolveTenant::class,
                EnsureTenantPrincipal::class,
                CheckTenantSubscription::class,
                'api',
                'throttle:api-global',
            ])
                ->prefix('api')
                ->group(base_path('routes/tenant.php'));

            // PLATAFORMA: contexto global (sem ResolveTenant).
            Route::middleware([EnsurePlatformHost::class, 'api', 'throttle:api-global'])
                ->prefix('api/platform')
                ->group(base_path('routes/platform.php'));

            // GLOBAIS: webhooks / callbacks (sem ResolveTenant).
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/webhooks.php'));

            // ONBOARDING PÚBLICO: cadastro de novas barbearias (sem ResolveTenant,
            // CurrentTenant vazio — o tenant só existe após o provisionamento).
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/onboarding.php'));

            // HEALTH: liveness/readiness — globais, sem tenant e sem auth.
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/health.php'));

            // SITE DA REDE: diretório público resolvido só pelo Host
            // (<slug-da-rede>.<domínio>). Sem ResolveTenant: o host da rede não
            // é uma barbearia e não ganha contexto de tenant nem login.
            Route::middleware(['api', 'throttle:60,1'])
                ->get('/api/rede', SiteDaRedeController::class)
                ->name('rede.site');

            // PWA: manifesto por Host. Fora do grupo web (sem sessão/cookies) e
            // sem ResolveTenant — o controller classifica o Host pelo mesmo
            // TenantHostResolver e decide entre barbearia, plataforma e apex.
            Route::middleware('throttle:60,1')
                ->get('/manifest.webmanifest', WebManifestController::class)
                ->name('pwa.manifest');

            // SEO por Host: robots.txt, sitemap.xml, llms.txt e o SPA com título,
            // canônica, JSON-LD e conteúdo de cada página. Também fora do grupo
            // web: a SPA usa token Bearer, então visitar uma página não cria
            // sessão nem cookie.
            Route::middleware('throttle:120,1')->group(function () {
                Route::get('/robots.txt', [SeoController::class, 'robots']);
                Route::get('/sitemap.xml', [SeoController::class, 'sitemap']);
                Route::get('/llms.txt', [SeoController::class, 'llms']);
            });
            Route::get('/index.html', [SeoController::class, 'shell']);
            Route::fallback([SeoController::class, 'spa']);
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Atrás de um edge/reverse proxy: confia somente nos cabeçalhos que o
        // Northflank reescreve de forma autoritativa (XFF e XFP). O Host usado
        // pelo ResolveTenant vem do Host real da requisição, nunca de
        // X-Forwarded-Host enviado pelo cliente.
        //
        // HML no Northflank: a plataforma NÃO publica uma faixa estável de IPs
        // de proxy e o container só é alcançável através do edge (não há ingresso
        // direto que permita spoof dos headers). Logo TRUSTED_PROXIES=* é a opção
        // correta aqui, tendo o isolamento de rede do Northflank como controle
        // compensatório. Numa topologia com faixa conhecida (ex.: Cloudflare na
        // frente), restrinja TRUSTED_PROXIES às CIDRs desse proxy.
        $middleware->trustProxies(
            at: env('TRUSTED_PROXIES', '*') === '*' ? '*' : explode(',', (string) env('TRUSTED_PROXIES')),
            headers: Request::HEADER_X_FORWARDED_FOR
                | Request::HEADER_X_FORWARDED_PROTO,
        );

        // Esta aplicação não possui rotas web autenticadas por sessão. Em API,
        // ausência de credencial deve lançar 401 JSON, nunca tentar gerar uma
        // URL para uma rota "login" inexistente (que acabaria virando 500).
        $middleware->redirectGuestsTo(fn (Request $request) => null);

        // Controles transversais também cobrem callbacks e páginas processadas
        // pelo Laravel; arquivos estáticos recebem os mesmos headers no Caddy.
        $middleware->prepend(LimitRequestSize::class);
        $middleware->append(SecurityHeaders::class);

        $middleware->alias([
            'role' => RoleMiddleware::class,
            'permission' => PermissionMiddleware::class,
            'role_or_permission' => RoleOrPermissionMiddleware::class,
            'platform_admin' => EnsurePlatformAdmin::class,
            'tenant_staff' => EnsureTenantStaff::class,
            // throttle:N,M com contador por rota (o padrão dividia um contador
            // por IP entre todas as rotas). Limitadores nomeados não mudam.
            'throttle' => ThrottleRequestsPorRota::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*'),
        );
        // Textos padrão do framework (401/403/404/405/429/500) em português.
        ApiErrorResponses::register($exceptions);
    })->create();

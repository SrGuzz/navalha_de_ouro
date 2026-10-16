<?php

namespace App\Http\Controllers\Pwa;

use App\Http\Controllers\Controller;
use App\Support\Pwa\WebManifestBuilder;
use App\Support\Rede\SiteDaRede;
use App\Support\Tenant\HostContext;
use App\Support\Tenant\TenantHostResolver;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * GET /manifest.webmanifest — resolvido pelo Host:
 *   <barbearia>.<domínio> → manifesto com o nome da barbearia;
 *   app.<domínio>         → manifesto da administração central;
 *   <domínio> e www       → 404 (o site institucional não é instalável);
 *   <slug-da-rede>.<dom.> → 404 (o diretório da rede não é instalável);
 *   localhost (não-prod)  → manifesto genérico de desenvolvimento.
 *
 * Tenant inexistente/indisponível devolve o mesmo 404/403 do ResolveTenant,
 * em JSON — nunca o HTML da SPA e nunca o manifesto de outra barbearia.
 */
class WebManifestController extends Controller
{
    public function __construct(
        private readonly TenantHostResolver $hosts,
        private readonly WebManifestBuilder $builder,
        private readonly SiteDaRede $redes,
    ) {}

    public function __invoke(Request $request): JsonResponse
    {
        $host = $request->getHost();

        if ($this->redes->organizacaoDoHost($host) !== null) {
            return $this->erro(404, 'Este endereço não possui aplicativo instalável.');
        }

        $manifest = match ($this->hosts->context($host)) {
            HostContext::Corporate => $this->erro(404, 'Este endereço não possui aplicativo instalável.'),
            HostContext::Platform => $this->builder->forPlatform(),
            HostContext::Tenant => $this->tenantManifest($host),
        };

        if ($manifest instanceof JsonResponse) {
            return $manifest;
        }

        return response()->json($manifest, 200, [
            'Content-Type' => 'application/manifest+json',
            'Vary' => 'Host',
            'Cache-Control' => 'public, max-age='.(int) config('pwa.manifest_max_age').', must-revalidate',
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /** @return array<string, mixed>|JsonResponse */
    private function tenantManifest(string $host): array|JsonResponse
    {
        // localhost/IP fora de produção: genérico e previsível, sem expor o
        // tenant de desenvolvimento como se fosse uma barbearia real.
        if (! $this->hosts->hasRealSubdomain($host) && ! app()->environment('production')) {
            return $this->builder->forLocal();
        }

        $resolution = $this->hosts->resolve($host);

        if (! $resolution->ok()) {
            return $this->erro($resolution->status, $resolution->message);
        }

        return $this->builder->forTenant($resolution->tenant);
    }

    private function erro(int $status, string $mensagem): JsonResponse
    {
        return response()->json(['message' => $mensagem], $status, [
            'Vary' => 'Host',
            'Cache-Control' => 'no-store',
        ]);
    }
}

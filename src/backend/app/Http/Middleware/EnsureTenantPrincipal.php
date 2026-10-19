<?php

namespace App\Http\Middleware;

use App\Models\Cliente;
use App\Models\User;
use App\Support\Auth\LoginRede;
use App\Support\CurrentTenant;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

/**
 * Barreira do grupo tenant: um token autenticado só vale aqui se for da equipe
 * (User ativo, não admin da plataforma) ou um cliente DESTE tenant. Qualquer
 * outro tipo de conta — inclusive um tipo novo que venha a usar o Sanctum —
 * recebe 401 antes de chegar às rotas, que tratam "não é Cliente" como equipe.
 * Sem token, a requisição segue anônima como antes.
 */
class EnsureTenantPrincipal
{
    public function handle(Request $request, Closure $next): Response
    {
        $principal = $request->user('sanctum');

        if ($principal !== null && ! $this->permitido($principal)) {
            return response()->json(['message' => 'Sua sessão não vale para esta barbearia. Entre de novo.'], 401);
        }

        $pat = $principal?->currentAccessToken();
        if ($principal instanceof Cliente && $pat instanceof PersonalAccessToken && $pat->exists) {
            // O emissor antigo não comprovava vínculo: nem uma emissão tardia
            // da imagem anterior pode autenticar uma ficha criada pela nova.
            $legado = $pat->name === 'cliente-google';
            $semVinculo = $pat->name === 'cliente-google-v2' && blank($principal->google_sub);
            if ($legado || $semVinculo) {
                $pat->delete();

                return response()->json(['message' => 'Sua sessão Google precisa ser renovada. Entre novamente com um acesso válido.'], 401);
            }
        }
        if ($principal instanceof User && $pat instanceof PersonalAccessToken && $pat->exists && $pat->login_rede_session_id !== null) {
            $login = app(LoginRede::class);
            if ($request->isMethod('POST') && in_array($request->getPathInfo(), [
                '/api/auth/logout', '/api/auth/rede/descartar',
            ], true)) {
                // A genuine local PAT may still be destroyed when billing or
                // another operational provenance check denies further access.
                // This exception cannot read data, authorize or issue a token.
                abort_unless($request->getSchemeAndHttpHost() === $login->origin(app(CurrentTenant::class)->getOrFail()), 401);
            } else {
                $login->validarDerivada($principal, $pat, $request);
            }
        }

        return $next($request);
    }

    private function permitido(mixed $principal): bool
    {
        $tenantId = app(CurrentTenant::class)->id();

        return match (true) {
            $principal instanceof User => ! $principal->isPlatformAdmin()
                && $principal->tenant_id === $tenantId
                && $principal->disabled_at === null,
            $principal instanceof Cliente => $principal->tenant_id === $tenantId,
            default => false,
        };
    }
}

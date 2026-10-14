<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Support\CurrentTenant;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Garante que o autenticado (via auth:sanctum, que roda ANTES) é um FUNCIONÁRIO
 * (App\Models\User) do TENANT atual — nunca um Cliente nem um usuário de outro
 * tenant. Opcionalmente exige um dos perfis informados (RBAC): `tenant_staff:dono`.
 *
 * O RBAC é checado aqui (via $user->hasAnyRole) em vez do middleware `role` do
 * spatie para evitar o atrito guard `web` (onde vivem os papéis) × guard
 * `sanctum` (da requisição) — $request->user() já é o User autenticado do token.
 */
class EnsureTenantStaff
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();
        $tenantId = app(CurrentTenant::class)->id();

        if (! $user instanceof User || $user->tenant_id !== $tenantId || $user->disabled_at !== null) {
            abort(403, 'Acesso restrito à equipe da barbearia.');
        }

        // Sem perfil de equipe (ex.: conta antiga sem papel) não entra no painel.
        if (! $user->hasAnyRole($roles !== [] ? $roles : User::PERFIS_EQUIPE)) {
            abort(403, 'Seu perfil não tem acesso a este recurso.');
        }

        return $next($request);
    }
}

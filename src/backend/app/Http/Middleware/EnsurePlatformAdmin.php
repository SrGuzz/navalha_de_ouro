<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Autoriza apenas Super Admins da plataforma. A checagem é EXPLÍCITA pelo
 * user_type — nunca por tenant_id null.
 */
class EnsurePlatformAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (! $user instanceof User || ! $user->isActivePlatformAdmin()) {
            abort(403, 'Acesso restrito à administração da plataforma.');
        }

        return $next($request);
    }
}

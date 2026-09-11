<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\UserType;
use App\Http\Controllers\Controller;
use App\Models\Scopes\TenantScope;
use App\Models\User;
use App\Support\Auth\PasswordVerifier;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Login do Super Admin — contexto de PLATAFORMA, separado do login tenant.
 * Só aceita usuários platform_admin. Busca sem tenant (bypass explícito).
 */
class PlatformAuthController extends Controller
{
    public function login(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        $user = User::withoutGlobalScope(TenantScope::class)
            ->where('email', $data['email'])
            ->where('user_type', UserType::PlatformAdmin->value)
            ->whereNull('disabled_at') // conta desabilitada não entra
            ->first();

        if (! PasswordVerifier::matches($data['password'], $user?->password)) {
            throw ValidationException::withMessages(['email' => 'Credenciais inválidas.']);
        }

        $token = $user->createToken('platform')->plainTextToken;

        return response()->json(['token' => $token, 'user' => $this->payload($user)]);
    }

    public function me(Request $request)
    {
        return response()->json($this->payload($request->user()));
    }

    public function logout(Request $request)
    {
        $request->user()->currentAccessToken()->delete();

        return response()->noContent();
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(User $user): array
    {
        return [
            'id' => $user->id,
            'nome' => $user->name,
            'email' => $user->email,
            'tipo' => $user->user_type->value,
        ];
    }
}

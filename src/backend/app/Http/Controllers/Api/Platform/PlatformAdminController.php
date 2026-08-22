<?php

namespace App\Http\Controllers\Api\Platform;

use App\Enums\UserType;
use App\Http\Controllers\Controller;
use App\Models\Scopes\TenantScope;
use App\Models\User;
use App\Support\Platform\PlatformAudit;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Gestão de platform admins. Só quem já é platform admin acessa (middleware).
 * tenant_id permanece null; user_type = platform_admin. Não deixa a plataforma
 * ficar sem nenhum admin ativo.
 */
class PlatformAdminController extends Controller
{
    /** Query base — bypass explícito do TenantScope (admins têm tenant_id null). */
    private function base()
    {
        return User::withoutGlobalScope(TenantScope::class)
            ->where('user_type', UserType::PlatformAdmin->value);
    }

    public function index()
    {
        return response()->json(
            $this->base()->orderBy('name')->get()->map(fn (User $u) => $this->payload($u))
        );
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            'email' => ['required', 'email', 'max:120', Rule::unique('users', 'email')],
            'password' => ['required', 'string', 'min:8', 'max:72'],
        ]);

        // tenant_id null + user_type platform_admin. saveQuietly pula o hook de
        // tenant (que exigiria contexto) — platform admin não pertence a tenant.
        $admin = new User;
        $admin->forceFill([
            'name' => $data['nome'],
            'email' => mb_strtolower(trim($data['email'])),
            'password' => $data['password'], // cast hashed
            'user_type' => UserType::PlatformAdmin,
            'tenant_id' => null,
        ]);
        $admin->saveQuietly();

        PlatformAudit::log($request->user()->id, 'platform_admin_created', 'user', $admin->id, ['email' => $admin->email]);

        return response()->json($this->payload($admin), 201);
    }

    /** Habilita/desabilita. Nunca desabilita o ÚLTIMO admin ativo. */
    public function toggle(Request $request, string $user)
    {
        $alvo = $this->base()->findOrFail($user);
        $desabilitar = $alvo->disabled_at === null;

        if ($desabilitar && $this->ativosRestantes($alvo->id) === 0) {
            throw ValidationException::withMessages([
                'admin' => 'Não é possível desabilitar o último platform admin ativo.',
            ]);
        }

        $alvo->forceFill(['disabled_at' => $desabilitar ? now() : null])->saveQuietly();

        PlatformAudit::log(
            $request->user()->id,
            $desabilitar ? 'platform_admin_disabled' : 'platform_admin_enabled',
            'user',
            $alvo->id,
        );

        return response()->json($this->payload($alvo->fresh()));
    }

    private function ativosRestantes(string $excetoId): int
    {
        return (int) $this->base()->whereNull('disabled_at')->where('id', '!=', $excetoId)->count();
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(User $u): array
    {
        return [
            'id' => $u->id,
            'nome' => $u->name,
            'email' => $u->email,
            'ativo' => $u->disabled_at === null,
            'criadoEm' => $u->created_at?->toIso8601String(),
        ];
    }
}

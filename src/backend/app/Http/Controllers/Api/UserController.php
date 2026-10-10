<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class UserController extends Controller
{
    /**
     * Perfis atribuíveis pela tela de Configurações. 'cliente' fica de fora de
     * propósito: é o papel da área do cliente, criado pelo cadastro público.
     */
    private const PERFIS = ['dono', 'gerente', 'barbeiro', 'recepcao'];

    public function index()
    {
        return UserResource::collection(
            User::with('roles')->whereHas('roles', fn ($q) => $q->whereIn('name', self::PERFIS))
                ->orderBy('name')
                ->get()
        );
    }

    public function store(Request $request)
    {
        $data = $request->validate(
            $this->regras(),
            $this->mensagens(),
        );

        // Limite do plano SaaS (max_users) — checagem central.
        $tenant = app(CurrentTenant::class)->getOrFail();
        $limites = UsageLimitManager::for($tenant);
        if (! $limites->canCreate('users')) {
            throw ValidationException::withMessages([
                'plano' => $limites->motivoTrocaAgendada('users') ?? 'Limite de usuários do seu plano atingido. Faça upgrade para adicionar mais.',
            ]);
        }

        $user = User::create([
            'name' => $data['nome'],
            'email' => $data['email'],
            'password' => $data['senha'],
            'barbeiro_id' => $data['perfil'] === 'barbeiro' ? $data['barbeiroId'] : null,
        ]);

        $user->syncRoles([$data['perfil']]);

        return (new UserResource($user->fresh()))->response()->setStatusCode(201);
    }

    public function update(Request $request, User $user)
    {
        $data = $request->validate(
            $this->regras($user),
            $this->mensagens(),
        );

        $this->assertNaoRemoveUltimoDono($user, $data['perfil']);

        $user->update(array_filter([
            'name' => $data['nome'],
            'email' => $data['email'],
            // Senha em branco no formulário = manter a atual.
            'password' => $data['senha'] ?? null,
        ], fn ($v) => $v !== null));

        // Fora do array_filter: desvincular o barbeiro grava null de propósito.
        $user->update(['barbeiro_id' => $data['perfil'] === 'barbeiro' ? $data['barbeiroId'] : null]);

        $perfilAnterior = $user->getRoleNames()->first();
        $user->syncRoles([$data['perfil']]);

        if ($perfilAnterior !== $data['perfil']) {
            TenantAudit::log('user_role_changed', 'user', $user->id, [
                'from' => $perfilAnterior,
                'to' => $data['perfil'],
            ]);
        }

        return new UserResource($user->fresh());
    }

    /**
     * @return array<string, mixed>
     */
    private function regras(?User $user = null): array
    {
        return [
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            'email' => [
                'required', 'email', 'max:120',
                Rule::unique('users', 'email')
                    ->ignore($user?->id)
                    ->where(fn ($q) => $q->where('tenant_id', app(CurrentTenant::class)->id())),
            ],
            // Obrigatória ao criar; ao editar, em branco mantém a senha atual.
            'senha' => [$user ? 'nullable' : 'required', 'string', 'min:8', 'max:72'],
            'perfil' => ['required', Rule::in(self::PERFIS)],
            'barbeiroId' => [
                'required_if:perfil,barbeiro', 'nullable', 'string',
                Rule::exists('barbeiros', 'id'),
                // Uma agenda por login: dois usuários apontando para o mesmo
                // barbeiro deixariam "minha agenda" ambígua.
                Rule::unique('users', 'barbeiro_id')->ignore($user?->id),
            ],
        ];
    }

    /**
     * @return array<string, string>
     */
    private function mensagens(): array
    {
        return [
            'nome.required' => 'Informe o nome do usuário.',
            'nome.min' => 'O nome deve ter ao menos 3 caracteres.',
            'email.required' => 'Informe o e-mail.',
            'email.email' => 'E-mail inválido.',
            'email.unique' => 'Já existe um usuário com esse e-mail.',
            'senha.required' => 'Defina uma senha de acesso.',
            'senha.min' => 'A senha deve ter ao menos 8 caracteres.',
            'perfil.required' => 'Selecione o perfil de acesso.',
            'perfil.in' => 'Perfil inválido.',
            'barbeiroId.required_if' => 'Selecione o barbeiro vinculado a este login.',
            'barbeiroId.exists' => 'Barbeiro não encontrado.',
            'barbeiroId.unique' => 'Este barbeiro já está vinculado a outro usuário.',
        ];
    }

    /**
     * Rebaixar o último dono deixaria a barbearia sem ninguém com acesso total
     * a Configurações — inclusive sem como desfazer a mudança.
     */
    private function assertNaoRemoveUltimoDono(User $user, string $novoPerfil): void
    {
        if ($novoPerfil === 'dono' || ! $user->hasRole('dono')) {
            return;
        }

        $outrosDonos = User::role('dono')->where('id', '!=', $user->id)->count();

        if ($outrosDonos === 0) {
            throw ValidationException::withMessages([
                'perfil' => 'Este é o único usuário com perfil Dono — promova outro antes de alterar este.',
            ]);
        }
    }
}

<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Support\Auth\RevogacaoLoginRede;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\Tenant\TenantAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class UserController extends Controller
{
    /**
     * Perfis atribuíveis pela tela de Configurações. 'cliente' fica de fora de
     * propósito: é o papel da área do cliente, criado pelo cadastro público.
     */
    private const PERFIS = User::PERFIS_EQUIPE;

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
        $this->normalizarEmailDoPedido($request);
        $data = $request->validate(
            $this->regras(),
            $this->mensagens(),
        );
        $this->assertEmailLivre($data['email']);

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
            'email' => User::normalizarEmail($data['email']),
            'password' => $data['senha'],
            'barbeiro_id' => $data['perfil'] === 'barbeiro' ? $data['barbeiroId'] : null,
        ]);

        $user->syncRoles([$data['perfil']]);

        return (new UserResource($user->fresh()))->response()->setStatusCode(201);
    }

    public function update(Request $request, User $user)
    {
        $this->normalizarEmailDoPedido($request);
        $data = $request->validate(
            $this->regras($user),
            $this->mensagens(),
        );
        $this->assertEmailLivre($data['email'], $user);

        // Trava a barbearia: duas mudanças simultâneas não deixam ninguém como Dono.
        return DB::transaction(function () use ($request, $user, $data) {
            app(CurrentTenant::class)->getOrFail()->newQuery()->whereKey(app(CurrentTenant::class)->id())->lockForUpdate()->first();
            $user = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $this->assertNaoRemoveUltimoDono($user, $data['perfil']);

            return $this->aplicarAlteracoes($request, $user, $data);
        });
    }

    /** @param array<string, mixed> $data */
    private function aplicarAlteracoes(Request $request, User $user, array $data): UserResource
    {

        $mudouEmail = User::normalizarEmail($user->email) !== User::normalizarEmail($data['email']);
        $resetPorOutro = filled($data['senha'] ?? null) && ! $request->user()?->is($user);
        if ($mudouEmail || $resetPorOutro) {
            $motivo = $mudouEmail ? 'email_alterado' : 'senha_administrativa';
            app(RevogacaoLoginRede::class)->usuario($user, $motivo, true, (string) $request->user()->id);
            TenantAudit::log('user_login_network_ownership_revoked', 'user', $user->id, ['motivo' => $motivo]);
        }
        $user->update(array_filter([
            'name' => $data['nome'],
            'email' => User::normalizarEmail($data['email']),
            // Senha em branco no formulário = manter a atual.
            'password' => $data['senha'] ?? null,
        ], fn ($v) => $v !== null));
        $trocouSenha = filled($data['senha'] ?? null);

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

        // Nova senha ou novo perfil valem já: as sessões abertas dessa pessoa
        // caem (quem faz a mudança mantém a própria sessão atual).
        if ($mudouEmail || $trocouSenha || $perfilAnterior !== $data['perfil']) {
            $user->encerrarSessoes($this->sessaoAtual($request, $user));
        }
        if ($trocouSenha && ! $request->user()?->is($user)) {
            $user->removerInscricoesPush();
        }

        return new UserResource($user->fresh());
    }

    /**
     * Desativa ou reativa o acesso de alguém da equipe à barbearia. Desativar
     * derruba as sessões na hora; o histórico (autoria, agenda) fica.
     */
    public function acesso(Request $request, User $user)
    {
        $data = $request->validate(['ativo' => ['required', 'boolean']], [
            'ativo.required' => 'Informe se o acesso fica ativo.',
        ]);

        abort_unless($user->hasAnyRole(self::PERFIS), 404);
        if (! $data['ativo'] && $request->user()?->is($user)) {
            throw ValidationException::withMessages(['ativo' => 'Você não pode desativar o seu próprio acesso.']);
        }

        return DB::transaction(function () use ($user, $data) {
            // Trava a barbearia: duas desativações simultâneas não deixam ninguém como Dono.
            app(CurrentTenant::class)->getOrFail()->newQuery()->whereKey(app(CurrentTenant::class)->id())->lockForUpdate()->first();
            $user = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            if (! $data['ativo'] && $user->hasRole('dono')
                && User::role('dono')->whereNull('disabled_at')->where('id', '!=', $user->id)->doesntExist()) {
                throw ValidationException::withMessages(['ativo' => 'Este é o único Dono com acesso ativo — promova outro antes de desativar este.']);
            }

            $estavaAtivo = $user->disabled_at === null;
            if ($data['ativo'] && ! $estavaAtivo) {
                $limites = UsageLimitManager::for(app(CurrentTenant::class)->getOrFail());
                if (! $limites->canCreate('users')) {
                    throw ValidationException::withMessages([
                        'ativo' => $limites->motivoTrocaAgendada('users') ?? 'Limite de usuários do seu plano atingido. Desative outro acesso ou faça upgrade.',
                    ]);
                }
            }
            if ($estavaAtivo !== $data['ativo']) {
                $user->forceFill(['disabled_at' => $data['ativo'] ? null : now()])->save();
                if (! $data['ativo']) {
                    $user->encerrarSessoes();
                    $user->removerInscricoesPush();
                }
                TenantAudit::log($data['ativo'] ? 'user_reactivated' : 'user_deactivated', 'user', $user->id);
            }

            return new UserResource($user->fresh());
        });
    }

    /** O e-mail é guardado e comparado em minúsculas. */
    private function normalizarEmailDoPedido(Request $request): void
    {
        if (is_string($request->input('email'))) {
            $request->merge(['email' => User::normalizarEmail($request->input('email'))]);
        }
    }

    /** Único na barbearia sem diferença de maiúsculas (contas antigas podem ter maiúsculas). */
    private function assertEmailLivre(string $email, ?User $user = null): void
    {
        $existe = User::whereRaw('LOWER(email) = ?', [$email])
            ->when($user, fn ($q) => $q->whereKeyNot($user->id))
            ->exists();
        if ($existe) {
            throw ValidationException::withMessages(['email' => 'Já existe um usuário com esse e-mail.']);
        }
    }

    /** Id do token da requisição quando é a própria pessoa (para não derrubar a si mesma). */
    private function sessaoAtual(Request $request, User $user): ?int
    {
        $atual = $request->user();
        if (! $atual instanceof User || ! $atual->is($user)) {
            return null;
        }
        $token = $atual->currentAccessToken();

        return $token && isset($token->id) ? (int) $token->id : null;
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
                Rule::exists('barbeiros', 'id')->where(fn ($q) => $q->where('tenant_id', app(CurrentTenant::class)->id())),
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

        $outrosDonos = User::role('dono')->whereNull('disabled_at')->where('id', '!=', $user->id)->count();

        if ($outrosDonos === 0) {
            throw ValidationException::withMessages([
                'perfil' => 'Este é o único usuário com perfil Dono — promova outro antes de alterar este.',
            ]);
        }
    }
}

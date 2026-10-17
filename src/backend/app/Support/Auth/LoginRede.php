<?php

namespace App\Support\Auth;

use App\Enums\TenantStatus;
use App\Http\Controllers\Api\AuthController;
use App\Models\Organization;
use App\Models\OrganizationLoginBinding as Binding;
use App\Models\OrganizationLoginExchange as Exchange;
use App\Models\OrganizationLoginSession as Family;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\SubscriptionGate;
use App\Support\TenantUrlGenerator;
use Carbon\CarbonInterface;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;
use Laravel\Sanctum\Sanctum;

class LoginRede
{
    public const PERFIS = ['dono', 'gerente'];

    public function iniciar(Request $request, array $data): array
    {
        $dest = app(CurrentTenant::class)->getOrFail();

        return DB::transaction(function () use ($request, $data, $dest) {
            $org = Organization::whereKey($dest->organization_id)->lockForUpdate()->first();
            $this->exigir($org?->ativa() === true, 403);
            $tenants = $this->tenants([$dest->id, $data['origemUnidadeId']]);
            $source = $tenants[$data['origemUnidadeId']] ?? null;
            $dest = $tenants[$dest->id] ?? null;
            $this->unidade($source, $org->id);
            $this->unidade($dest, $org->id);
            $this->exigir($source->id !== $dest->id, 422);
            $this->host($request, $dest);
            $e = Exchange::create([
                'organization_id' => $org->id,
                'source_tenant_id' => $source->id, 'destination_tenant_id' => $dest->id,
                'source_origin' => $this->origin($source), 'destination_origin' => $this->origin($dest),
                'intention_hash' => hash('sha256', $data['intencao']), 'state_hash' => hash('sha256', $data['state']),
                'code_challenge' => $data['codeChallenge'], 'expires_at' => now()->addSeconds(60),
            ]);

            return ['transacaoId' => $e->id, 'expiraEm' => $e->expires_at->toIso8601String(),
                'autorizarUrl' => $e->source_origin.'/admin/rede/autorizar.html#'.http_build_query([
                    'transacaoId' => $e->id, 'intencao' => $data['intencao'], 'state' => $data['state'],
                ])];
        });
    }

    public function autorizar(Request $request, array $data): array
    {
        $sourcePat = $request->user()?->currentAccessToken();
        $this->exigir($sourcePat instanceof PersonalAccessToken, 401);

        return DB::transaction(function () use ($request, $data, $sourcePat) {
            $e = Exchange::find($data['transacaoId']);
            $this->exigir($e !== null, 422);
            $org = Organization::whereKey($e->organization_id)->lockForUpdate()->first();
            $this->exigir($org?->ativa() === true, 403);
            // The organization lock serializes all network exchanges/grants;
            // local revocation serializes on the same tenant and User locks below.
            $sourcePat = $this->pat($sourcePat->id);
            $this->exigir($sourcePat !== null, 401);
            $family = $sourcePat->login_rede_session_id ? Family::find($sourcePat->login_rede_session_id) : Family::where('root_token_id', $sourcePat->id)->first();
            $rootPat = $family ? $this->pat($family->root_token_id) : $sourcePat;
            $this->exigir($rootPat !== null, 401);
            $rootBinding = $family ? Binding::find($family->root_binding_id) : null;
            $tenants = $this->tenants([$e->source_tenant_id, $e->destination_tenant_id, $rootBinding?->tenant_id]);
            $source = $tenants[$e->source_tenant_id] ?? null;
            $dest = $tenants[$e->destination_tenant_id] ?? null;
            $this->unidade($source, $org->id);
            $this->unidade($dest, $org->id);
            $this->host($request, $source);
            $this->exigir(app(CurrentTenant::class)->id() === $source->id, 403);
            $sourceBinding = Binding::where('organization_id', $org->id)->where('tenant_id', $source->id)
                ->where('user_id', (string) $sourcePat->tokenable_id)->whereNull('revoked_at')->first();
            $destBinding = $sourceBinding ? Binding::where('group_id', $sourceBinding->group_id)->where('tenant_id', $dest->id)->whereNull('revoked_at')->first() : null;
            $this->exigir($sourceBinding !== null && $destBinding !== null, 403);
            $rootBinding ??= $sourceBinding;
            $users = $this->users([$rootBinding, $sourceBinding, $destBinding], $tenants, true);
            foreach ([$rootBinding, $sourceBinding, $destBinding] as $binding) {
                $this->binding($binding, $org->id, $sourceBinding->group_id, $users, true);
            }
            if ($family) {
                $family = Family::whereKey($family->id)->lockForUpdate()->first();
                $this->family($family, $rootPat, $rootBinding, $org->id);
            } else {
                $this->root($rootPat, $users[$rootBinding->user_id]);
                $family = Family::create([
                    'organization_id' => $org->id, 'group_id' => $sourceBinding->group_id,
                    'root_token_id' => $rootPat->id, 'root_user_id' => $rootBinding->user_id,
                    'root_binding_id' => $rootBinding->id, 'expires_at' => $this->expiration($rootPat),
                ]);
            }
            $e = Exchange::whereKey($e->id)->lockForUpdate()->first();
            $this->exigir($e->authorized_at === null && $e->consumed_at === null && $e->expires_at->isFuture(), 422);
            $this->exigir($e->destination_tenant_id === $data['destinoUnidadeId']
                && hash_equals($e->intention_hash, hash('sha256', $data['intencao']))
                && hash_equals($e->state_hash, hash('sha256', $data['state'])), 422);
            $this->exigir($e->source_origin === $this->origin($source) && $e->destination_origin === $this->origin($dest), 403);
            $sourcePat = $this->pat($sourcePat->id, true);
            $rootPat = $this->pat($rootPat->id, true);
            $this->source($sourcePat, $users[$sourceBinding->user_id], $sourceBinding, $family);
            $this->root($rootPat, $users[$rootBinding->user_id]);
            $code = self::random();
            $e->forceFill(['session_id' => $family->id, 'source_token_id' => $sourcePat->id,
                'source_binding_id' => $sourceBinding->id, 'destination_binding_id' => $destBinding->id,
                'code_hash' => hash('sha256', $code), 'authorized_at' => now()])->save();

            return ['callbackUrl' => $e->destination_origin.'/admin/rede/retorno.html#'.http_build_query([
                'transacaoId' => $e->id, 'codigo' => $code, 'state' => $data['state'],
            ])];
        });
    }

    public function trocar(Request $request, array $data): array
    {
        return DB::transaction(function () use ($request, $data) {
            $e = Exchange::find($data['transacaoId']);
            $this->exigir($e !== null && $e->session_id !== null, 422);
            $org = Organization::whereKey($e->organization_id)->lockForUpdate()->first();
            $this->exigir($org?->ativa() === true, 403);
            $family = Family::find($e->session_id);
            $this->exigir($family !== null, 401);
            $rootBinding = Binding::find($family->root_binding_id);
            $sourceBinding = Binding::find($e->source_binding_id);
            $destBinding = Binding::find($e->destination_binding_id);
            $this->exigir($rootBinding && $sourceBinding && $destBinding, 403);
            $tenants = $this->tenants([$rootBinding->tenant_id, $sourceBinding->tenant_id, $destBinding->tenant_id]);
            foreach ($tenants as $t) {
                $this->unidade($t, $org->id);
            }
            $dest = $tenants[$destBinding->tenant_id];
            $this->host($request, $dest);
            $this->exigir(app(CurrentTenant::class)->id() === $dest->id, 403);
            $users = $this->users([$rootBinding, $sourceBinding, $destBinding], $tenants, true);
            foreach ([$rootBinding, $sourceBinding, $destBinding] as $b) {
                $this->binding($b, $org->id, $family->group_id, $users, true);
            }
            $family = Family::whereKey($family->id)->lockForUpdate()->first();
            $e = Exchange::whereKey($e->id)->lockForUpdate()->first();
            $this->exigir($e->authorized_at !== null && $e->consumed_at === null && $e->expires_at->isFuture()
                && hash_equals((string) $e->code_hash, hash('sha256', $data['codigo']))
                && hash_equals($e->state_hash, hash('sha256', $data['state']))
                && hash_equals($e->code_challenge, self::base64url(hash('sha256', $data['codeVerifier'], true))), 422);
            $this->exigir($e->source_origin === $this->origin($tenants[$sourceBinding->tenant_id])
                && $e->destination_origin === $this->origin($dest), 403);
            $rootPat = $this->pat($family->root_token_id, true);
            $sourcePat = $this->pat($e->source_token_id, true);
            $this->family($family, $rootPat, $rootBinding, $org->id);
            $this->root($rootPat, $users[$rootBinding->user_id]);
            $this->source($sourcePat, $users[$sourceBinding->user_id], $sourceBinding, $family);
            $expiration = $this->expiration($rootPat)->min($family->expires_at)->min($this->expiration($sourcePat));
            $this->exigir($expiration->isFuture(), 401);
            $this->exigir(Exchange::whereKey($e->id)->whereNull('consumed_at')->update(['consumed_at' => now()]) === 1, 422);
            $user = $users[$destBinding->user_id];
            $token = $user->createToken('spa-rede', ['*'], $expiration);
            $token->accessToken->forceFill(['login_rede_session_id' => $family->id, 'login_rede_binding_id' => $destBinding->id])->save();

            return ['token' => $token->plainTextToken, 'user' => app(AuthController::class)->userPayload($user)];
        });
    }

    /** No cache: guard provenance is checked even on endpoints not using tenant_staff. */
    public function validarDerivada(User $user, PersonalAccessToken $pat, ?Request $request = null): void
    {
        $family = Family::find($pat->login_rede_session_id);
        $this->exigir($family !== null && $family->revoked_at === null && $family->expires_at->isFuture(), 401);
        $org = Organization::find($family->organization_id);
        $rootBinding = Binding::find($family->root_binding_id);
        $binding = Binding::find($pat->login_rede_binding_id);
        $this->exigir($org?->ativa() === true && $rootBinding && $binding, 401);
        $rootTenant = Tenant::find($rootBinding->tenant_id);
        $dest = Tenant::find($binding->tenant_id);
        $this->unidade($rootTenant, $org->id, 401);
        $this->unidade($dest, $org->id, 401);
        if ($request !== null) {
            $this->exigir($request->getSchemeAndHttpHost() === $this->origin($dest), 401);
        }
        $users = $this->users([$rootBinding, $binding], [$rootTenant->id => $rootTenant, $dest->id => $dest]);
        $this->binding($rootBinding, $org->id, $family->group_id, $users, false, 401);
        $this->binding($binding, $org->id, $family->group_id, $users, false, 401);
        $this->exigir((string) $binding->user_id === (string) $user->id && $binding->tenant_id === $user->tenant_id, 401);
        $rootPat = $this->pat($family->root_token_id);
        $this->family($family, $rootPat, $rootBinding, $org->id);
        $this->root($rootPat, $users[$rootBinding->user_id]);
        // Every authorized participant remains part of the provenance ledger.
        // Removing an intermediate account must also stop a later hop A -> B.
        $ids = Exchange::where('session_id', $family->id)->whereNotNull('authorized_at')
            ->get(['source_binding_id', 'destination_binding_id'])
            ->flatMap(fn ($e) => [$e->source_binding_id, $e->destination_binding_id])->unique();
        $participants = Binding::whereIn('id', $ids)->get();
        $this->exigir($participants->count() === $ids->count(), 401);
        foreach ($participants as $participant) {
            $t = Tenant::find($participant->tenant_id);
            $this->unidade($t, $org->id, 401);
            $u = $this->localUser($participant->tenant_id, (string) $participant->user_id);
            $this->exigir($this->gestor($u), 401);
            $this->binding($participant, $org->id, $family->group_id, [$participant->user_id => $u], false, 401);
        }
        $this->exigir($this->expiration($pat)->isFuture(), 401);
    }

    public function logout(User $user, PersonalAccessToken $pat): void
    {
        DB::transaction(function () use ($user, $pat) {
            Tenant::whereKey($user->tenant_id)->lockForUpdate()->first();
            $this->localUser($user->tenant_id, (string) $user->id, true);
            $query = $pat->login_rede_session_id ? Family::whereKey($pat->login_rede_session_id) : Family::where('root_token_id', $pat->id);
            app(RevogacaoLoginRede::class)->familias($query, 'logout', true);
            $this->pat($pat->id)?->delete();
        });
    }

    public function acesso(User $user, Tenant $source, Tenant $dest): array
    {
        $result = ['podeTrocar' => false, 'perfilDestino' => null, 'motivo' => 'Acesso não vinculado. Fale com a AW Code.', 'iniciarUrl' => null];
        if (! $this->gestor($user) || $source->organization_id === null || $source->organization_id !== $dest->organization_id) {
            return $result;
        }
        $a = Binding::where('organization_id', $source->organization_id)->where('tenant_id', $source->id)->where('user_id', $user->id)->whereNull('revoked_at')->first();
        $b = $a ? Binding::where('group_id', $a->group_id)->where('tenant_id', $dest->id)->whereNull('revoked_at')->first() : null;
        $target = $b ? $this->localUser($dest->id, (string) $b->user_id) : null;
        if (! $target || ! $this->gestor($target) || $dest->status !== TenantStatus::Active || $dest->is_system
            || ! SubscriptionGate::for($source)->allowsPlatformAccess() || ! SubscriptionGate::for($dest)->allowsPlatformAccess()) {
            return $result;
        }
        $pat = $user->currentAccessToken();
        try {
            $this->exigir($pat instanceof PersonalAccessToken && $pat->exists, 401);
            if ($pat->login_rede_session_id !== null) {
                $this->validarDerivada($user, $pat);
            } else {
                $this->root($pat, $user);
                $family = Family::where('root_token_id', $pat->id)->first();
                $this->exigir($family === null || ($family->revoked_at === null && $family->expires_at->isFuture()), 401);
            }
        } catch (HttpResponseException) {
            $result['motivo'] = 'Entre novamente nesta unidade para trocar sem repetir o login.';

            return $result;
        }

        return ['podeTrocar' => true, 'perfilDestino' => $target->hasRole('dono') ? 'dono' : 'gerente', 'motivo' => null,
            'iniciarUrl' => $this->origin($dest).'/admin/rede/iniciar.html?'.http_build_query(['origemUnidadeId' => $source->id])];
    }

    public function localUser(string $tenantId, string $id, bool $lock = false): ?User
    {
        $tenant = Tenant::find($tenantId);
        if (! $tenant) {
            return null;
        }

        return app(CurrentTenant::class)->run($tenant, fn () => User::whereKey($id)->when($lock, fn ($q) => $q->lockForUpdate())->first());
    }

    public function gestor(?User $user): bool
    {
        return $user !== null && ! $user->isPlatformAdmin() && $user->disabled_at === null && $user->hasAnyRole(self::PERFIS);
    }

    public function origin(Tenant $tenant): string
    {
        $url = app(TenantUrlGenerator::class)->frontend($tenant);
        $this->exigir(parse_url($url, PHP_URL_HOST) === $tenant->subdomain.'.'.config('tenant.domain'), 403);

        return rtrim($url, '/');
    }

    private function host(Request $request, Tenant $tenant): void
    {
        $this->exigir($request->getSchemeAndHttpHost() === $this->origin($tenant), 403);
        $this->exigir(! $request->headers->has('Origin') || $request->header('Origin') === $this->origin($tenant), 403);
        $this->exigir(! in_array($request->header('Sec-Fetch-Site'), ['cross-site', 'same-site'], true), 403);
    }

    private function tenants(array $ids): array
    {
        return Tenant::whereIn('id', array_filter(array_unique($ids)))->orderBy('id')->lockForUpdate()->get()->keyBy('id')->all();
    }

    private function users(array $bindings, array $tenants, bool $lock = false): array
    {
        $result = [];
        usort($bindings, fn ($a, $b) => $a->user_id <=> $b->user_id);
        foreach ($bindings as $b) {
            $this->exigir(isset($tenants[$b->tenant_id]), 401);
            $u = $this->localUser($b->tenant_id, (string) $b->user_id, $lock);
            $this->exigir($this->gestor($u), 401);
            $result[$b->user_id] = $u;
        }

        return $result;
    }

    private function binding(Binding $b, string $org, string $group, array $users, bool $lock = false, int $status = 403): void
    {
        $fresh = Binding::whereKey($b->id)->when($lock, fn ($q) => $q->lockForUpdate())->first();
        $this->exigir($fresh !== null && $fresh->revoked_at === null && $fresh->organization_id === $org && $fresh->group_id === $group
            && isset($users[$fresh->user_id]) && $users[$fresh->user_id]->tenant_id === $fresh->tenant_id, $status);
    }

    private function unidade(?Tenant $t, string $org, int $status = 403): void
    {
        $this->exigir($t !== null && ! $t->is_system && $t->status === TenantStatus::Active && $t->organization_id === $org, $status);
        if (! SubscriptionGate::for($t)->allowsPlatformAccess()) {
            $this->fail($status, $status === 401 ? 'login_rede_sessao_invalida' : 'subscription_inactive');
        }
    }

    private function pat(int $id, bool $lock = false): ?PersonalAccessToken
    {
        $model = Sanctum::personalAccessTokenModel();

        return $model::whereKey($id)->when($lock, fn ($q) => $q->lockForUpdate())->first();
    }

    private function root(?PersonalAccessToken $pat, User $user): void
    {
        $this->exigir($pat !== null && $pat->login_rede_session_id === null && $pat->login_rede_blocked_at === null
            && in_array($pat->name, ['spa', 'spa-google'], true) && $pat->tokenable_type === $user->getMorphClass()
            && (string) $pat->tokenable_id === (string) $user->id && $this->expiration($pat)->isFuture(), 401);
    }

    private function source(?PersonalAccessToken $pat, User $user, Binding $binding, Family $family): void
    {
        $this->exigir($pat !== null && $pat->tokenable_type === $user->getMorphClass() && (string) $pat->tokenable_id === (string) $user->id
            && $pat->login_rede_blocked_at === null && $this->expiration($pat)->isFuture(), 401);
        if ($pat->login_rede_session_id !== null) {
            $this->exigir($pat->login_rede_session_id === $family->id && $pat->login_rede_binding_id === $binding->id, 401);
        } else {
            $this->exigir((int) $family->root_token_id === (int) $pat->id, 401);
        }
    }

    private function family(?Family $f, ?PersonalAccessToken $root, Binding $binding, string $org): void
    {
        $this->exigir($f !== null && $root !== null && $f->revoked_at === null && $f->expires_at->isFuture()
            && $f->organization_id === $org && $f->root_binding_id === $binding->id && (int) $f->root_token_id === (int) $root->id, 401);
    }

    private function expiration(PersonalAccessToken $pat): CarbonInterface
    {
        $minutes = (int) config('sanctum.expiration');
        $expiry = $pat->expires_at?->copy();
        if ($minutes > 0) {
            $limit = $pat->created_at->copy()->addMinutes($minutes);
            $expiry = $expiry ? $expiry->min($limit) : $limit;
        }
        if (! $expiry) {
            $this->fail(403, 'login_rede_indisponivel');
        }

        return $expiry;
    }

    private function exigir(bool $condition, int $status): void
    {
        if (! $condition) {
            $this->fail($status);
        }
    }

    private function fail(int $status, ?string $code = null): never
    {
        $code ??= match ($status) {
            401 => 'login_rede_sessao_invalida', 422 => 'login_rede_transacao_invalida', default => 'login_rede_acesso_negado',
        };
        $message = match ($code) {
            'subscription_inactive' => 'Assinatura inativa. Regularize o pagamento para continuar.',
            'login_rede_sessao_invalida' => 'Sua sessão não permite esta troca. Entre novamente.',
            'login_rede_transacao_invalida' => 'Troca inválida ou expirada. Comece novamente.',
            'login_rede_indisponivel' => 'A troca contínua está indisponível para esta sessão. Fale com a AW Code.',
            default => 'Acesso à unidade não vinculado ou indisponível. Fale com a AW Code.',
        };
        throw new HttpResponseException(response()->json(['message' => $message, 'code' => $code], $status,
            ['Cache-Control' => 'no-store, private', 'Referrer-Policy' => 'no-referrer', 'X-Robots-Tag' => 'noindex, nofollow']));
    }

    public static function base64url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function random(): string
    {
        return self::base64url(random_bytes(32));
    }
}

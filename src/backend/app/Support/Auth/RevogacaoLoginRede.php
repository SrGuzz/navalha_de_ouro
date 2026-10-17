<?php

namespace App\Support\Auth;

use App\Models\OrganizationLoginBinding as Binding;
use App\Models\OrganizationLoginExchange as Exchange;
use App\Models\OrganizationLoginSession as Family;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Laravel\Sanctum\Sanctum;

/** Call under the authority lock (organization, tenant or User), in its transaction. */
class RevogacaoLoginRede
{
    public function usuario(User $user, string $motivo, bool $revogarVinculos = false, ?string $ator = null): void
    {
        $bindings = Binding::where('user_id', $user->id)->where('tenant_id', $user->tenant_id)
            ->orderBy('id')->lockForUpdate()->get();
        if ($revogarVinculos) {
            Binding::whereIn('id', $bindings->pluck('id'))->whereNull('revoked_at')
                ->update(['revoked_at' => now(), 'revoked_by' => $ator, 'motivo' => $motivo, 'updated_at' => now()]);
        }
        $ids = $bindings->pluck('id');
        $this->familias(Family::where(function (Builder $q) use ($user, $ids) {
            $q->where('root_user_id', $user->id)->orWhereIn('id', Exchange::select('session_id')
                ->whereNotNull('session_id')->where(fn ($e) => $e->whereIn('source_binding_id', $ids)->orWhereIn('destination_binding_id', $ids)));
        }), $motivo);
    }

    public function vinculo(Binding $binding, string $motivo, ?string $ator = null): void
    {
        if ($binding->revoked_at === null) {
            $binding->forceFill(['revoked_at' => now(), 'revoked_by' => $ator, 'motivo' => $motivo])->save();
        }
        $this->familias(Family::where('root_binding_id', $binding->id)->orWhereIn('id', Exchange::select('session_id')
            ->whereNotNull('session_id')->where(fn ($q) => $q->where('source_binding_id', $binding->id)->orWhere('destination_binding_id', $binding->id))), $motivo);
    }

    public function tenant(string $tenantId, string $motivo, bool $revogarVinculos = false, ?string $ator = null): void
    {
        $ids = Binding::where('tenant_id', $tenantId)->orderBy('id')->lockForUpdate()->pluck('id');
        if ($revogarVinculos) {
            Binding::whereIn('id', $ids)->whereNull('revoked_at')->update(['revoked_at' => now(), 'revoked_by' => $ator, 'motivo' => $motivo, 'updated_at' => now()]);
        }
        $this->familias(Family::whereIn('root_binding_id', $ids)->orWhereIn('id', Exchange::select('session_id')
            ->whereNotNull('session_id')->where(fn ($q) => $q->where('source_tenant_id', $tenantId)->orWhere('destination_tenant_id', $tenantId))), $motivo);
        Exchange::whereNull('session_id')->where(fn ($q) => $q->where('source_tenant_id', $tenantId)->orWhere('destination_tenant_id', $tenantId))
            ->whereNull('consumed_at')->update(['consumed_at' => now()]);
    }

    public function organizacao(string $id, ?string $ator = null): void
    {
        Binding::where('organization_id', $id)->whereNull('revoked_at')->update(['revoked_at' => now(), 'revoked_by' => $ator, 'motivo' => 'rede_desativada', 'updated_at' => now()]);
        $this->familias(Family::where('organization_id', $id), 'rede_desativada');
        Exchange::where('organization_id', $id)->whereNull('consumed_at')->update(['consumed_at' => now()]);
    }

    public function familias(Builder $query, string $motivo, bool $apagarRaiz = false): void
    {
        foreach ($query->orderBy('id')->lockForUpdate()->get() as $family) {
            if ($family->revoked_at === null) {
                $family->forceFill(['revoked_at' => now(), 'motivo' => $motivo])->save();
            }
            Exchange::where('session_id', $family->id)->whereNull('consumed_at')->update(['consumed_at' => now()]);
            $pat = Sanctum::personalAccessTokenModel();
            $pat::where('login_rede_session_id', $family->id)->delete();
            if ($apagarRaiz) {
                $pat::whereKey($family->root_token_id)->delete();
            } else {
                $pat::whereKey($family->root_token_id)->update(['login_rede_blocked_at' => now()]);
            }
        }
    }
}

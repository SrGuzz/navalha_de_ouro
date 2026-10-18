<?php

namespace App\Support\Tenant;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Database\Eloquent\Builder;

/** Explicit HTTP authorization; never changes the models' global scopes. */
class AcessoDoBarbeiro
{
    private const PERFIS_INTEGRAIS = ['dono', 'gerente', 'recepcao'];

    public function clientes(Builder $query, mixed $actor): Builder
    {
        $this->exigirEquipe($actor);
        $query->where('clientes.tenant_id', app(CurrentTenant::class)->id());
        if ($actor->hasAnyRole(self::PERFIS_INTEGRAIS)) {
            return $query;
        }
        $barbeiroId = $this->barbeiroId($actor);
        if ($barbeiroId === null) {
            return $query->whereRaw('1 = 0');
        }

        // The product defines the link by ANY appointment, regardless of its
        // status/date. Duplicate appointments do not duplicate client rows.
        return $query->whereHas('agendamentos', fn (Builder $q) => $q
            ->where('barbeiro_id', $barbeiroId)
            ->whereColumn('agendamentos.tenant_id', 'clientes.tenant_id'));
    }

    public function exigirCliente(mixed $actor, Cliente $cliente): void
    {
        $tenantId = app(CurrentTenant::class)->id();
        abort_unless($tenantId !== null && $cliente->tenant_id === $tenantId, 403);
        if ($actor instanceof Cliente) {
            abort_unless($actor->tenant_id === $tenantId && $actor->id === $cliente->id, 403, 'Você só pode acessar a sua própria conta.');

            return;
        }

        abort_unless($this->clientes(Cliente::query(), $actor)->whereKey($cliente->id)->exists(), 403,
            'Você só pode acessar a ficha de quem tem agendamento com você.');
    }

    public function agendamentos(Builder $query, mixed $actor): Builder
    {
        $this->exigirEquipe($actor);
        $query->where('agendamentos.tenant_id', app(CurrentTenant::class)->id());
        if ($actor->hasAnyRole(self::PERFIS_INTEGRAIS)) {
            return $query;
        }
        $id = $this->barbeiroId($actor);

        return $id === null ? $query->whereRaw('1 = 0') : $query->where('barbeiro_id', $id);
    }

    public function exigirAgendamento(mixed $actor, Agendamento $agendamento): void
    {
        abort_unless($this->agendamentos(Agendamento::query(), $actor)->whereKey($agendamento->id)->exists(), 403,
            'Você só pode acessar os seus próprios agendamentos.');
    }

    public function exigirProfissional(mixed $actor, string $barbeiroId): void
    {
        $this->exigirEquipe($actor);
        if (! $actor->hasAnyRole(self::PERFIS_INTEGRAIS)) {
            $id = $this->barbeiroId($actor);
            abort_unless($id !== null && $id === $barbeiroId, 403, 'Você só pode agendar na sua própria agenda.');
        }
    }

    private function exigirEquipe(mixed $actor): void
    {
        $tenantId = app(CurrentTenant::class)->id();
        abort_unless($tenantId !== null && $actor instanceof User && ! $actor->isPlatformAdmin()
            && $actor->tenant_id === $tenantId && $actor->disabled_at === null
            && $actor->hasAnyRole(User::PERFIS_EQUIPE), 403, 'Acesso restrito à equipe da barbearia.');
    }

    private function barbeiroId(User $user): ?string
    {
        if (! $user->hasRole('barbeiro') || ! $user->barbeiro_id) {
            return null;
        }

        return Barbeiro::where('tenant_id', app(CurrentTenant::class)->id())->whereKey($user->barbeiro_id)->value('id');
    }
}

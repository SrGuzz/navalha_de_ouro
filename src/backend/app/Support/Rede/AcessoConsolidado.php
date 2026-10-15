<?php

namespace App\Support\Rede;

use App\Enums\TenantStatus;
use App\Enums\UserType;
use App\Models\Organization;
use App\Models\OrganizationMember;
use App\Models\Tenant;
use App\Models\User;
use App\Support\Platform\PlatformAudit;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Quem vê o relatório consolidado da rede. Só a AW Code concede ou revoga, e
 * só para donos ativos da matriz. O acesso não fica "guardado" no login: cada
 * pedido do painel confere de novo a rede ativa, a matriz atual, o perfil de
 * dono, a conta ativa e o acesso não revogado (`pode`).
 *
 * Organization e OrganizationMember não têm TenantScope e User é consultado
 * sempre pelo tenant da matriz, explicitamente.
 */
class AcessoConsolidado
{
    /**
     * Donos ativos da matriz, com o estado do acesso de cada um, mais os
     * acessos ainda não revogados de quem deixou de poder usá-los (perdeu o
     * perfil de dono, teve a conta desativada, é da matriz anterior ou a rede
     * foi desativada). Esses ficam guardados, sem valer (`pode` recusa), até
     * a AW Code revogar; voltam a valer só se a pessoa voltar a se encaixar.
     *
     * @return list<array{userId: string, nome: string, email: string, ativo: bool, concedidoEm: ?string, elegivel: bool, motivo: ?string}>
     */
    public function donos(Organization $organization): array
    {
        $donos = $organization->primary_tenant_id !== null
            ? $this->donosDaMatriz($organization->primary_tenant_id)->keyBy(fn (User $u) => (int) $u->id)
            : collect();
        $acessos = OrganizationMember::query()
            ->where('organization_id', $organization->id)
            ->get()
            ->keyBy('user_id');
        $foraDaLista = $acessos->filter(fn (OrganizationMember $a) => $a->ativo() && ! $donos->has($a->user_id))->keys()->all();
        $pessoas = $donos->union($foraDaLista
            ? User::query()->whereIn('id', $foraDaLista)->get(['id', 'name', 'email', 'tenant_id', 'disabled_at', 'user_type'])->keyBy(fn (User $u) => (int) $u->id)
            : collect());

        // `pode` também exige a matriz ativa (o painel dela nem abre sem isso).
        $matrizAtiva = $this->matrizAtiva($organization->primary_tenant_id);

        return $pessoas
            ->map(function (User $u) use ($acessos, $organization, $donos, $matrizAtiva) {
                $acesso = $acessos->get((int) $u->id);
                $ativo = $acesso !== null && $acesso->ativo();
                $motivo = $this->motivoInelegivel($organization, $matrizAtiva, $u, $donos->has((int) $u->id), $ativo ? $acesso : null);

                return [
                    'userId' => (string) $u->id,
                    'nome' => (string) $u->name,
                    'email' => (string) $u->email,
                    'ativo' => $ativo,
                    'concedidoEm' => $ativo ? $acesso->concedido_em?->toIso8601String() : null,
                    'elegivel' => $motivo === null,
                    'motivo' => $motivo,
                ];
            })
            ->sortBy(fn (array $l) => mb_strtolower($l['nome']))
            ->values()->all();
    }

    /** Por que esta pessoa não pode ver o consolidado agora (null = pode, se tiver acesso). */
    private function motivoInelegivel(Organization $org, bool $matrizAtiva, User $u, bool $donoDaMatriz, ?OrganizationMember $acesso): ?string
    {
        return match (true) {
            ! $org->ativa() => 'A rede está desativada.',
            $org->primary_tenant_id !== null && ! $matrizAtiva => 'A matriz está suspensa ou desativada.',
            $u->disabled_at !== null => 'A conta está desativada.',
            $org->primary_tenant_id === null || $u->tenant_id !== $org->primary_tenant_id
                || ($acesso !== null && $acesso->tenant_id !== $org->primary_tenant_id) => 'Não é da matriz atual da rede.',
            ! $donoDaMatriz => 'Não é mais dono da matriz.',
            default => null,
        };
    }

    /** Libera o consolidado a um dono ativo da matriz. Repetir não muda nada. */
    public function conceder(Organization $organization, string $userId, ?string $ator): void
    {
        DB::transaction(function () use ($organization, $userId, $ator) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            if (! $org->ativa() || $org->primary_tenant_id === null) {
                $this->recusar('A rede precisa estar ativa e ter uma matriz.');
            }
            if (! $this->matrizAtiva($org->primary_tenant_id)) {
                $this->recusar('A matriz está suspensa ou desativada.');
            }
            $dono = ctype_digit($userId)
                ? $this->donosDaMatriz($org->primary_tenant_id)->firstWhere('id', (int) $userId)
                : null;
            if ($dono === null) {
                $this->recusar('Escolha um dono ativo da matriz.');
            }

            $acesso = OrganizationMember::query()
                ->where('organization_id', $org->id)->where('user_id', $dono->id)
                ->lockForUpdate()->first();
            if ($acesso !== null && $acesso->ativo() && $acesso->tenant_id === $org->primary_tenant_id) {
                return;
            }

            $acesso ??= new OrganizationMember(['organization_id' => $org->id, 'user_id' => $dono->id]);
            $acesso->forceFill([
                'tenant_id' => $org->primary_tenant_id,
                'papel' => OrganizationMember::PAPEL_CONSOLIDADO,
                'concedido_em' => now(),
                'disabled_at' => null,
            ])->save();

            PlatformAudit::log($ator, 'organization_report_access_granted', 'organization', $org->id, [
                'user' => (string) $dono->id,
                'matriz' => $org->primary_tenant_id,
            ]);
        });
    }

    /** Tira o acesso (fica o registro, com a data). Sem acesso ativo, não faz nada. */
    public function revogar(Organization $organization, string $userId, ?string $ator): void
    {
        if (! ctype_digit($userId)) {
            return;
        }

        DB::transaction(function () use ($organization, $userId, $ator) {
            $org = Organization::whereKey($organization->id)->lockForUpdate()->firstOrFail();
            $acesso = OrganizationMember::query()
                ->where('organization_id', $org->id)->where('user_id', (int) $userId)
                ->whereNull('disabled_at')
                ->lockForUpdate()->first();
            if ($acesso === null) {
                return;
            }

            $acesso->forceFill(['disabled_at' => now()])->save();
            PlatformAudit::log($ator, 'organization_report_access_revoked', 'organization', $org->id, [
                'user' => (string) $acesso->user_id,
                'matriz' => $acesso->tenant_id,
            ]);
        });
    }

    /**
     * Esta pessoa pode ver o consolidado a partir desta barbearia? Lido do
     * banco a cada chamada (nada de cache): revogar, desativar a rede, trocar
     * a matriz ou tirar o perfil de dono valem no pedido seguinte.
     */
    public function pode(User $user, Tenant $atual): bool
    {
        $org = $this->redeDaMatriz($atual);
        if ($org === null) {
            return false;
        }
        if ($user->tenant_id !== $atual->id || $user->disabled_at !== null
            || $user->user_type === UserType::PlatformAdmin || ! $user->hasRole('dono')) {
            return false;
        }

        return OrganizationMember::query()
            ->where('organization_id', $org->id)
            ->where('tenant_id', $atual->id)
            ->where('user_id', $user->id)
            ->whereNull('disabled_at')
            ->exists();
    }

    /** A rede ativa de que esta barbearia (ativa) é a matriz agora; senão null. */
    public function redeDaMatriz(Tenant $atual): ?Organization
    {
        if ($atual->organization_id === null || $atual->status !== TenantStatus::Active) {
            return null;
        }
        $org = Organization::query()->whereKey($atual->organization_id)->first();

        return $org !== null && $org->ativa() && $org->primary_tenant_id === $atual->id ? $org : null;
    }

    private function matrizAtiva(?string $matrizId): bool
    {
        return $matrizId !== null
            && Tenant::query()->whereKey($matrizId)->where('status', TenantStatus::Active)->exists();
    }

    /** @return Collection<int, User> */
    private function donosDaMatriz(string $matrizId): Collection
    {
        return User::query()
            ->where('tenant_id', $matrizId)
            ->where('user_type', UserType::Tenant->value)
            ->whereNull('disabled_at')
            // whereHas em vez de role(): sem o papel cadastrado, lista vazia (não exceção).
            ->whereHas('roles', fn ($q) => $q->where('name', 'dono'))
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'tenant_id', 'disabled_at', 'user_type']);
    }

    private function recusar(string $mensagem): never
    {
        throw ValidationException::withMessages(['userId' => $mensagem]);
    }
}

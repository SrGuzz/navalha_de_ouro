<?php

namespace App\Support\Rede;

use App\Enums\TenantStatus;
use App\Models\Assinatura;
use App\Models\AssinaturaVinculo;
use App\Models\Cliente;
use App\Models\Organization;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipEntitlementService;
use Illuminate\Support\Carbon;

/**
 * Regras compartilhadas do plano usado em várias unidades da rede (Fase 7).
 *
 * A assinatura (e o dinheiro) existe só na ORIGEM. A filial guarda apenas o
 * vínculo da ficha local com ela. O benefício na rede vale só no ciclo
 * efetivamente pago, no fuso da origem, sem projetar ciclos futuros.
 *
 * Ordem das travas (todas na mesma conexão/transação, sem HTTP dentro):
 *   agendamento → barbeiro → assinaturas locais do cliente → assinatura da
 *   origem (CurrentTenant::run) → cliente local → assinatura_vinculos.
 * Contratar/trocar plano local e resgatar código também compartilham o
 * Cache::lock `membership:subscribe:{tenant}:{cliente}`.
 */
class PlanoEmRede
{
    /** Rede ativa da barbearia, ou null (independente/rede desativada). */
    public function redeAtiva(Tenant $tenant): ?Organization
    {
        $rede = $tenant->organization_id ? Organization::find($tenant->organization_id) : null;

        return $rede?->ativa() ? $rede : null;
    }

    /** Origem e unidade ativas, na mesma rede ativa (lido do banco). */
    public function mesmaRedeAtiva(Tenant $origem, Tenant $unidade): bool
    {
        if ($origem->id === $unidade->id) {
            return false;
        }
        $origem = Tenant::find($origem->id);
        $unidade = Tenant::find($unidade->id);
        if (! $origem || ! $unidade || ! $origem->organization_id || $origem->organization_id !== $unidade->organization_id) {
            return false;
        }
        if ($origem->status !== TenantStatus::Active || $unidade->status !== TenantStatus::Active) {
            return false;
        }

        return $this->redeAtiva($origem) !== null;
    }

    /**
     * Período efetivamente pago [início, fim) no fuso da origem; null sem
     * pagamento confirmado. Estorno deixa início = fim (período vazio).
     *
     * @return array{Carbon, Carbon}|null
     */
    public function cicloPago(Assinatura $assinatura, string $tzOrigem): ?array
    {
        $fim = app(MembershipEntitlementService::class)->fimDoCicloPago($assinatura, $tzOrigem);
        if ($fim === null) {
            return null;
        }

        return [Carbon::parse($assinatura->ciclo_pago_em->toDateString(), $tzOrigem), $fim];
    }

    /**
     * Por que a assinatura não dá novos usos na rede agora (null = libera).
     * Mensagens sem dado pessoal nem detalhe financeiro da origem.
     */
    public function bloqueio(Assinatura $assinatura, Tenant $origem, Tenant $unidade): ?string
    {
        if (! $this->mesmaRedeAtiva($origem, $unidade)) {
            return 'O plano da rede não está disponível nesta unidade.';
        }

        return $this->bloqueioDoPagamento($assinatura, $origem->timezone ?: config('tenant.timezone'));
    }

    /** Parte financeira do bloqueio: só o ciclo efetivamente pago libera usos na rede. */
    public function bloqueioDoPagamento(Assinatura $assinatura, string $tz): ?string
    {
        if ($assinatura->status === 'inadimplente') {
            return 'O pagamento do plano está pendente na unidade onde você assina. Novos usos ficam bloqueados até regularizar.';
        }
        if (! in_array($assinatura->status, ['ativo', 'cancelado'], true)) {
            return 'O plano não está ativo.';
        }

        $ciclo = $this->cicloPago($assinatura, $tz);
        if ($ciclo === null) {
            return 'O plano ainda não tem um pagamento confirmado.';
        }
        [$inicio, $fim] = $ciclo;
        if ($inicio->gte($fim)) {
            return 'O pagamento do ciclo foi estornado. Novos usos ficam bloqueados.';
        }
        if (now($tz)->startOfDay()->gte($fim)) {
            return $assinatura->status === 'cancelado'
                ? 'A assinatura foi cancelada e o período pago terminou.'
                : 'Aguardando a confirmação do pagamento do próximo ciclo.';
        }

        return null;
    }

    /**
     * Data (Y-m-d) no fuso da origem do horário marcado na filial: data + hora
     * LOCAL → instante → data na origem. É a referência do ciclo e da contagem.
     */
    public static function dataNaOrigem(string $data, int $inicioMin, string $tzLocal, string $tzOrigem): string
    {
        return Carbon::parse($data, $tzLocal)->startOfDay()->addMinutes($inicioMin)
            ->setTimezone($tzOrigem)->toDateString();
    }

    /** Vínculo ativo da ficha local na barbearia atual (no máximo um, por índice único). */
    public function vinculoAtivo(Cliente $cliente): ?AssinaturaVinculo
    {
        $unidade = app(CurrentTenant::class)->get();
        if ($unidade === null) {
            return null;
        }

        return AssinaturaVinculo::query()->ativos()
            ->where('tenant_id', $unidade->id)
            ->where('cliente_id', $cliente->id)
            ->first();
    }

    /**
     * O vínculo ainda prende o cliente (para a exclusividade com plano local):
     * ativo e com a assinatura da origem em vigor — ativa, inadimplente ou
     * cancelada dentro do período pago.
     */
    public function vinculoVigente(AssinaturaVinculo $vinculo): bool
    {
        if (! $vinculo->ativo()) {
            return false;
        }
        $assinatura = Assinatura::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $vinculo->origem_tenant_id)
            ->whereKey($vinculo->assinatura_id)
            ->first();

        return $assinatura !== null && $this->assinaturaEmVigor($assinatura);
    }

    /** Ativa/inadimplente, ou cancelada com período pago ainda correndo (fuso da origem). */
    public function assinaturaEmVigor(Assinatura $assinatura): bool
    {
        if (in_array($assinatura->status, ['ativo', 'inadimplente'], true)) {
            return true;
        }
        if ($assinatura->status !== 'cancelado') {
            return false;
        }
        $tz = Tenant::find($assinatura->tenant_id)?->timezone ?: config('tenant.timezone');
        $fim = app(MembershipEntitlementService::class)->fimDoCicloPago($assinatura, $tz);

        return $fim !== null && now($tz)->startOfDay()->lt($fim);
    }

    /** Assinatura local (da barbearia atual) que prende o cliente. */
    public function temPlanoLocalEmVigor(Cliente $cliente): bool
    {
        return Assinatura::where('cliente_id', $cliente->id)
            ->whereIn('status', ['ativo', 'inadimplente', 'cancelado'])
            ->get()
            ->contains(fn (Assinatura $a) => $this->assinaturaEmVigor($a));
    }

    /**
     * Contratar/trocar plano local: recusa (antes de qualquer chamada ao
     * Asaas) quem usa um plano de outra unidade da rede.
     */
    public function recusarSeVinculado(Cliente $cliente): void
    {
        $vinculo = $this->vinculoAtivo($cliente);
        if ($vinculo !== null && $this->vinculoVigente($vinculo)) {
            throw new MembershipBillingException('Você usa um plano de outra unidade da rede. Desfaça o vínculo em Minha conta antes de assinar aqui.');
        }
    }

    /** Consultar depois de travar Cliente nos caminhos que gravam. */
    public function contratacaoLocalPendente(Cliente $cliente): bool
    {
        return Cliente::whereKey($cliente->id)->whereNotNull('membership_intent_token')->exists();
    }
}

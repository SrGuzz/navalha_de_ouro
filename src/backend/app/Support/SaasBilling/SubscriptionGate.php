<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasSubscriptionStatus;
use App\Models\SaasSubscription;
use App\Models\Tenant;

/**
 * Fonte ÚNICA da decisão "este tenant pode usar a plataforma agora?". Separa o
 * estado FINANCEIRO (SaasSubscription.status + grace) do estado ADMINISTRATIVO
 * (Tenant.status). Não espalha `if status !== active` pelos controllers.
 */
class SubscriptionGate
{
    public function __construct(private readonly Tenant $tenant) {}

    public static function for(Tenant $tenant): self
    {
        return new self($tenant);
    }

    public function allowsPlatformAccess(): bool
    {
        // Filial coberta: vale a assinatura da matriz (atraso da matriz para a
        // rede inteira, com a mesma tolerância).
        $sub = $this->tenant->assinaturaQueCobre();

        // Sem assinatura vigente: só não bloqueia quem NUNCA teve assinatura
        // (tenant ainda fora do billing). Assinatura que terminou não volta a
        // liberar o acesso de graça, nem a unidade que já foi paga pela matriz.
        if (! $sub) {
            return ! $this->tenant->coberta()
                && $this->tenant->saas_gerenciado_em === null
                && ! $this->assinaturaEncerrada();
        }

        return match ($sub->status) {
            SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active => true,
            SaasSubscriptionStatus::PastDue => $this->dentroDoGrace($sub),
            SaasSubscriptionStatus::Canceled => $this->dentroDoPeriodo($sub),
            default => false, // suspended, expired, incomplete
        };
    }

    /**
     * Situação de acesso para a interface (mesma regra de allowsPlatformAccess).
     * reason: null (normal) | past_due_grace (aviso, ainda acessa) |
     * canceled_until_period_end (aviso) | past_due | suspended_financial |
     * suspended_admin | canceled | expired | incomplete (bloqueado).
     *
     * @return array{access: bool, reason: ?string, graceEndsAt: ?string}
     */
    public function situacao(): array
    {
        $sub = $this->tenant->assinaturaQueCobre();
        $acesso = $this->allowsPlatformAccess();
        $motivo = match ($sub?->status) {
            null => $acesso ? null : 'canceled',
            SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active => null,
            SaasSubscriptionStatus::PastDue => $acesso ? 'past_due_grace' : 'past_due',
            SaasSubscriptionStatus::Suspended => $sub->suspension_reason === 'financial' ? 'suspended_financial' : 'suspended_admin',
            SaasSubscriptionStatus::Canceled => $acesso ? 'canceled_until_period_end' : 'canceled',
            SaasSubscriptionStatus::Expired => 'expired',
            SaasSubscriptionStatus::Incomplete => 'incomplete',
        };

        return [
            'access' => $acesso,
            'reason' => $motivo,
            'graceEndsAt' => $sub?->status === SaasSubscriptionStatus::PastDue ? $sub->grace_period_ends_at?->toIso8601String() : null,
        ];
    }

    /** Já teve assinatura e ela terminou (e o ambiente não liberou o acesso antigo). */
    private function assinaturaEncerrada(): bool
    {
        return ! config('saas_billing.acesso_apos_encerrar')
            && $this->tenant->saasSubscriptions()->whereNotNull('ended_at')->exists();
    }

    private function dentroDoGrace(SaasSubscription $sub): bool
    {
        // Sem data de fim de tolerância definida ainda → continua acessando.
        return $sub->grace_period_ends_at === null || $sub->grace_period_ends_at->isFuture();
    }

    private function dentroDoPeriodo(SaasSubscription $sub): bool
    {
        // Cancelou a renovação, mas mantém acesso até o fim do período pago.
        return $sub->current_period_end !== null && $sub->current_period_end->isFuture();
    }
}

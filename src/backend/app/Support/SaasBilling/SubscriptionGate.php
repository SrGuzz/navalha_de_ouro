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
        $sub = $this->tenant->currentSaasSubscription();

        // Sem assinatura: tenant não onboardado no billing → não bloqueia (grandfather).
        if (! $sub) {
            return true;
        }

        return match ($sub->status) {
            SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active => true,
            SaasSubscriptionStatus::PastDue => $this->dentroDoGrace($sub),
            SaasSubscriptionStatus::Canceled => $this->dentroDoPeriodo($sub),
            default => false, // suspended, expired, incomplete
        };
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

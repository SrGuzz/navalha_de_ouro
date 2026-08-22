<?php

namespace App\Enums;

/** Situação da assinatura do tenant no SaaS (cobrança da plataforma). */
enum SaasSubscriptionStatus: string
{
    case Trialing = 'trialing';
    case Active = 'active';
    case PastDue = 'past_due';
    case Suspended = 'suspended';
    case Canceled = 'canceled';
    case Expired = 'expired';
    case Incomplete = 'incomplete';

    /** Estados em que só pode existir UMA assinatura por tenant (a "vigente"). */
    public function ocupaVaga(): bool
    {
        return in_array($this, [self::Trialing, self::Active, self::PastDue, self::Incomplete], true);
    }

    /** Uso pleno da plataforma, sem depender de grace period (avaliado no Gate). */
    public function ativa(): bool
    {
        return in_array($this, [self::Trialing, self::Active], true);
    }
}

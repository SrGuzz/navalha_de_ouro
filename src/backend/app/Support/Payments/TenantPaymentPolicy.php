<?php

namespace App\Support\Payments;

use App\Enums\DepositType;

/**
 * Política de pagamento de um tenant, lida das colunas de configuração. Concentra
 * a regra de cálculo do valor a cobrar (total, sinal fixo ou percentual) para não
 * espalhá-la pelo código. Trabalha em CENTAVOS (inteiro) — nunca float p/ dinheiro.
 */
class TenantPaymentPolicy
{
    public function __construct(
        public readonly bool $onlinePaymentEnabled,
        public readonly bool $requireDeposit,
        public readonly DepositType $depositType,
        public readonly string $depositValue,      // decimal em string (ex.: "30.00")
        public readonly bool $autoConfirmAfterPayment,
        public readonly int $expirationMinutes,
    ) {}

    /**
     * Valor a cobrar, em centavos, dado o preço-base (centavos):
     * - sem depósito → total;
     * - sinal fixo → min(valor, total);
     * - sinal percentual → total * pct / 100 (arredondado ao centavo).
     */
    public function chargeableCents(int $baseCents): int
    {
        if (! $this->requireDeposit) {
            return $baseCents;
        }

        if ($this->depositType === DepositType::Fixed) {
            $fixoCents = (int) round(((float) $this->depositValue) * 100);

            return max(0, min($fixoCents, $baseCents));
        }

        // Percentual.
        $cents = (int) round($baseCents * ((float) $this->depositValue) / 100);

        return max(0, min($cents, $baseCents));
    }
}

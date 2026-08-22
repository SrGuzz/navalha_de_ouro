<?php

namespace Tests\Feature;

use App\Enums\DepositType;
use App\Support\Payments\TenantPaymentPolicy;
use PHPUnit\Framework\TestCase;

/**
 * Fase E — cálculo do valor a cobrar (total, sinal fixo, sinal percentual). Tudo
 * em centavos (inteiro) — nunca float para dinheiro. Não toca o banco.
 */
class PaymentAmountTest extends TestCase
{
    private function policy(bool $requireDeposit, DepositType $tipo, string $valor): TenantPaymentPolicy
    {
        return new TenantPaymentPolicy(
            onlinePaymentEnabled: true,
            requireDeposit: $requireDeposit,
            depositType: $tipo,
            depositValue: $valor,
            autoConfirmAfterPayment: true,
            expirationMinutes: 30,
        );
    }

    public function test_pagamento_total_quando_nao_exige_sinal(): void
    {
        $policy = $this->policy(false, DepositType::Fixed, '0');
        $this->assertSame(10000, $policy->chargeableCents(10000)); // R$100,00
    }

    public function test_sinal_fixo(): void
    {
        $policy = $this->policy(true, DepositType::Fixed, '30.00');
        $this->assertSame(3000, $policy->chargeableCents(10000)); // R$30,00 de R$100,00
    }

    public function test_sinal_fixo_nunca_maior_que_o_total(): void
    {
        $policy = $this->policy(true, DepositType::Fixed, '150.00');
        $this->assertSame(10000, $policy->chargeableCents(10000)); // capa no total
    }

    public function test_sinal_percentual(): void
    {
        $policy = $this->policy(true, DepositType::Percentage, '30');
        $this->assertSame(3000, $policy->chargeableCents(10000)); // 30% de R$100,00
    }

    public function test_sinal_percentual_arredonda_ao_centavo(): void
    {
        $policy = $this->policy(true, DepositType::Percentage, '10');
        // 10% de R$33,33 = R$3,333 → R$3,33
        $this->assertSame(333, $policy->chargeableCents(3333));
    }

    public function test_arredondamento_meio_centavo(): void
    {
        $policy = $this->policy(true, DepositType::Percentage, '50');
        // 50% de R$100,01 = R$50,005 → arredonda para R$50,01
        $this->assertSame(5001, $policy->chargeableCents(10001));
    }

    public function test_valor_fixo_com_centavos(): void
    {
        $policy = $this->policy(true, DepositType::Fixed, '19.99');
        $this->assertSame(1999, $policy->chargeableCents(10000));
    }
}

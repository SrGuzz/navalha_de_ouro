<?php

namespace App\Enums;

/** Forma de pagamento da mensalidade SaaS (como o Asaas chama em billingType). */
enum SaasBillingType: string
{
    case CreditCard = 'CREDIT_CARD';
    case Pix = 'PIX';
    case Boleto = 'BOLETO';

    public function label(): string
    {
        return match ($this) {
            self::CreditCard => 'Cartão de crédito',
            self::Pix => 'PIX',
            self::Boleto => 'Boleto',
        };
    }

    /** billingType vindo do provider (inclui UNDEFINED/DEBIT_CARD etc.) → enum ou null. */
    public static function fromProvider(?string $valor): ?self
    {
        return $valor === null ? null : self::tryFrom(strtoupper($valor));
    }
}

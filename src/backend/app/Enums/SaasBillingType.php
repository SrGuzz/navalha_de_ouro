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

    /** Cobrança que aceita qualquer forma (o pagador escolhe na fatura). */
    public const QUALQUER = 'UNDEFINED';

    /**
     * Forma DISPONÍVEL numa cobrança: as três do enum ou UNDEFINED (qualquer).
     * Outros valores (ex.: DEBIT_CARD) → null (desconhecida).
     */
    public static function disponivel(?string $valor): ?string
    {
        $v = strtoupper((string) $valor);

        return $v === self::QUALQUER || self::tryFrom($v) ? $v : null;
    }

    /** A cobrança, com esta forma disponível, aceita pagar por $meio sem trocar a forma? */
    public static function aceita(?string $disponivel, self $meio): bool
    {
        return match ($meio) {
            // QR PIX: cobranças PIX, BOLETO (híbrido) e UNDEFINED.
            self::Pix => in_array($disponivel, ['PIX', 'BOLETO', self::QUALQUER], true),
            // Linha digitável: BOLETO e UNDEFINED.
            self::Boleto => in_array($disponivel, ['BOLETO', self::QUALQUER], true),
            // payWithCreditCard exige billingType CREDIT_CARD.
            self::CreditCard => $disponivel === 'CREDIT_CARD',
        };
    }

    /** billingType vindo do provider (inclui UNDEFINED/DEBIT_CARD etc.) → enum ou null. */
    public static function fromProvider(?string $valor): ?self
    {
        return $valor === null ? null : self::tryFrom(strtoupper($valor));
    }
}

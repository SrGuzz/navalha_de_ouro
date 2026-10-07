<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasInvoiceStatus;
use App\Models\SaasInvoice;

/**
 * Campos de forma de pagamento de uma fatura SaaS, iguais nos dois painéis
 * (dono da barbearia e plataforma). As três formas ficam separadas e nunca são
 * deduzidas uma da outra; registro antigo sem informação fica null.
 */
class SaasInvoicePresenter
{
    /** @return array<string, mixed> */
    public static function formas(SaasInvoice $i): array
    {
        $aberta = in_array($i->status, [SaasInvoiceStatus::Pending, SaasInvoiceStatus::Expired], true);

        return [
            // Forma da emissão (fixa).
            'issuedMethod' => $i->issued_billing_type,
            // Forma disponível agora na cobrança (UNDEFINED = qualquer); só faz
            // sentido enquanto a fatura está em aberto.
            'availableMethod' => $aberta ? $i->billing_type : null,
            // Forma efetivamente usada — só do provider (webhook/reconciliação).
            'paidMethod' => $i->paid_billing_type,
            'paidCard' => $i->paid_card_last4 ? ['brand' => $i->paid_card_brand, 'last4' => $i->paid_card_last4] : null,
            'cardCharge' => $i->card_charge_state,
            'cardChargeError' => $i->card_charge_state === 'failed' ? $i->card_charge_error : null,
        ];
    }
}

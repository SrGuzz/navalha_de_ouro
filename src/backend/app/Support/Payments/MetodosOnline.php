<?php

namespace App\Support\Payments;

use App\Models\PaymentAccount;
use App\Models\Tenant;
use App\Support\CurrentTenant;

/**
 * Formas de pagamento online que a barbearia aceita de fato: pagamento online
 * ligado (e incluído no plano) e conta de recebimento ativa com o método
 * habilitado. Mesma regra para a tela (métodos disponíveis) e para a reserva.
 */
class MetodosOnline
{
    /** @return array{pix: bool, cartao: bool} */
    public static function para(Tenant $tenant): array
    {
        if (! $tenant->pagamentoOnlineAtivo()) {
            return ['pix' => false, 'cartao' => false];
        }

        $conta = app(CurrentTenant::class)->run($tenant, fn () => PaymentAccount::where('status', 'active')->first());

        return [
            'pix' => (bool) $conta?->pix_enabled,
            'cartao' => (bool) $conta?->credit_card_enabled,
        ];
    }
}

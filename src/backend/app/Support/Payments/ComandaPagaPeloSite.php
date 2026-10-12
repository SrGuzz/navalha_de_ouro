<?php

namespace App\Support\Payments;

use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Comanda;
use App\Models\Payment;

/**
 * Horário pago pelo site (PIX ou cartão na hora de marcar): os serviços dele
 * entram na comanda já quitados (`comanda_itens.payment_id`), para a equipe não
 * cobrar de novo e o faturamento contar o dinheiro uma vez só, pelo pagamento
 * online. Vale ao abrir a comanda e quando o pagamento é confirmado com a
 * comanda já aberta.
 */
final class ComandaPagaPeloSite
{
    /** Pagamento online confirmado do horário, sem estorno. */
    public static function pagamentoDo(Agendamento $agendamento): ?Payment
    {
        return Payment::query()
            ->where('agendamento_id', $agendamento->id)
            ->where('status', PaymentStatus::Paid)
            ->whereNull('refunded_at')
            ->latest('paid_at')
            ->first();
    }

    /**
     * Marca, na comanda aberta, os serviços do horário como pagos pelo site.
     * Cada serviço do horário (principal e adicionais) quita um item só, na
     * ordem em que foram lançados; o que a equipe acrescentou depois continua
     * a cobrar.
     */
    public static function marcar(Comanda $comanda, Agendamento $agendamento, Payment $payment): void
    {
        if ($comanda->status !== 'aberta') {
            return;
        }

        $aQuitar = array_values(array_filter([
            $agendamento->servico_id,
            ...array_column($agendamento->adicionais(), 'servicoId'),
        ]));

        $itens = $comanda->itens()->where('tipo', 'servico')->whereNull('payment_id')
            ->where('coberto', false)->orderBy('id')->get();
        foreach ($itens as $item) {
            $i = array_search($item->servico_id, $aQuitar, true);
            if ($i === false) {
                continue;
            }
            unset($aQuitar[$i]);
            $item->update(['payment_id' => $payment->id, 'observacao' => 'Pago pelo site']);
        }
    }

    /** Pagamento confirmado: quita a comanda aberta do horário, se já houver uma. */
    public static function aoConfirmar(Payment $payment): void
    {
        if (! $payment->agendamento_id) {
            return;
        }
        $agendamento = Agendamento::find($payment->agendamento_id);
        $comanda = $agendamento
            ? Comanda::where('agendamento_id', $agendamento->id)->where('status', 'aberta')->first()
            : null;
        if ($agendamento && $comanda) {
            self::marcar($comanda, $agendamento, $payment);
        }
    }
}

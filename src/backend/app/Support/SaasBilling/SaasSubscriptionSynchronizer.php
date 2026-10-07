<?php

namespace App\Support\SaasBilling;

use App\Enums\BillingInterval;
use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Events\SaasInvoicePaid;
use App\Events\SaasSubscriptionActivated;
use App\Events\SaasSubscriptionPastDue;
use App\Models\SaasInvoice;
use App\Models\SaasInvoiceEvent;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Regra ÚNICA para aplicar uma transição de status de FATURA vinda do provider —
 * usada pelo WEBHOOK e pela RECONCILIAÇÃO. Concentra idempotência, ordem dos
 * eventos, update da fatura, renovação da assinatura, restabelecimento de acesso,
 * auditoria e disparo de eventos (uma vez). Concorrência protegida por transação
 * + lock + guarda de estado.
 *
 * Só uma confirmação financeira (pagamento) libera acesso — e nunca remove uma
 * suspensão ADMINISTRATIVA nem ignora outras faturas vencidas.
 */
class SaasSubscriptionSynchronizer
{
    /**
     * Transições aceitas (de → para). Evento que chega fora de ordem e tentaria
     * "voltar" o estado (ex.: OVERDUE depois de RECEIVED) é ignorado.
     */
    private const TRANSICOES = [
        'pending' => ['paid', 'expired', 'cancelled', 'refunded'],
        'expired' => ['paid', 'cancelled', 'refunded'],
        'cancelled' => ['paid'], // cobrança restaurada e paga no provider
        'paid' => ['refunded'],
        'refunded' => [],
    ];

    /**
     * @param  array<string, mixed>  $dados  cobrança normalizada do provider (opcional)
     */
    public function syncInvoice(string $invoiceId, SaasInvoiceStatus $novo, array $dados = []): void
    {
        $eventos = DB::transaction(function () use ($invoiceId, $novo, $dados) {
            $invoice = SaasInvoice::whereKey($invoiceId)->lockForUpdate()->first();
            if (! $invoice) {
                return [];
            }

            $this->aplicarDetalhes($invoice, $dados);

            if ($invoice->status === $novo) {
                return []; // idempotência
            }
            if (! in_array($novo->value, self::TRANSICOES[$invoice->status->value] ?? [], true)) {
                SaasAudit::log('invoice_transition_ignored', $invoice->tenant_id, $invoice->saas_subscription_id, [
                    'invoice_id' => $invoice->id, 'from' => $invoice->status->value, 'to' => $novo->value,
                ]);

                return [];
            }

            return match ($novo) {
                SaasInvoiceStatus::Paid => $this->marcarPaga($invoice, $dados),
                SaasInvoiceStatus::Expired => $this->marcarVencida($invoice),
                SaasInvoiceStatus::Cancelled => $this->simples($invoice, ['status' => SaasInvoiceStatus::Cancelled, 'cancelled_at' => now()]),
                SaasInvoiceStatus::Refunded => $this->simples($invoice, ['status' => SaasInvoiceStatus::Refunded, 'refunded_at' => now()]),
                default => [],
            };
        });

        // Fora da transação: dispara os eventos resultantes (uma única vez).
        foreach ($eventos as $evento) {
            event($evento);
        }
    }

    /** Atualiza só os detalhes informados pelo provider (links, forma prevista). */
    public function atualizarDetalhes(string $invoiceId, array $dados): void
    {
        DB::transaction(function () use ($invoiceId, $dados) {
            $invoice = SaasInvoice::whereKey($invoiceId)->lockForUpdate()->first();
            if ($invoice) {
                $this->aplicarDetalhes($invoice, $dados);
            }
        });
    }

    /**
     * @param  array<string, mixed>  $dados
     */
    private function aplicarDetalhes(SaasInvoice $invoice, array $dados): void
    {
        if ($dados === []) {
            return;
        }

        $campos = array_filter([
            'invoice_url' => data_get($dados, 'invoiceUrl'),
            'bank_slip_url' => data_get($dados, 'bankSlipUrl'),
        ]);
        // Forma DISPONÍVEL agora: só enquanto não foi paga (depois vale a efetiva).
        $tipo = SaasBillingType::disponivel(data_get($dados, 'billingType'));
        if ($tipo && $invoice->status !== SaasInvoiceStatus::Paid) {
            $campos['billing_type'] = $tipo;
        }

        $campos = array_filter($campos, fn ($v, $k) => $invoice->{$k} !== $v, ARRAY_FILTER_USE_BOTH);
        if ($campos !== []) {
            $invoice->update($campos);
        }
    }

    /**
     * @param  array<string, mixed>  $dados
     * @return array<int, object>
     */
    private function marcarPaga(SaasInvoice $invoice, array $dados): array
    {
        // Serializa pagamentos distintos da mesma assinatura. O Asaas pode
        // reenviar/reemitir cobranças com ids diferentes para o mesmo vencimento;
        // ambas pertencem ao mesmo ciclo e não podem conceder dois períodos.
        $sub = SaasSubscription::whereKey($invoice->saas_subscription_id)->lockForUpdate()->first();
        $cicloJaPago = $sub && $invoice->due_at
            ? SaasInvoice::where('saas_subscription_id', $sub->id)
                ->whereKeyNot($invoice->id)
                ->where('status', SaasInvoiceStatus::Paid->value)
                ->whereDate('due_at', $invoice->due_at->toDateString())
                ->exists()
            : false;

        $pagoEm = data_get($dados, 'paymentDate') ? Carbon::parse(data_get($dados, 'paymentDate')) : now();
        $formaPaga = SaasBillingType::fromProvider(data_get($dados, 'billingType'));

        // Forma efetivamente usada: SÓ o que o provider informa (nunca a escolha da tela).
        $cartao = $formaPaga === SaasBillingType::CreditCard;
        $invoice->update([
            'status' => SaasInvoiceStatus::Paid,
            'paid_at' => $pagoEm,
            'paid_billing_type' => $formaPaga?->value,
            'paid_card_brand' => $cartao ? (data_get($dados, 'cardBrand') ?: null) : null,
            'paid_card_last4' => $cartao ? (substr((string) data_get($dados, 'cardLast4'), -4) ?: null) : null,
            'card_charge_state' => null,
            'card_charge_error' => null,
        ]);
        SaasAudit::log('invoice_paid', $invoice->tenant_id, $invoice->saas_subscription_id, ['invoice_id' => $invoice->id]);
        SaasInvoiceEvent::registrar($invoice, 'payment_confirmed', [
            'to_method' => $formaPaga?->value,
            'card_brand' => $invoice->paid_card_brand,
            'card_last4' => $invoice->paid_card_last4,
        ]);

        $eventos = [new SaasInvoicePaid($invoice->tenant_id, $invoice->saas_subscription_id, $invoice->id)];
        if (! $sub) {
            return $eventos;
        }

        if ($cicloJaPago) {
            SaasAudit::log('duplicate_billing_cycle_ignored', $sub->tenant_id, $sub->id, [
                'invoice_id' => $invoice->id, 'due_at' => $invoice->due_at?->toDateString(),
            ]);

            return $eventos;
        }

        $this->renovarPeriodo($sub, $invoice);

        return array_merge($eventos, $this->restabelecerAcesso($sub, $invoice));
    }

    /**
     * Período pago = do vencimento da fatura até o próximo aniversário. Ancora no
     * vencimento (não na data do pagamento): pagar com atraso não desloca o ciclo.
     * Nunca encurta um período já concedido (fatura antiga paga depois).
     */
    private function renovarPeriodo(SaasSubscription $sub, SaasInvoice $invoice): void
    {
        $plan = SaasPlan::find($sub->saas_plan_id);
        $intervalo = $plan?->billingInterval() ?? BillingInterval::Monthly;

        $inicio = $invoice->due_at?->copy() ?? now();
        $ancora = $sub->billing_anchor_day ?: $inicio->day;
        $fim = $intervalo->nextAnchored($inicio, $ancora);

        $invoice->update([
            'period_start' => $invoice->period_start ?? $inicio->toDateString(),
            'period_end' => $invoice->period_end ?? $fim->toDateString(),
        ]);

        $campos = ['billing_anchor_day' => $sub->billing_anchor_day ?: $ancora];
        if (! $sub->current_period_end || $fim->greaterThan($sub->current_period_end)) {
            $campos['current_period_start'] = $inicio;
            $campos['current_period_end'] = $fim;
        }
        $sub->update($campos);
    }

    /**
     * @return array<int, object>
     */
    private function restabelecerAcesso(SaasSubscription $sub, SaasInvoice $paga): array
    {
        // Suspensão administrativa (plataforma) não é removida por pagamento.
        if ($sub->status === SaasSubscriptionStatus::Suspended && $sub->suspension_reason !== 'financial') {
            SaasAudit::log('payment_kept_admin_suspension', $sub->tenant_id, $sub->id, ['invoice_id' => $paga->id]);

            return [];
        }

        // Cancelada: o pagamento só estende o período (o Gate libera até o fim dele).
        if ($sub->status === SaasSubscriptionStatus::Canceled) {
            return [];
        }

        // Outras faturas VENCIDAS ainda bloqueiam: pagar uma antiga não libera tudo.
        $pendencias = SaasInvoice::where('saas_subscription_id', $sub->id)
            ->whereKeyNot($paga->id)
            ->where('status', SaasInvoiceStatus::Expired->value)
            ->count();
        if ($pendencias > 0 && $sub->status !== SaasSubscriptionStatus::Active) {
            SaasAudit::log('payment_partial_still_blocked', $sub->tenant_id, $sub->id, [
                'invoice_id' => $paga->id, 'remaining_overdue' => $pendencias,
            ]);

            return [];
        }

        $eraAtiva = $sub->status === SaasSubscriptionStatus::Active;
        $sub->update([
            'status' => SaasSubscriptionStatus::Active,
            'grace_period_ends_at' => null,
            'suspension_reason' => null,
        ]);

        if ($eraAtiva) {
            return [];
        }

        SaasAudit::log('subscription_activated', $sub->tenant_id, $sub->id, ['invoice_id' => $paga->id]);

        return [new SaasSubscriptionActivated($sub->tenant_id, $sub->id)];
    }

    /**
     * @return array<int, object>
     */
    private function marcarVencida(SaasInvoice $invoice): array
    {
        $invoice->update(['status' => SaasInvoiceStatus::Expired, 'expired_at' => now()]);
        SaasInvoiceEvent::registrar($invoice, 'invoice_overdue');

        $sub = SaasSubscription::whereKey($invoice->saas_subscription_id)->lockForUpdate()->first();
        if ($sub && in_array($sub->status, [SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active], true)) {
            $sub->update([
                'status' => SaasSubscriptionStatus::PastDue,
                'grace_period_ends_at' => now()->addDays((int) config('saas_billing.grace_days', 7)),
            ]);
            SaasAudit::log('subscription_past_due', $sub->tenant_id, $sub->id, ['invoice_id' => $invoice->id]);

            return [new SaasSubscriptionPastDue($sub->tenant_id, $sub->id)];
        }

        return [];
    }

    /**
     * @param  array<string, mixed>  $campos
     * @return array<int, object>
     */
    private function simples(SaasInvoice $invoice, array $campos): array
    {
        $invoice->update($campos);
        SaasInvoiceEvent::registrar($invoice, 'invoice_'.$campos['status']->value);
        SaasAudit::log('invoice_'.$campos['status']->value, $invoice->tenant_id, $invoice->saas_subscription_id, ['invoice_id' => $invoice->id]);

        return [];
    }
}

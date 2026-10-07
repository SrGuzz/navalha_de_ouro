<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasBillingType;
use App\Models\SaasInvoice;
use App\Models\SaasInvoiceEvent;
use App\Models\SaasSubscription;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;

/**
 * Upsert IDEMPOTENTE de uma SaasInvoice a partir de uma cobrança do provider.
 * Fonte ÚNICA de criação de fatura — usada pelo webhook E pela reconciliação, para
 * que nunca existam duas invoices locais para a mesma cobrança remota
 * (`unique(provider, provider_payment_id)` + guarda de corrida).
 */
class SaasInvoiceRegistrar
{
    /**
     * Retorna a fatura existente da cobrança ou cria uma pendente (novo ciclo).
     *
     * @param  array<string, mixed>  $dados  cobrança normalizada (billingType, links)
     */
    public function upsertPendente(SaasSubscription $sub, string $providerPaymentId, ?float $valor, ?string $vencimento, array $dados = []): SaasInvoice
    {
        $existente = SaasInvoice::where('provider', 'asaas')
            ->where('provider_payment_id', $providerPaymentId)
            ->first();
        if ($existente) {
            return $existente;
        }

        try {
            $invoice = SaasInvoice::create([
                'tenant_id' => $sub->tenant_id,
                'saas_subscription_id' => $sub->id,
                'provider' => 'asaas',
                'provider_payment_id' => $providerPaymentId,
                'amount' => number_format((float) ($valor ?? 0), 2, '.', ''),
                'status' => 'pending',
                'due_at' => $vencimento ? Carbon::parse($vencimento) : null,
                // Forma da EMISSÃO (fixa) e forma disponível agora (pode mudar a pedido).
                'issued_billing_type' => SaasBillingType::disponivel(data_get($dados, 'billingType')),
                'billing_type' => SaasBillingType::disponivel(data_get($dados, 'billingType')),
                'invoice_url' => data_get($dados, 'invoiceUrl'),
                'bank_slip_url' => data_get($dados, 'bankSlipUrl'),
            ]);
        } catch (QueryException $e) {
            // Corrida: outro processo criou a mesma fatura (unique) — reaproveita.
            return SaasInvoice::where('provider', 'asaas')
                ->where('provider_payment_id', $providerPaymentId)
                ->firstOrFail();
        }

        SaasAudit::log('invoice_created', $sub->tenant_id, $sub->id, ['invoice_id' => $invoice->id]);
        SaasInvoiceEvent::registrar($invoice, 'invoice_issued', ['to_method' => $invoice->issued_billing_type]);

        return $invoice;
    }
}

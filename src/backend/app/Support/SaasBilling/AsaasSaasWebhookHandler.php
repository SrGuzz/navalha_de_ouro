<?php

namespace App\Support\SaasBilling;

use App\Models\SaasBillingWebhookEvent;
use App\Models\SaasInvoice;
use App\Models\SaasSubscription;
use Illuminate\Support\Carbon;

/**
 * Processa o webhook de BILLING SaaS (conta Asaas da plataforma). Fora do
 * ResolveTenant: a entidade é resolvida pelo payload (payment.subscription →
 * SaasSubscription; payment.id → SaasInvoice). Idempotente no nível do evento e
 * delega a transição ao MESMO SaasSubscriptionSynchronizer da reconciliação.
 * Nunca toca em `payments`/agendamentos (domínio separado).
 */
class AsaasSaasWebhookHandler
{
    public function __construct(private readonly SaasSubscriptionSynchronizer $synchronizer) {}

    /**
     * @param  array<string, mixed>  $payload
     */
    public function handle(array $payload): void
    {
        $evento = data_get($payload, 'event');
        $providerPaymentId = data_get($payload, 'payment.id');
        $providerSubscriptionId = data_get($payload, 'payment.subscription');
        $providerEventId = data_get($payload, 'id');

        if (! $providerPaymentId) {
            return;
        }

        $dedupKey = $providerEventId ?: hash('sha256', "asaas-saas|{$evento}|{$providerPaymentId}");

        $registro = SaasBillingWebhookEvent::firstOrCreate(
            ['provider' => 'asaas', 'dedup_key' => $dedupKey],
            ['provider_event_id' => $providerEventId, 'event_type' => $evento],
        );

        if (! $registro->wasRecentlyCreated && $registro->processed_at !== null) {
            return; // idempotência de evento
        }

        $invoice = $this->resolverFatura($providerPaymentId, $providerSubscriptionId, $payload);

        $novo = AsaasSaasStatusMapper::fromEvent($evento);
        if ($invoice && $novo) {
            $this->synchronizer->syncInvoice($invoice->id, $novo);
        }

        $registro->update(['saas_invoice_id' => $invoice?->id, 'processed_at' => now()]);
    }

    /**
     * Acha a fatura pelo id do provider; se ainda não existe e o evento traz a
     * assinatura, cria a fatura pendente (novo ciclo).
     *
     * @param  array<string, mixed>  $payload
     */
    private function resolverFatura(string $providerPaymentId, ?string $providerSubscriptionId, array $payload): ?SaasInvoice
    {
        $invoice = SaasInvoice::where('provider', 'asaas')->where('provider_payment_id', $providerPaymentId)->first();
        if ($invoice) {
            return $invoice;
        }

        if (! $providerSubscriptionId) {
            return null;
        }

        $sub = SaasSubscription::where('provider_subscription_id', $providerSubscriptionId)->first();
        if (! $sub) {
            return null;
        }

        $invoice = SaasInvoice::create([
            'tenant_id' => $sub->tenant_id,
            'saas_subscription_id' => $sub->id,
            'provider' => 'asaas',
            'provider_payment_id' => $providerPaymentId,
            'amount' => number_format((float) data_get($payload, 'payment.value', 0), 2, '.', ''),
            'status' => 'pending',
            'due_at' => ($due = data_get($payload, 'payment.dueDate')) ? Carbon::parse($due) : null,
        ]);

        SaasAudit::log('invoice_created', $sub->tenant_id, $sub->id, ['invoice_id' => $invoice->id]);

        return $invoice;
    }
}

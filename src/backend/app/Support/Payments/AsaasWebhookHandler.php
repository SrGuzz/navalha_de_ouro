<?php

namespace App\Support\Payments;

use App\Models\Payment;
use App\Models\PaymentWebhookEvent;
use App\Models\Scopes\TenantScope;

/**
 * Processa o webhook do Asaas. Fora do ResolveTenant: o tenant é resolvido pelo
 * PRÓPRIO pagamento (provider_payment_id → Payment → tenant_id). Idempotente no
 * nível do EVENTO (payment_webhook_events) e delega a transição de status ao
 * PaymentStatusSynchronizer — a MESMA regra usada pela reconciliação.
 */
class AsaasWebhookHandler
{
    public function __construct(private readonly PaymentStatusSynchronizer $synchronizer) {}

    /**
     * @param  array<string, mixed>  $payload
     */
    public function handle(array $payload): void
    {
        $evento = data_get($payload, 'event');
        $providerPaymentId = data_get($payload, 'payment.id');
        $providerStatus = data_get($payload, 'payment.status');
        $providerEventId = data_get($payload, 'id'); // pode não existir

        $novoStatus = AsaasStatusMapper::fromEvent($evento);
        if ($novoStatus === null || ! $providerPaymentId) {
            return; // evento irrelevante ao ciclo básico
        }

        // Chave de deduplicação: id do evento (se houver) ou hash do conteúdo.
        $dedupKey = $providerEventId ?: hash('sha256', "asaas|{$evento}|{$providerPaymentId}|{$providerStatus}");

        $registro = PaymentWebhookEvent::firstOrCreate(
            ['provider' => 'asaas', 'dedup_key' => $dedupKey],
            ['provider_event_id' => $providerEventId, 'event_type' => $evento],
        );

        // Já processado antes → idempotência de evento: não reprocessa.
        if (! $registro->wasRecentlyCreated && $registro->processed_at !== null) {
            return;
        }

        // Lookup global (webhook não tem contexto de tenant).
        $payment = Payment::withoutGlobalScope(TenantScope::class)
            ->where('provider', 'asaas')
            ->where('provider_payment_id', $providerPaymentId)
            ->first();

        if ($payment) {
            // Regra central (idempotente, com lock e guarda de estado).
            $this->synchronizer->sync($payment->id, $novoStatus);
        }

        $registro->update(['payment_id' => $payment?->id, 'processed_at' => now()]);
    }
}

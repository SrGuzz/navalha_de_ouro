<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasInvoiceStatus;
use App\Models\SaasBillingWebhookEvent;
use App\Models\SaasInvoice;
use App\Models\SaasInvoiceEvent;
use App\Models\SaasSubscription;
use App\Support\SaasBilling\Providers\AsaasSaasBillingProvider;

/**
 * Processa o webhook de BILLING SaaS (conta Asaas da plataforma). Fora do
 * ResolveTenant: a entidade é resolvida pelo payload (payment.subscription →
 * SaasSubscription; payment.id → SaasInvoice). Idempotente no nível do evento e
 * delega a transição ao MESMO SaasSubscriptionSynchronizer da reconciliação.
 * Nunca toca em `payments`/agendamentos (domínio separado).
 */
class AsaasSaasWebhookHandler
{
    public function __construct(
        private readonly SaasSubscriptionSynchronizer $synchronizer,
        private readonly SaasInvoiceRegistrar $registrar,
    ) {}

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
        $dados = AsaasSaasBillingProvider::normalizarPagamento((array) data_get($payload, 'payment', []));

        $novo = AsaasSaasStatusMapper::fromEvent($evento);
        // PAYMENT_UPDATED traz o estado atual (valor/vencimento editados no Asaas).
        $atualizacao = $evento === 'PAYMENT_UPDATED';
        if ($invoice && $novo) {
            $this->synchronizer->syncInvoice($invoice->id, $novo, $dados);
        } elseif ($invoice) {
            $this->synchronizer->atualizarDetalhes($invoice->id, $dados, $atualizacao);
        }

        if ($invoice && in_array($evento, ['PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS'], true)) {
            $invoice->refresh();
            // Já registrada pela própria tentativa (resposta síncrona): não duplica.
            if ($invoice->status !== SaasInvoiceStatus::Paid && $invoice->card_charge_state !== 'failed') {
                $invoice->update(['card_charge_state' => 'failed', 'card_charge_error' => 'Cartão recusado pela operadora.']);
                SaasAudit::log('invoice_card_refused', $invoice->tenant_id, $invoice->saas_subscription_id, ['invoice_id' => $invoice->id]);
                SaasInvoiceEvent::registrar($invoice, 'card_refused', [
                    'card_brand' => data_get($dados, 'cardBrand'),
                    'card_last4' => substr((string) data_get($dados, 'cardLast4'), -4) ?: null,
                ]);
            }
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

        // Cobrança extra cujo webhook chegou antes de gravarmos o id remoto.
        if (! $providerSubscriptionId) {
            return SaasExtraChargeService::faturaDaReferencia(data_get($payload, 'payment.externalReference'), $providerPaymentId, data_get($payload, 'event'));
        }

        $sub = SaasSubscription::where('provider_subscription_id', $providerSubscriptionId)->first();
        if (! $sub) {
            return null;
        }

        // Criação da fatura centralizada no registrar (mesma regra da reconciliação).
        return $this->registrar->upsertPendente(
            $sub,
            $providerPaymentId,
            (float) data_get($payload, 'payment.value', 0),
            data_get($payload, 'payment.dueDate'),
            AsaasSaasBillingProvider::normalizarPagamento((array) data_get($payload, 'payment', [])),
        );
    }
}

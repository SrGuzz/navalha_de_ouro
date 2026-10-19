<?php

namespace App\Support\Payments;

use App\Enums\PaymentStatus;
use App\Models\Assinatura;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\PaymentWebhookEvent;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipChargeRecorder;
use App\Support\Tenant\TenantAudit;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Processa o webhook do Asaas. Fora do ResolveTenant: o tenant é resolvido pelo
 * PRÓPRIO pagamento (provider_payment_id → Payment → tenant_id). Idempotente no
 * nível do EVENTO (payment_webhook_events) e delega a transição de status ao
 * PaymentStatusSynchronizer — a MESMA regra usada pela reconciliação.
 *
 * Webhook de conta (conectada pelo dono): o evento só alcança pagamentos e
 * recorrências da barbearia dona da conta — o token de uma barbearia não mexe
 * em nada de outra.
 */
class AsaasWebhookHandler
{
    public function __construct(
        private readonly PaymentStatusSynchronizer $synchronizer,
        private readonly MembershipChargeRecorder $cobrancas,
    ) {}

    /**
     * @param  array<string, mixed>  $payload
     */
    public function handle(array $payload, ?PaymentAccount $conta = null): void
    {
        $evento = data_get($payload, 'event');
        $providerPaymentId = data_get($payload, 'payment.id');
        $providerStatus = data_get($payload, 'payment.status');
        $providerSubscriptionId = data_get($payload, 'payment.subscription');
        $providerEventId = data_get($payload, 'id'); // pode não existir

        $novoStatus = AsaasStatusMapper::fromEvent($evento);
        $isRefundEvent = in_array($evento, ['PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS'], true);
        // Cobranças de assinatura: além do status da assinatura, o histórico da
        // cobrança (extrato do cliente) acompanha criação, atualização e estorno.
        $isMembershipEvent = $providerSubscriptionId && in_array($evento, [
            'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH',
            'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
            'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
        ], true);
        if (($novoStatus === null && ! $isMembershipEvent && ! $isRefundEvent) || ! $providerPaymentId) {
            return; // evento irrelevante ao ciclo básico
        }

        // Chave de deduplicação: id do evento (se houver) ou hash do conteúdo.
        $dedupKey = $providerEventId ?: hash('sha256', "asaas|{$evento}|{$providerPaymentId}|{$providerStatus}|".json_encode(data_get($payload, 'payment.refunds', [])));
        if ($conta) {
            // Por conta: um evento enviado à URL de uma barbearia não "gasta" a
            // deduplicação do mesmo evento na URL de outra.
            $dedupKey = hash('sha256', "conta|{$conta->id}|{$dedupKey}");
        }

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
            ->when($conta, fn ($q) => $q->where('tenant_id', $conta->tenant_id))
            ->first();

        if ($payment) {
            // Regra central (idempotente, com lock e guarda de estado).
            if ($isRefundEvent || data_get($payload, 'payment.refunds')) {
                $tenant = Tenant::findOrFail($payment->tenant_id);
                app(CurrentTenant::class)->run($tenant, function () use ($payment, $payload, $evento, $providerStatus) {
                    $service = app(PaymentRefundService::class);
                    $service->observe($payment, PaymentResult::ok((string) $payment->provider_payment_id, $providerStatus, refunds: (array) data_get($payload, 'payment.refunds', [])), 'webhook', event: $evento);
                    $service->finalize($payment->fresh()->refundOperation);
                });
            } elseif ($novoStatus !== null) {
                $this->synchronizer->sync($payment->id, $novoStatus);
            }
        }

        // Uma cobrança gerada por assinatura do Plano Clube não possui registro
        // em `payments` (essa tabela é dos agendamentos). O Asaas informa a
        // recorrência de origem em payment.subscription; sincronizamos a
        // assinatura sem depender do host/ResolveTenant.
        if (! $payment && $providerSubscriptionId) {
            $subscription = MembershipChargeRecorder::assinaturaDaRecorrencia((string) $providerSubscriptionId);
            if ($subscription && $conta && $subscription->tenant_id !== $conta->tenant_id) {
                $subscription = null;
            }

            if ($subscription) {
                DB::transaction(function () use ($subscription, $payload, $evento, $providerStatus, $providerPaymentId) {
                    // Assinatura autoritativa ANTES da cobrança: pagamentos de
                    // parcelas distintas e cancelamento serializam nesta linha.
                    $subscription = Assinatura::withoutGlobalScope(TenantScope::class)
                        ->where('tenant_id', $subscription->tenant_id)
                        ->whereKey($subscription->id)->lockForUpdate()->firstOrFail();
                    $cobranca = $this->cobrancas->registrar(
                        $subscription,
                        (array) data_get($payload, 'payment', []),
                        MembershipChargeRecorder::statusDoEvento($evento, $providerStatus),
                    );

                    $pagoEvento = in_array($evento, ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH'], true);
                    $cancelada = $subscription->status === 'cancelado';
                    // Pagamento atrasado de uma cobrança já estornada (o estorno é
                    // definitivo no histórico) não abre ciclo nem reativa.
                    $cobrancaEstornada = $pagoEvento && $cobranca?->status === PaymentStatus::Refunded;
                    $daCicloAtual = $subscription->ciclo_pagamento_id === (string) $providerPaymentId;
                    // Estorno/contestação da cobrança do ciclo atual — ou de uma mais
                    // nova, cuja confirmação ainda não foi processada (fora de ordem).
                    $estornouOCiclo = in_array($evento, ['PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED'], true)
                        && ($daCicloAtual || $this->pagaDepoisDoCiclo($subscription, $payload));

                    // Cobrança paga abre o ciclo (também na cancelada: o período pago
                    // avança). payment.dueDate pertence à parcela que gerou o
                    // evento, não à próxima cobrança: não sobrescreve next_due_date.
                    $abertura = $pagoEvento && ! $cobrancaEstornada
                        ? $this->aberturaDeCiclo($subscription, $payload, (string) $providerPaymentId)
                        : [];
                    $updates = $abertura;

                    // Cancelada não muda de status por evento de cobrança. Ativa só
                    // volta com um ciclo novo pago — a liquidação atrasada de uma
                    // cobrança antiga não tira a inadimplência do ciclo atual.
                    if (! $cancelada) {
                        $updates += match (true) {
                            $abertura !== [] => ['status' => 'ativo'],
                            in_array($evento, ['PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'], true) => ['status' => 'inadimplente'],
                            $estornouOCiclo => ['status' => 'inadimplente'],
                            // Contestação vencida pela barbearia: o pagamento do ciclo volta a valer.
                            $evento === 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL' && $daCicloAtual && $subscription->status === 'inadimplente' => ['status' => 'ativo'],
                            default => [],
                        };
                    }
                    // Estorno tira o período pago da cobrança do ciclo; na cancelada,
                    // a contestação também (não há status para suspender).
                    if ($estornouOCiclo && $daCicloAtual && ($evento === 'PAYMENT_REFUNDED' || $cancelada) && $subscription->ciclo_pago_em) {
                        $updates['ciclo_pago_ate'] = $subscription->ciclo_pago_em->toDateString();
                    }
                    if ($estornouOCiclo && ($tenant = Tenant::find($subscription->tenant_id))) {
                        app(CurrentTenant::class)->run($tenant, fn () => TenantAudit::log('membership_cycle_refunded', 'assinatura', $subscription->id, [
                            'evento' => $evento, 'cobranca' => (string) $providerPaymentId,
                        ]));
                    }
                    if ($updates !== []) {
                        $subscription->update($updates);
                    }
                });
            }
        }

        $registro->update(['payment_id' => $payment?->id, 'processed_at' => now()]);
    }

    /**
     * Cada cobrança confirmada da assinatura abre um novo ciclo de uso, na data
     * da confirmação. A MESMA cobrança não reabre o ciclo (no cartão, o
     * RECEIVED chega ~30 dias após o CONFIRMED, na liquidação), e um evento
     * atrasado de cobrança mais antiga não faz o ciclo regredir.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, string>
     */
    private function aberturaDeCiclo(Assinatura $subscription, array $payload, string $providerPaymentId): array
    {
        if ($subscription->ciclo_pagamento_id === $providerPaymentId) {
            return [];
        }

        $data = data_get($payload, 'payment.confirmedDate')
            ?: data_get($payload, 'payment.paymentDate')
            ?: data_get($payload, 'payment.clientPaymentDate')
            ?: now()->toDateString();

        try {
            $pagoEm = Carbon::parse((string) $data)->toDateString();
        } catch (\Throwable) {
            $pagoEm = now()->toDateString();
        }

        if ($subscription->ciclo_pago_em && $pagoEm < $subscription->ciclo_pago_em->toDateString()) {
            return [];
        }

        // Fim do período pago com o ciclo cobrado AGORA: trocar o ciclo depois
        // não muda o que esta cobrança cobriu.
        $ate = match ((string) ($subscription->billing_cycle ?: 'mensal')) {
            'trimestral' => Carbon::parse($pagoEm)->addMonthsNoOverflow(3),
            'anual' => Carbon::parse($pagoEm)->addYearsNoOverflow(1),
            default => Carbon::parse($pagoEm)->addMonthsNoOverflow(1),
        };

        return ['ciclo_pago_em' => $pagoEm, 'ciclo_pagamento_id' => $providerPaymentId, 'ciclo_pago_ate' => $ate->toDateString()];
    }

    /**
     * A cobrança do evento foi paga depois da que abriu o ciclo atual (o
     * CONFIRMED dela ainda não chegou) — um estorno dela também conta.
     *
     * @param  array<string, mixed>  $payload
     */
    private function pagaDepoisDoCiclo(Assinatura $subscription, array $payload): bool
    {
        $data = data_get($payload, 'payment.confirmedDate') ?: data_get($payload, 'payment.paymentDate');
        if (! $data || ! $subscription->ciclo_pago_em) {
            return false;
        }

        try {
            return Carbon::parse((string) $data)->toDateString() > $subscription->ciclo_pago_em->toDateString();
        } catch (\Throwable) {
            return false;
        }
    }
}

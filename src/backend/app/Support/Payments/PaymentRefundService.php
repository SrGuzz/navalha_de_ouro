<?php

namespace App\Support\Payments;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Http\Controllers\Api\AgendamentoController;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\PaymentRefundOperation;
use App\Support\CurrentTenant;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Durable intent precedes the single POST. Recovery is always GET-only. */
class PaymentRefundService
{
    public function online(Agendamento $appointment): ?Payment
    {
        $payment = Payment::where('agendamento_id', $appointment->id)
            ->whereIn('method', [PaymentMethod::Pix, PaymentMethod::CreditCard])
            ->latest()->orderByDesc('id')->first();
        if (! $payment || ! in_array($payment->status, [PaymentStatus::Paid, PaymentStatus::Refunded], true)) {
            return null;
        }
        $operation = $payment->refundOperation;
        // Reopening does not reopen a completed refund. A new cancellation still changes the appointment.
        if ($operation?->status === 'completed' && $operation->finalized_at && $appointment->status !== 'cancelado') {
            return null;
        }

        return $payment;
    }

    public function assertMutable(Agendamento $appointment, ?string $authorizedOperation = null): void
    {
        $blocked = PaymentRefundOperation::where('agendamento_id', $appointment->id)
            ->whereNotNull('intent')
            ->when($authorizedOperation, fn ($q) => $q->where('id', '!=', $authorizedOperation))
            ->where(function ($q) {
                $q->whereIn('status', ['requested', 'pending'])
                    ->orWhere(fn ($q) => $q->whereNotNull('accepted_at')->whereNull('finalized_at'));
            })->exists();
        if ($blocked) {
            $this->verificationPending();
        }
    }

    public function blocksPaidEffects(Payment $payment): bool
    {
        return $payment->status !== PaymentStatus::Paid || $payment->refunded_at !== null
            || ($payment->refundOperation && ! $this->retryable($payment->refundOperation));
    }

    public static function fingerprint(Agendamento $appointment): array
    {
        return $appointment->only(['status', 'cliente_id', 'barbeiro_id', 'data', 'inicio_min', 'duracao_min', 'pago', 'forma_pagamento', 'devolvido_em', 'updated_at']);
    }

    /** Called only after the entire request and cancellation policy have been validated. */
    public function request(Agendamento $appointment, array $intent): PaymentRefundOperation
    {
        if (DB::transactionLevel() !== 0) {
            throw new \LogicException('Refund intent must commit before provider HTTP; an enclosing transaction is not supported.');
        }
        [$operation, $send] = DB::transaction(function () use ($appointment, $intent) {
            $locked = Agendamento::whereKey($appointment->id)->lockForUpdate()->firstOrFail();
            $payment = $this->online($locked);
            if (! $payment) {
                throw ValidationException::withMessages(['pagamento' => 'O pagamento mudou. Atualize o agendamento antes de cancelar.']);
            }
            $payment = Payment::whereKey($payment->id)->lockForUpdate()->firstOrFail();
            $operation = PaymentRefundOperation::where('payment_id', $payment->id)->lockForUpdate()->first();
            if ($operation && ! $this->retryable($operation)) {
                if ($operation->intent && ! $operation->finalized_at && ($operation->intent['purpose'] ?? null) !== ($intent['purpose'] ?? null)) {
                    $this->verificationPending();
                }
                if (! $operation->intent) {
                    if (json_encode(self::fingerprint($locked)) !== json_encode(self::fingerprint($appointment))) {
                        throw ValidationException::withMessages(['agendamento' => 'O agendamento mudou. Atualize a página e confirme novamente o cancelamento.']);
                    }
                    $this->assertMutable($locked, $operation->id);
                    $operation->intent = $intent;
                    $operation->observation_version++;
                    $operation->save();
                }

                return [$operation, false];
            }
            if (json_encode(self::fingerprint($locked)) !== json_encode(self::fingerprint($appointment))) {
                throw ValidationException::withMessages(['agendamento' => 'O agendamento mudou. Atualize a página e confirme novamente o cancelamento.']);
            }
            $this->assertMutable($locked, $operation?->id);
            if (! $operation) {
                $operation = $this->create($payment);
            } else {
                $history = $operation->attempts ?? [];
                $history[] = ['version' => $operation->attempt_version, 'requestedAt' => $operation->requested_at?->toIso8601String(), 'evidence' => $operation->evidence, 'intent' => $operation->intent];
                $operation->attempts = $history;
                $operation->attempt_version++;
            }
            $operation->observation_version++;
            $operation->fill([
                'status' => 'requested', 'claim_token' => (string) Str::uuid(), 'intent' => $intent,
                'requested_at' => now(), 'accepted_at' => null, 'finalized_at' => null,
                'needs_verification' => true,
            ])->save();

            return [$operation, ! $operation->legacy];
        });

        // No transaction belonging to the HTTP cancellation encloses this call.
        if ($send) {
            $payment = Payment::findOrFail($operation->payment_id);
            try {
                $result = PaymentManager::for(app(CurrentTenant::class)->getOrFail())->submitRefund($payment);
            } catch (\Throwable) {
                $result = PaymentResult::fail('http_exception');
            }
            $this->observe($payment, $result, 'post', $operation->claim_token);
        } elseif ($operation->status !== 'completed') {
            $this->reconcile(Payment::findOrFail($operation->payment_id), finalize: false);
        }
        $operation = $operation->fresh();
        if ($operation->status === 'failed' || (! $operation->accepted_at && $operation->status !== 'completed')) {
            if ($this->retryable($operation)) {
                throw ValidationException::withMessages(['pagamento' => 'O provedor recusou este pedido de estorno. Um novo pedido de cancelamento permite outra tentativa.']);
            }
            $this->verificationPending();
        }

        return $operation;
    }

    public function finalize(PaymentRefundOperation $operation): void
    {
        if (! $operation->intent || $operation->finalized_at || (! $operation->accepted_at && $operation->status !== 'completed')) {
            return;
        }
        app(AgendamentoController::class)->finalizeRefund($operation);
    }

    public function reconcile(Payment $payment, bool $finalize = true): void
    {
        $snapshot = PaymentRefundOperation::where('payment_id', $payment->id)->first();
        $result = PaymentManager::for(app(CurrentTenant::class)->getOrFail())->providerStatus($payment);
        if ($result->success) {
            $this->observe($payment, $result, 'get', $snapshot?->claim_token, expectedVersion: $snapshot?->observation_version ?? -1);
        }
        if ($finalize && ($operation = PaymentRefundOperation::where('payment_id', $payment->id)->first())) {
            $this->finalize($operation);
        }
    }

    /** Caller supplies authenticated provider evidence; no raw credentials or full payload are persisted. */
    public function observe(Payment $payment, PaymentResult $result, string $source, ?string $claimToken = null, ?string $event = null, ?int $expectedVersion = null): void
    {
        DB::transaction(function () use ($payment, $result, $source, $claimToken, $event, $expectedVersion) {
            $appointment = $payment->agendamento_id ? Agendamento::whereKey($payment->agendamento_id)->lockForUpdate()->first() : null;
            $payment = Payment::whereKey($payment->id)->lockForUpdate()->firstOrFail();
            $ownsAppointment = $appointment && Payment::where('agendamento_id', $appointment->id)
                ->whereIn('method', [PaymentMethod::Pix, PaymentMethod::CreditCard])
                ->latest()->orderByDesc('id')->value('id') === $payment->id;
            $operation = PaymentRefundOperation::where('payment_id', $payment->id)->lockForUpdate()->first();
            $existed = $operation !== null;
            $operation ??= $this->create($payment);
            $total = self::cents($payment->amount);
            $done = 0;
            $refunds = [];
            foreach ($result->refunds as $refund) {
                if (! is_array($refund)) {
                    continue;
                }
                $status = strtoupper((string) ($refund['status'] ?? ''));
                $amount = max(0, self::cents($refund['value'] ?? 0));
                $refunds[] = ['status' => $status, 'value' => self::money($amount)];
                if ($status === 'DONE') {
                    $done += $amount;
                }
            }
            $full = $result->providerStatus === 'REFUNDED' || $event === 'PAYMENT_REFUNDED' || ($total > 0 && $done >= $total);
            $done = min($total, $full ? $total : $done);
            $current = self::cents($operation->confirmed_amount);
            $sameAttempt = $claimToken === null || hash_equals($operation->claim_token, $claimToken);
            $currentObservation = $expectedVersion === null || ($existed ? $expectedVersion === (int) $operation->observation_version : $expectedVersion === -1);
            $mayChangeState = $sameAttempt && $currentObservation;
            // Old POST responses may contribute irreversible DONE facts, never change a newer attempt.
            if (! $mayChangeState && $done <= $current) {
                return;
            }
            if ($operation->status === 'completed') {
                return;
            }
            $operation->checked_at = now();
            $explicit = $full || $refunds !== [] || in_array($result->providerStatus, ['REFUND_REQUESTED', 'PARTIALLY_REFUNDED'], true)
                || in_array($event, ['PAYMENT_REFUND_IN_PROGRESS', 'PAYMENT_PARTIALLY_REFUNDED'], true);
            $allCancelled = $refunds !== [] && count(array_filter($refunds, fn ($r) => $r['status'] !== 'CANCELLED')) === 0;
            // CANCELLED may belong to an older refund. Only a refusal of this exact POST
            // proves it safe to offer another POST; GET/webhook cancellation stays under verification.
            $definitiveFailure = $source === 'post' && ! $result->success && $result->httpStatus >= 400 && $result->httpStatus < 500
                && ! in_array($result->httpStatus, [408, 409, 425, 429], true) && ! $operation->accepted_at;
            $accepted = ! $allCancelled && ($full || $explicit || ($source === 'post' && $result->success && filled($result->providerStatus)));
            if ($mayChangeState && ($source !== 'get' || $explicit)) {
                $operation->evidence = ['source' => $source, 'status' => $result->providerStatus, 'refunds' => $refunds,
                    'errorCode' => $result->errorCode, 'httpStatus' => $result->httpStatus, 'event' => $event];
                $operation->status = $definitiveFailure && $done === 0 && $current === 0 ? 'failed' : 'pending';
                if ($accepted) {
                    $operation->accepted_at ??= now();
                }
                $operation->needs_verification = ! $full && $operation->status !== 'failed';
            }

            // Old local flags remain historical evidence until a provider lookup supplies actual refund facts.
            if ($operation->legacy && $source === 'get' && $explicit && $mayChangeState) {
                if (! $full) {
                    $operation->legacy_accounted_amount = '0.00';
                    $payment->fill(['status' => PaymentStatus::Paid, 'refunded_at' => null]);
                    if ($ownsAppointment) {
                        $appointment->forceFill(['devolvido_em' => null, 'pago' => true])->save();
                    }
                }
            }
            $confirmed = max($done, $current);
            $baseline = self::cents($operation->legacy_accounted_amount);
            $recorded = self::cents($operation->movements()->sum('amount'));
            $delta = max(0, $confirmed - $baseline - $recorded);
            if ($delta > 0) {
                $operation->movements()->create(['tenant_id' => $payment->tenant_id,
                    'amount' => self::money($delta), 'cumulative_amount' => self::money($confirmed), 'observed_at' => now()]);
            }
            if ($confirmed > $current) {
                $operation->confirmed_amount = self::money($confirmed);
                $operation->accepted_at ??= now();
                $operation->status = 'pending';
                $operation->needs_verification = true;
            }
            if ($full) {
                $operation->status = 'completed';
                $operation->needs_verification = false;
                $operation->accepted_at ??= now();
                $operation->completed_at ??= self::cents($operation->legacy_accounted_amount) > 0 ? ($operation->legacy_refunded_at ?? now()) : now();
                $payment->fill(['status' => PaymentStatus::Refunded, 'refunded_at' => $operation->completed_at]);
                if ($ownsAppointment) {
                    $appointment->forceFill(['devolvido_em' => $operation->completed_at, 'pago' => false])->save();
                }
            }
            $payment->save();
            $operation->observation_version++;
            $operation->save();
        });
    }

    private function create(Payment $payment): PaymentRefundOperation
    {
        $legacy = $payment->status === PaymentStatus::Refunded || $payment->refunded_at !== null;

        return PaymentRefundOperation::create([
            'tenant_id' => $payment->tenant_id, 'payment_id' => $payment->id, 'agendamento_id' => $payment->agendamento_id,
            'status' => 'pending', 'amount' => $payment->amount, 'confirmed_amount' => '0.00',
            'claim_token' => (string) Str::uuid(), 'legacy' => $legacy, 'needs_verification' => true,
            'legacy_refunded_at' => $payment->refunded_at,
            'legacy_accounted_amount' => $legacy ? $payment->amount : '0.00',
        ]);
    }

    private function retryable(PaymentRefundOperation $operation): bool
    {
        $evidence = $operation->evidence ?? [];
        $http = $evidence['httpStatus'] ?? 0;

        return $operation->status === 'failed' && ! $operation->accepted_at && self::cents($operation->confirmed_amount) === 0
            && ($evidence['source'] ?? null) === 'post' && $http >= 400 && $http < 500
            && ! in_array($http, [408, 409, 425, 429], true);
    }

    private function verificationPending(): never
    {
        $message = 'O estorno está em verificação. Aguarde a confirmação do provedor; nenhum novo pedido será enviado automaticamente.';
        throw new HttpResponseException(response()->json(['message' => $message, 'code' => 'refund_verification_pending', 'errors' => ['pagamento' => [$message]]], 422));
    }

    public static function cents(mixed $value): int
    {
        return (int) round((float) $value * 100);
    }

    public static function money(int $cents): string
    {
        return number_format($cents / 100, 2, '.', '');
    }
}

<?php

namespace App\Support\Memberships;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\AsaasStatusMapper;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Registra/atualiza a cobrança de uma assinatura do cliente a partir do que o
 * Asaas informa (webhook ou backfill). Idempotente por provider_payment_id e
 * resistente a eventos fora de ordem: uma cobrança paga não volta a "vencida"
 * e um estorno é definitivo. Não decide benefício nem status da assinatura.
 */
class MembershipChargeRecorder
{
    /** Transições aceitas (de → para). */
    private const TRANSICOES = [
        'pending' => ['paid', 'expired', 'failed', 'cancelled', 'refunded'],
        'expired' => ['paid', 'failed', 'cancelled', 'refunded'],
        'failed' => ['paid', 'expired', 'cancelled', 'refunded'],
        'cancelled' => ['paid'],
        'paid' => ['refunded'],
        'refunded' => [],
    ];

    /**
     * @param  array<string, mixed>  $pagamento  objeto `payment` do Asaas
     */
    public function registrar(Assinatura $assinatura, array $pagamento, ?PaymentStatus $status): ?AssinaturaCobranca
    {
        $providerPaymentId = (string) data_get($pagamento, 'id');
        if ($providerPaymentId === '') {
            return null;
        }

        $tenant = Tenant::find($assinatura->tenant_id);
        if (! $tenant) {
            return null;
        }

        return app(CurrentTenant::class)->run($tenant, fn () => DB::transaction(function () use ($assinatura, $pagamento, $status, $providerPaymentId) {
            $cobranca = AssinaturaCobranca::where('provider', 'asaas')
                ->where('provider_payment_id', $providerPaymentId)
                ->lockForUpdate()
                ->first();

            $dados = array_filter([
                'amount' => data_get($pagamento, 'value'),
                'method' => self::metodo(data_get($pagamento, 'billingType')),
                'due_date' => data_get($pagamento, 'dueDate'),
            ], fn ($v) => $v !== null);

            if (! $cobranca) {
                try {
                    // Savepoint: a violação de unicidade não aborta a transação externa (PostgreSQL).
                    $cobranca = DB::transaction(fn () => AssinaturaCobranca::create($dados + [
                        'assinatura_id' => $assinatura->id,
                        'cliente_id' => $assinatura->cliente_id,
                        'provider' => 'asaas',
                        'provider_payment_id' => $providerPaymentId,
                        'plano_nome' => $assinatura->plano?->nome,
                        'amount' => $dados['amount'] ?? $assinatura->contracted_price ?? 0,
                        'status' => PaymentStatus::Pending,
                    ]));
                } catch (QueryException) {
                    // Corrida com outro evento da mesma cobrança: usa o registro dele.
                    $cobranca = AssinaturaCobranca::where('provider', 'asaas')
                        ->where('provider_payment_id', $providerPaymentId)
                        ->lockForUpdate()
                        ->firstOrFail();
                }
            } elseif ($dados !== []) {
                // Valor/forma/vencimento só mudam enquanto a cobrança está em aberto.
                if (in_array($cobranca->status, [PaymentStatus::Pending, PaymentStatus::Expired, PaymentStatus::Failed], true)) {
                    $cobranca->fill($dados);
                }
            }

            if ($status && $status !== $cobranca->status
                && in_array($status->value, self::TRANSICOES[$cobranca->status->value] ?? [], true)) {
                $cobranca->status = $status;
                if ($status === PaymentStatus::Paid) {
                    $cobranca->paid_at = self::data($pagamento, ['confirmedDate', 'paymentDate', 'clientPaymentDate']) ?? now();
                    // Forma efetivamente usada, quando o provider informa.
                    $cobranca->method = self::metodo(data_get($pagamento, 'billingType')) ?? $cobranca->method;
                }
                if ($status === PaymentStatus::Refunded) {
                    $cobranca->refunded_at = now();
                }
            }

            if ($cobranca->isDirty()) {
                $cobranca->save();
            }

            return $cobranca;
        }));
    }

    /** Status de uma cobrança da assinatura a partir do evento do webhook. */
    public static function statusDoEvento(?string $evento, ?string $statusCru): ?PaymentStatus
    {
        return match ($evento) {
            'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS' => PaymentStatus::Failed,
            'PAYMENT_UPDATED' => self::statusCru($statusCru),
            default => AsaasStatusMapper::fromEvent($evento) ?? self::statusCru($statusCru),
        };
    }

    public static function statusCru(?string $status): ?PaymentStatus
    {
        return AsaasStatusMapper::fromStatus($status);
    }

    /** Localiza a assinatura dona de uma recorrência do Asaas (sem contexto de tenant). */
    public static function assinaturaDaRecorrencia(string $providerSubscriptionId): ?Assinatura
    {
        return Assinatura::withoutGlobalScope(TenantScope::class)
            ->where('provider', 'asaas')
            ->where('provider_subscription_id', $providerSubscriptionId)
            ->first();
    }

    private static function metodo(?string $billingType): ?PaymentMethod
    {
        return match (strtoupper((string) $billingType)) {
            'PIX' => PaymentMethod::Pix,
            'BOLETO' => PaymentMethod::Boleto,
            'CREDIT_CARD' => PaymentMethod::CreditCard,
            default => null,
        };
    }

    /**
     * @param  array<string, mixed>  $pagamento
     * @param  array<int, string>  $campos
     */
    private static function data(array $pagamento, array $campos): ?Carbon
    {
        foreach ($campos as $campo) {
            $valor = data_get($pagamento, $campo);
            if ($valor) {
                try {
                    return Carbon::parse((string) $valor);
                } catch (\Throwable) {
                    continue;
                }
            }
        }

        return null;
    }
}

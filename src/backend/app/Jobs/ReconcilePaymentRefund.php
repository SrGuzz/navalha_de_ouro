<?php

namespace App\Jobs;

use App\Models\Payment;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentRefundService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class ReconcilePaymentRefund implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [60, 300];

    public function __construct(public string $tenantId, public string $paymentId) {}

    public function handle(PaymentRefundService $refunds): void
    {
        if (! $tenant = Tenant::find($this->tenantId)) {
            return;
        }
        app(CurrentTenant::class)->run($tenant, function () use ($refunds) {
            $payment = Payment::find($this->paymentId);
            if ($payment && $payment->provider_payment_id) {
                $refunds->reconcile($payment);
            }
        });
    }
}

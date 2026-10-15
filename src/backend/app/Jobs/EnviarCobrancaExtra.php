<?php

namespace App\Jobs;

use App\Models\SaasInvoice;
use App\Models\Tenant;
use App\Support\SaasBilling\SaasExtraChargeService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Resolve uma cobrança extra cujo envio ao Asaas ficou incerto: procura pela
 * referência e só cria se não existir (nunca duas cobranças).
 */
class EnviarCobrancaExtra implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 60;

    public function __construct(public string $invoiceId) {}

    public function handle(SaasExtraChargeService $extras): void
    {
        $invoice = SaasInvoice::find($this->invoiceId);
        $tenant = $invoice ? Tenant::find($invoice->tenant_id) : null;
        if (! $invoice || ! $tenant) {
            return;
        }

        try {
            $extras->enviar($tenant, $invoice);
        } catch (\Throwable) {
            // A fatura fica registrada como não emitida; nada a repetir aqui.
        }
    }
}

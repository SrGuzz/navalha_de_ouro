<?php

namespace App\Console\Commands;

use App\Enums\SaasInvoiceStatus;
use App\Jobs\ReconcileSaasInvoice;
use App\Models\SaasInvoice;
use Illuminate\Console\Command;

/**
 * Reconciliação ativa de faturas SaaS: não depende só do webhook. Só LÊ faturas
 * pendentes elegíveis (com cobrança no provider, dentro da janela) e despacha um
 * Job por fatura — a consulta ao provider é feita no Job.
 */
class ReconcilePendingSaasInvoices extends Command
{
    protected $signature = 'saas:reconcile-invoices';

    protected $description = 'Despacha a reconciliação de faturas SaaS pendentes (consulta feita no Job).';

    public function handle(): int
    {
        $limite = now()->subHours((int) config('saas_billing.reconciliation.window_hours', 72));

        $pendentes = SaasInvoice::where('status', SaasInvoiceStatus::Pending->value)
            ->whereNotNull('provider_payment_id')
            ->where('created_at', '>=', $limite)
            ->get();

        foreach ($pendentes as $invoice) {
            ReconcileSaasInvoice::dispatch($invoice->id);
        }

        $this->info("Reconciliações de faturas despachadas: {$pendentes->count()}");

        return self::SUCCESS;
    }
}

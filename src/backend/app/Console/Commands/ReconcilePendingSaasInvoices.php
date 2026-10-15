<?php

namespace App\Console\Commands;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Jobs\EnviarCobrancaExtra;
use App\Jobs\ReconcileSaasInvoice;
use App\Jobs\ReconcileSaasSubscriptionInvoices;
use App\Models\SaasInvoice;
use App\Models\SaasSubscription;
use Illuminate\Console\Command;

/**
 * Reconciliação ativa do billing SaaS (não depende só do webhook), em duas
 * frentes, pela MESMA regra (registrar + synchronizer), com a consulta ao
 * provider feita nos Jobs:
 *  1) STATUS de faturas pendentes já existentes (webhook PAYMENT_RECEIVED perdido);
 *  2) cobranças de assinaturas vigentes ainda SEM fatura local (webhook
 *     PAYMENT_CREATED perdido) — descoberta a partir do provider.
 */
class ReconcilePendingSaasInvoices extends Command
{
    protected $signature = 'saas:reconcile-invoices';

    protected $description = 'Despacha a reconciliação do billing SaaS (faturas pendentes + assinaturas recorrentes).';

    public function handle(): int
    {
        $limite = now()->subHours((int) config('saas_billing.reconciliation.window_hours', 72));

        // 1) Recupera o STATUS de faturas em aberto: pendentes recentes, vencidas
        //    (pagamento atrasado cujo webhook se perdeu) e cobranças de cartão com
        //    resultado incerto.
        $pendentes = SaasInvoice::whereNotNull('provider_payment_id')
            ->where(function ($q) use ($limite) {
                $q->where(fn ($p) => $p->where('status', SaasInvoiceStatus::Pending->value)->where('created_at', '>=', $limite))
                    // Extra pode vencer bem depois da emissão: confere enquanto estiver em aberto.
                    ->orWhere(fn ($p) => $p->where('purpose', SaasInvoice::PURPOSE_EXTRA)->where('status', SaasInvoiceStatus::Pending->value))
                    ->orWhere('status', SaasInvoiceStatus::Expired->value)
                    ->orWhereIn('card_charge_state', ['processing', 'verifying']);
            })
            ->get();

        foreach ($pendentes as $invoice) {
            ReconcileSaasInvoice::dispatch($invoice->id);
        }

        // Extras cujo envio ao Asaas ficou sem resposta: procura e, se faltar, cria.
        SaasInvoice::where('purpose', SaasInvoice::PURPOSE_EXTRA)->whereNull('provider_payment_id')
            ->where('status', SaasInvoiceStatus::Pending->value)->where('created_at', '<=', now()->subMinutes(2))
            ->pluck('id')->each(fn (string $id) => EnviarCobrancaExtra::dispatch($id));

        // 2) Descobre cobranças de assinaturas vigentes sem fatura local.
        $ocupamVaga = array_map(
            fn (SaasSubscriptionStatus $s) => $s->value,
            array_filter(SaasSubscriptionStatus::cases(), fn ($s) => $s->ocupaVaga()),
        );

        $assinaturas = SaasSubscription::whereIn('status', $ocupamVaga)
            ->whereNotNull('provider_subscription_id')
            ->get();

        foreach ($assinaturas as $sub) {
            ReconcileSaasSubscriptionInvoices::dispatch($sub->id);
        }

        $this->info("Reconciliações despachadas: {$pendentes->count()} faturas, {$assinaturas->count()} assinaturas.");

        return self::SUCCESS;
    }
}

<?php

namespace App\Jobs;

use App\Enums\SaasInvoiceStatus;
use App\Models\SaasInvoice;
use App\Models\SaasInvoiceEvent;
use App\Support\SaasBilling\AsaasSaasStatusMapper;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SaasInvoicePaymentService;
use App\Support\SaasBilling\SaasSubscriptionSynchronizer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Consulta UMA fatura SaaS pendente no provider e aplica a transição pela MESMA
 * regra do webhook (SaasSubscriptionSynchronizer). Falha de comunicação NÃO vira
 * fatura falha: lança para a fila retentar (backoff limitado); a fatura segue
 * pendente.
 */
class ReconcileSaasInvoice implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [120, 600];

    public function __construct(public string $invoiceId) {}

    public function handle(SaasBillingManager $manager, SaasSubscriptionSynchronizer $synchronizer): void
    {
        $invoice = SaasInvoice::find($this->invoiceId);
        if ($invoice === null || ! $invoice->provider_payment_id
            || ! in_array($invoice->status, [SaasInvoiceStatus::Pending, SaasInvoiceStatus::Expired], true)) {
            return;
        }

        $resultado = $manager->providerInvoiceStatus($invoice);

        if (! $resultado->success) {
            // Falha de consulta ≠ fatura falha — deixa a fila retentar.
            throw new \RuntimeException('Reconciliação SaaS: falha ao consultar o provider ('.($resultado->errorCode ?? 'erro').').');
        }

        $dados = (array) ($resultado->data['payment'] ?? []);
        $novo = AsaasSaasStatusMapper::fromStatus($resultado->status);
        // A consulta é o estado atual: valor/vencimento ajustados no Asaas entram.
        if ($novo !== null) {
            $synchronizer->syncInvoice($invoice->id, $novo, $dados, valoresAtuais: true);
        } else {
            $synchronizer->atualizarDetalhes($invoice->id, $dados, valoresAtuais: true);
        }

        // Cobrança no cartão com resultado incerto que não virou pagamento: só
        // libera nova tentativa depois da janela de verificação e se o provider
        // não estiver mais analisando (evita cobrar duas vezes).
        $invoice->refresh();
        $analisando = in_array(strtoupper((string) $resultado->status), ['AWAITING_RISK_ANALYSIS', 'APPROVED_BY_RISK_ANALYSIS', 'AUTHORIZED'], true);
        if (in_array($invoice->card_charge_state, ['processing', 'verifying'], true)
            && $invoice->status !== SaasInvoiceStatus::Paid
            && ! $analisando
            && $invoice->card_charge_attempted_at?->lt(now()->subMinutes(SaasInvoicePaymentService::VERIFICACAO_MINUTOS))) {
            $invoice->update(['card_charge_state' => null]);
            SaasInvoiceEvent::registrar($invoice, 'card_not_charged', ['message' => 'Provedor confirmou que a tentativa não gerou pagamento.']);
        }
    }

    public function failed(Throwable $e): void
    {
        // Indisponibilidade do provider não altera a fatura.
    }
}

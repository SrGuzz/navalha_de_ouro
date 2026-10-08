<?php

namespace App\Jobs;

use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Garante a assinatura RECORRENTE no Asaas para o contrato vigente de um plano
 * pago (cadastro, dados de cobrança completados, forma de pagamento definida).
 * Durante o trial nada é criado (o manager adia): a recorrência e a 1ª cobrança
 * só nascem depois do fim do trial, disparadas pelo ciclo de vida diário.
 *
 * Idempotente (lock + externalReference no manager). Tempos coerentes:
 * HTTP ≤ 25s por chamada × 3 < timeout do job (80s) < lock (90s) ≤ retry_after
 * da fila (90s). Falha de criação (incl. timeout = resultado incerto) relança
 * para a fila; a próxima tentativa procura a remota pelo externalReference antes
 * de criar outra.
 */
class PrepareSaasRecurrence implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 5;

    public int $timeout = 80;

    /** @var array<int, int> */
    public array $backoff = [60, 300, 900, 1800];

    public function __construct(public string $tenantId) {}

    public function handle(SaasBillingManager $manager): void
    {
        $tenant = Tenant::find($this->tenantId);
        $sub = $tenant ? $manager->assinaturaVigente($tenant) : null;
        if (! $sub || $sub->provider_subscription_id) {
            return;
        }

        $plan = SaasPlan::find($sub->saas_plan_id);
        if (! $plan || (float) $plan->preco <= 0) {
            return; // plano grátis: sem cobrança
        }

        $manager->ensureRemoteSubscription($tenant, $plan, $sub);

        $sub->refresh();
        // Aguardando dados de cobrança: não adianta repetir; o painel dispara de novo.
        if (str_starts_with((string) $sub->remote_setup_error, 'creation_failed')) {
            throw new \RuntimeException('Recorrência SaaS não criada: '.$sub->remote_setup_error);
        }
    }
}

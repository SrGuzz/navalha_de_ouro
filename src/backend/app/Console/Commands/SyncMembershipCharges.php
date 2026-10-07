<?php

namespace App\Console\Commands;

use App\Models\Assinatura;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipManager;
use Illuminate\Console\Command;

/**
 * Backfill do extrato do cliente: recupera do Asaas as cobranças das
 * assinaturas recorrentes (Plano Clube) que existiam antes de o histórico ser
 * gravado. Só leitura no provider; idempotente (pode rodar de novo). Não é
 * agendado: o webhook registra as cobranças novas.
 */
class SyncMembershipCharges extends Command
{
    protected $signature = 'memberships:sync-charges {--tenant= : id de uma barbearia específica}';

    protected $description = 'Recupera do Asaas o histórico de cobranças das assinaturas dos clientes.';

    public function handle(CurrentTenant $current): int
    {
        $tenants = Tenant::query()
            ->when($this->option('tenant'), fn ($q, $id) => $q->whereKey($id))
            ->get();

        $total = 0;
        $falhas = 0;
        foreach ($tenants as $tenant) {
            $current->run($tenant, function () use ($tenant, &$total, &$falhas) {
                $manager = new MembershipManager($tenant);
                Assinatura::whereNotNull('provider_subscription_id')->each(function (Assinatura $assinatura) use ($manager, $tenant, &$total, &$falhas) {
                    try {
                        $total += $manager->sincronizarCobrancas($assinatura);
                    } catch (\Throwable $e) {
                        $falhas++;
                        // Sem a resposta do provider no log (pode conter dados do cliente).
                        $this->warn("Tenant {$tenant->id}, assinatura {$assinatura->id}: falha ao consultar (".class_basename($e).').');
                    }
                });
            });
        }

        $this->info("Cobranças lidas: {$total}. Falhas: {$falhas}.");

        return $falhas > 0 ? self::FAILURE : self::SUCCESS;
    }
}

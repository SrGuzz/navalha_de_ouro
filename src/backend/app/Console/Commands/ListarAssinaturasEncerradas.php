<?php

namespace App\Console\Commands;

use App\Models\SaasSubscription;
use App\Models\Tenant;
use Illuminate\Console\Command;

/**
 * Só leitura: barbearias sem assinatura vigente cuja última assinatura
 * terminou. Elas perdem o acesso (SubscriptionGate), a não ser que
 * SAAS_BILLING_ACESSO_APOS_ENCERRAR=true. Serve para a AW Code decidir caso a
 * caso (contratar de novo, plano grátis ou cortesia) antes de bloquear.
 */
class ListarAssinaturasEncerradas extends Command
{
    protected $signature = 'saas:assinaturas-encerradas';

    protected $description = 'Lista as barbearias cuja assinatura da plataforma terminou e que, por isso, ficam sem acesso (não altera nada).';

    public function handle(): int
    {
        // Filial paga pela matriz não está sem assinatura.
        $linhas = Tenant::query()->where('is_system', false)->whereNull('saas_billing_owner_id')
            ->whereHas('saasSubscriptions', fn ($q) => $q->whereNotNull('ended_at'))
            ->whereDoesntHave('saasSubscriptions', fn ($q) => $q->whereNull('ended_at'))
            ->orderBy('nome')->get()
            ->map(function (Tenant $t) {
                /** @var SaasSubscription|null $ultima */
                $ultima = $t->saasSubscriptions()->latest('ended_at')->first();

                return [
                    $t->id, $t->nome, $t->subdomain, $t->status?->value ?? (string) $t->status,
                    $ultima?->ended_at?->toDateString() ?? '—',
                ];
            });

        if ($linhas->isEmpty()) {
            $this->info('Nenhuma barbearia com assinatura encerrada sem uma vigente.');

            return self::SUCCESS;
        }

        $this->table(['id', 'nome', 'subdomínio', 'status', 'encerrada em'], $linhas->all());
        $this->line(config('saas_billing.acesso_apos_encerrar')
            ? 'SAAS_BILLING_ACESSO_APOS_ENCERRAR=true: estas barbearias ainda acessam.'
            : 'Estas barbearias estão sem acesso até contratar de novo.');

        return self::SUCCESS;
    }
}

<?php

namespace App\Console\Commands;

use App\Models\SaasBillingProfile;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Console\Command;

/**
 * Para os donos que já tinham customer no Asaas da plataforma antes de a
 * plataforma desligar os avisos: desliga WhatsApp, SMS e ligação (o e-mail da
 * fatura continua). Idempotente; pode rodar de novo sem efeito colateral.
 */
class DesligarAvisosAsaasSaas extends Command
{
    protected $signature = 'saas:desligar-avisos-asaas';

    protected $description = 'Desliga os avisos do Asaas por WhatsApp/SMS/ligação nos customers da mensalidade já criados (o e-mail continua).';

    public function handle(SaasBillingManager $manager): int
    {
        if (config('saas_billing.asaas.message_notifications')) {
            $this->warn('SAAS_BILLING_ASAAS_MESSAGE_NOTIFICATIONS=true: os avisos ficam como o Asaas configura. Nada foi alterado.');

            return self::SUCCESS;
        }

        $provider = $manager->providerAtivo();
        $ok = 0;
        $falhas = 0;
        SaasBillingProfile::query()->whereNotNull('provider_customer_id')->orderBy('id')
            ->each(function (SaasBillingProfile $perfil) use ($manager, $provider, &$ok, &$falhas) {
                $manager->silenciarAvisosPorMensagem($provider, (string) $perfil->provider_customer_id, (string) $perfil->tenant_id)
                    ? $ok++
                    : $falhas++;
            });

        $this->info("Avisos por WhatsApp/SMS desligados: {$ok}. Falhas: {$falhas}.");

        return $falhas === 0 ? self::SUCCESS : self::FAILURE;
    }
}

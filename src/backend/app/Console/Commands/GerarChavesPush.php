<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Minishlink\WebPush\VAPID;

/**
 * Gera o par de chaves VAPID das notificações do app. Rode uma vez por
 * ambiente e guarde as duas no Secret Group (a privada é segredo). Trocar as
 * chaves invalida as inscrições já feitas: os aparelhos precisam ativar de novo.
 */
class GerarChavesPush extends Command
{
    protected $signature = 'push:chaves';

    protected $description = 'Gera as chaves VAPID das notificações do app (Web Push).';

    public function handle(): int
    {
        $chaves = VAPID::createVapidKeys();

        $this->line('WEBPUSH_VAPID_PUBLIC_KEY='.$chaves['publicKey']);
        $this->line('WEBPUSH_VAPID_PRIVATE_KEY='.$chaves['privateKey']);
        $this->newLine();
        $this->warn('Guarde a chave privada como segredo do ambiente. Não a coloque no código nem no build do SPA.');

        return self::SUCCESS;
    }
}

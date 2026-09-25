<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * Cliente trocou o plano de uma assinatura ativa (provider e banco já
 * atualizados). Disparado APÓS o commit — nunca quando a troca é revertida.
 * Carrega o nome do plano anterior porque, depois da troca, a assinatura só
 * aponta para o novo.
 */
class MembershipPlanChanged
{
    use Dispatchable;

    public function __construct(
        public string $tenantId,
        public string $assinaturaId,
        public string $planoAnteriorNome,
    ) {}
}

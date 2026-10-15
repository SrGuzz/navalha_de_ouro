<?php

namespace App\Http\Controllers\Api\Platform;

use App\Models\Tenant;

/**
 * O que impede uma unidade de sair da rede. Cada recurso de rede acrescenta a
 * sua regra aqui (ex.: cobrança coberta pela matriz, plano do cliente que vale
 * entre unidades), para a saída nunca deixar dinheiro ou benefício pendurado.
 */
class OrganizationGuards
{
    /** @return list<string> */
    public static function bloqueiosParaSair(Tenant $tenant): array
    {
        $bloqueios = [];
        if ($tenant->coberta()) {
            $bloqueios[] = 'Esta unidade é paga pela matriz. Tire a cobertura antes de tirá-la da rede.';
        }

        return $bloqueios;
    }
}

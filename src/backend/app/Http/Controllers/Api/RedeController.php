<?php

namespace App\Http\Controllers\Api;

use App\Enums\TenantStatus;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\TenantUrlGenerator;

/**
 * Unidades da mesma rede, para o "Trocar de unidade" do painel. Só lista:
 * trocar abre o endereço da outra barbearia, que tem o próprio login — não há
 * login único nem acesso a dados de outra unidade por aqui.
 */
class RedeController extends Controller
{
    public function unidades()
    {
        $atual = app(CurrentTenant::class)->getOrFail();
        $rede = $atual->organization;

        if ($rede === null || ! $rede->ativa()) {
            return response()->json(['rede' => null, 'unidades' => []]);
        }

        // Tenant não tem TenantScope: a consulta é global e o filtro é a rede
        // da barbearia atual (vinda do Host, nunca do cliente).
        $urls = app(TenantUrlGenerator::class);
        $unidades = Tenant::query()
            ->where('organization_id', $rede->id)
            ->where('status', TenantStatus::Active)
            ->orderBy('nome')
            ->get(['id', 'nome', 'subdomain'])
            ->map(fn (Tenant $t) => [
                'id' => $t->id,
                'nome' => $t->nome,
                'atual' => $t->id === $atual->id,
                'matriz' => $t->id === $rede->primary_tenant_id,
                'url' => $urls->frontend($t, '/admin'),
            ])
            ->values();

        return response()->json([
            'rede' => ['id' => $rede->id, 'nome' => $rede->nome],
            'unidades' => $unidades,
        ]);
    }
}

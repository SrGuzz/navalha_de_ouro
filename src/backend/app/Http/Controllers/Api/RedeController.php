<?php

namespace App\Http\Controllers\Api;

use App\Enums\TenantStatus;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Support\Auth\LoginRede;
use App\Support\CurrentTenant;
use App\Support\Rede\AcessoConsolidado;
use App\Support\Rede\ConsolidadoDaRede;
use App\Support\TenantUrlGenerator;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Unidades da mesma rede, para o "Trocar de unidade" do painel. Só lista:
 * trocar abre o endereço da outra barbearia, que tem o próprio login — não há
 * login único nem acesso a dados de outra unidade por aqui.
 *
 * A exceção é o relatório consolidado: só números por unidade, só na matriz e
 * só para o dono a quem a AW Code liberou o acesso (conferido a cada pedido).
 */
class RedeController extends Controller
{
    public function unidades(Request $request)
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
            ->get()
            ->map(fn (Tenant $t) => [
                'id' => $t->id,
                'nome' => $t->nome,
                'atual' => $t->id === $atual->id,
                'matriz' => $t->id === $rede->primary_tenant_id,
                'url' => $urls->frontend($t, '/admin'),
                'acesso' => app(LoginRede::class)->acesso($request->user(), $atual, $t),
            ])
            ->values();

        return response()->json([
            'rede' => ['id' => $rede->id, 'nome' => $rede->nome],
            'unidades' => $unidades,
        ]);
    }

    /** O menu mostra "Rede" para esta pessoa? */
    public function acessoConsolidado(Request $request, AcessoConsolidado $acessos)
    {
        return response()->json(['pode' => $acessos->pode($request->user(), app(CurrentTenant::class)->getOrFail())]);
    }

    public function consolidado(Request $request, AcessoConsolidado $acessos, ConsolidadoDaRede $consolidado)
    {
        $atual = app(CurrentTenant::class)->getOrFail();
        // Acesso antes de qualquer outra resposta: sem ele, nada sobre a rede.
        $rede = $acessos->pode($request->user(), $atual) ? $acessos->redeDaMatriz($atual) : null;
        abort_if($rede === null, 403, 'O relatório da rede não está liberado para você. Fale com a AW Code.');

        $data = $request->validate([
            'de' => ['required', 'date_format:Y-m-d'],
            'ate' => ['required', 'date_format:Y-m-d', 'after_or_equal:de'],
        ], [
            'de.required' => 'Informe o início do período.',
            'ate.required' => 'Informe o fim do período.',
            'ate.after_or_equal' => 'O fim do período precisa ser depois do início.',
        ]);
        // O mesmo limite dos Relatórios.
        if (Carbon::parse($data['de'])->diffInDays(Carbon::parse($data['ate'])) > 366) {
            throw ValidationException::withMessages(['ate' => 'Escolha um período de até 1 ano.']);
        }

        return response()->json($consolidado->gerar($rede, $data['de'], $data['ate']));
    }
}

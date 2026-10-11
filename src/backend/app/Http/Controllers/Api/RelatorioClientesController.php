<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Models\ClienteContato;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Relatorios\RelatoriosDeClientes;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Relatórios de acompanhamento de clientes (Relatórios › Clientes): uma aba
 * por pedido, calculada dos dados reais do período. Fazem parte dos
 * relatórios avançados do plano (`advanced_reports`), como o antigo
 * relatório de clientes.
 */
class RelatorioClientesController extends Controller
{
    public function show(Request $request, string $relatorio)
    {
        abort_unless(in_array($relatorio, RelatoriosDeClientes::RELATORIOS, true), 404, 'Relatório não encontrado.');
        $data = $request->validate([
            'de' => ['required', 'date_format:Y-m-d'],
            'ate' => ['required', 'date_format:Y-m-d', 'after_or_equal:de'],
        ], [
            'de.required' => 'Informe o início do período.',
            'ate.required' => 'Informe o fim do período.',
            'ate.after_or_equal' => 'O fim do período precisa ser depois do início.',
        ]);
        if (Carbon::parse($data['de'])->diffInDays(Carbon::parse($data['ate'])) > 366) {
            abort(422, 'Escolha um período de até 1 ano.');
        }

        $tenant = $this->tenantComRelatoriosAvancados();

        return response()->json((new RelatoriosDeClientes($tenant, $data['de'], $data['ate']))->gerar($relatorio));
    }

    /** "Já chamei": a equipe registrou o contato com o cliente (Chame de volta). */
    public function registrarContato(Request $request)
    {
        $data = $request->validate([
            'clienteId' => ['required', 'string'],
            'canal' => ['sometimes', Rule::in(ClienteContato::CANAIS)],
        ], ['clienteId.required' => 'Escolha o cliente.']);
        $this->tenantComRelatoriosAvancados();

        $cliente = Cliente::query()->findOrFail($data['clienteId']);
        $contato = ClienteContato::create([
            'cliente_id' => $cliente->id,
            'user_id' => $request->user()?->id,
            'canal' => $data['canal'] ?? 'whatsapp',
        ]);

        return response()->json(['clienteId' => $cliente->id, 'chamadoEm' => $contato->created_at?->toIso8601String()], 201);
    }

    private function tenantComRelatoriosAvancados(): Tenant
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        abort_unless(
            $tenant->hasFeature('advanced_reports'),
            403,
            'Os relatórios de clientes fazem parte dos relatórios avançados. Altere o plano em Faturas para liberar.',
        );

        return $tenant;
    }
}

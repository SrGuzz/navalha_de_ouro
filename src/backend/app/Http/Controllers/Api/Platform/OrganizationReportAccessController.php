<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Support\Rede\AcessoConsolidado;
use Illuminate\Http\Request;

/**
 * Relatório consolidado da rede: a AW Code libera ou tira o acesso de cada
 * dono ativo da matriz. As três ações devolvem a lista atualizada.
 */
class OrganizationReportAccessController extends Controller
{
    public function __construct(private readonly AcessoConsolidado $acessos) {}

    public function index(Organization $organization)
    {
        return response()->json(['donos' => $this->acessos->donos($organization)]);
    }

    public function store(Request $request, Organization $organization)
    {
        $data = $request->validate([
            // Id numérico do User (texto ou número); lista/objeto não passa.
            'userId' => ['required', 'regex:/^[0-9]{1,20}$/'],
        ], ['userId.*' => 'Escolha o dono da matriz.']);

        $this->acessos->conceder($organization, (string) $data['userId'], $this->ator($request));

        return response()->json(['donos' => $this->acessos->donos($organization->fresh())]);
    }

    public function destroy(Request $request, Organization $organization, string $user)
    {
        $this->acessos->revogar($organization, $user, $this->ator($request));

        return response()->json(['donos' => $this->acessos->donos($organization->fresh())]);
    }

    private function ator(Request $request): ?string
    {
        $id = $request->user()?->id;

        return $id !== null ? (string) $id : null;
    }
}

<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Support\Rede\CopiaDeConfiguracoes;
use Illuminate\Http\Request;

/**
 * Copiar configurações da matriz para filiais da rede (AW Code). Com
 * `previa`, só mostra o que mudaria (nada é gravado nem registrado).
 */
class OrganizationConfigCopyController extends Controller
{
    public function store(Request $request, Organization $organization, CopiaDeConfiguracoes $copia)
    {
        $data = $request->validate([
            'grupos' => ['required', 'array', 'min:1', 'max:'.count(CopiaDeConfiguracoes::GRUPOS)],
            'grupos.*' => ['required', 'string', 'distinct'],
            'unidades' => ['required', 'array', 'min:1', 'max:200'],
            'unidades.*' => ['required', 'string', 'distinct', 'max:64'],
            'previa' => ['required', 'boolean'],
            // A `versao` da prévia; a tela sempre envia (ver CopiaDeConfiguracoes).
            'versao' => ['sometimes', 'nullable', 'string', 'size:64'],
        ], [
            'versao.*' => 'Veja as diferenças de novo antes de copiar.',
            'grupos.required' => 'Escolha o que copiar.',
            'grupos.min' => 'Escolha o que copiar.',
            'unidades.required' => 'Escolha as unidades que vão receber a cópia.',
            'unidades.min' => 'Escolha as unidades que vão receber a cópia.',
        ]);

        $grupos = array_values($data['grupos']);
        $unidades = array_values($data['unidades']);

        return response()->json($request->boolean('previa')
            ? $copia->previa($organization, $grupos, $unidades)
            : $copia->aplicar($organization, $grupos, $unidades, $this->ator($request), $data['versao'] ?? null));
    }

    private function ator(Request $request): ?string
    {
        $id = $request->user()?->id;

        return $id !== null ? (string) $id : null;
    }
}

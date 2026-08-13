<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Barbearia;
use App\Support\Expediente;
use Illuminate\Http\Request;

class BarbeariaController extends Controller
{
    public function show()
    {
        return response()->json($this->payload($this->barbearia()));
    }

    public function update(Request $request)
    {
        $data = $request->validate([
            'nome' => ['sometimes', 'string', 'min:3', 'max:120'],
            'cnpj' => ['sometimes', 'nullable', 'string', 'max:20'],
            'whatsapp' => ['sometimes', 'nullable', 'string', 'max:20'],
            'endereco' => ['sometimes', 'nullable', 'string', 'max:200'],
            // Sempre os 7 dias, na ordem — o índice é o dia da semana.
            'horarios' => ['sometimes', 'array', 'size:7'],
            'horarios.*.aberto' => ['required', 'boolean'],
            'horarios.*.inicioMin' => ['required', 'integer', 'min:0', 'max:1439'],
            'horarios.*.fimMin' => ['required', 'integer', 'gt:horarios.*.inicioMin', 'max:1440'],
        ], [
            'horarios.size' => 'Os horários devem cobrir os 7 dias da semana.',
            'horarios.*.fimMin.gt' => 'O fechamento deve ser depois da abertura.',
        ]);

        $barbearia = $this->barbearia();

        $barbearia->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'cnpj' => $data['cnpj'] ?? null,
            'whatsapp' => $data['whatsapp'] ?? null,
            'endereco' => $data['endereco'] ?? null,
            'horarios' => isset($data['horarios']) ? $this->normalizarHorarios($data['horarios']) : null,
        ], fn ($v) => $v !== null));

        return response()->json($this->payload($barbearia->fresh()));
    }

    private function barbearia(): Barbearia
    {
        return Barbearia::firstOrCreate(
            ['id' => config('barbearia.id')],
            ['nome' => config('barbearia.nome'), 'horarios' => Expediente::horariosPadrao()],
        );
    }

    /**
     * @param  array<int, array<string, mixed>>  $horarios
     * @return list<array{aberto: bool, inicioMin: int, fimMin: int}>
     */
    private function normalizarHorarios(array $horarios): array
    {
        return array_map(fn ($dia) => [
            'aberto' => (bool) $dia['aberto'],
            'inicioMin' => (int) $dia['inicioMin'],
            'fimMin' => (int) $dia['fimMin'],
        ], array_values($horarios));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Barbearia $barbearia): array
    {
        return [
            'id' => $barbearia->id,
            'nome' => $barbearia->nome,
            'cnpj' => $barbearia->cnpj,
            'whatsapp' => $barbearia->whatsapp,
            'endereco' => $barbearia->endereco,
            'horarios' => array_map(
                fn (int $dia) => $barbearia->horarioDoDia($dia),
                range(0, 6),
            ),
        ];
    }
}

<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class AvaliacaoController extends Controller
{
    /** Depoimentos do site: as últimas 5 avaliações 5 estrelas com comentário. */
    public function destaques()
    {
        $avaliacoes = Avaliacao::where('estrelas', 5)
            ->whereNotNull('comentario')
            ->where('comentario', '!=', '')
            ->orderByDesc('created_at')
            ->limit(5)
            ->get();

        return response()->json($avaliacoes->map(fn (Avaliacao $a) => [
            'id' => $a->id,
            'nome' => optional(Cliente::find($a->cliente_id))->nome ?? 'Cliente',
            'estrelas' => $a->estrelas,
            'comentario' => $a->comentario,
        ]));
    }

    /** Avaliações de um cliente — usado pela conta para saber o que já foi avaliado. */
    public function index(Request $request)
    {
        $request->validate(['clienteId' => ['required', 'string']]);

        $avaliacoes = Avaliacao::where('cliente_id', $request->query('clienteId'))->get();

        return response()->json($avaliacoes->map(fn (Avaliacao $a) => [
            'id' => $a->id,
            'agendamentoId' => $a->agendamento_id,
            'barbeiroId' => $a->barbeiro_id,
            'estrelas' => $a->estrelas,
            'comentario' => $a->comentario,
        ]));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'clienteId' => ['required', 'string'],
            // A avaliação é sempre de um atendimento concluído — dele derivamos o
            // serviço e o barbeiro avaliados.
            'agendamentoId' => ['required', 'string'],
            'estrelas' => ['required', 'integer', 'min:1', 'max:5'],
            'comentario' => ['nullable', 'string'],
        ]);

        $agendamento = Agendamento::find($data['agendamentoId']);

        if (! $agendamento || $agendamento->cliente_id !== $data['clienteId']) {
            throw ValidationException::withMessages([
                'agendamentoId' => 'Atendimento não encontrado para este cliente.',
            ]);
        }

        if ($agendamento->status !== 'concluido') {
            throw ValidationException::withMessages([
                'agendamentoId' => 'Só é possível avaliar um atendimento concluído.',
            ]);
        }

        if (Avaliacao::where('agendamento_id', $agendamento->id)->exists()) {
            throw ValidationException::withMessages([
                'agendamentoId' => 'Este atendimento já foi avaliado.',
            ]);
        }

        $avaliacao = Avaliacao::create([
            'tenant_id' => $agendamento->tenant_id,
            'cliente_id' => $data['clienteId'],
            'agendamento_id' => $agendamento->id,
            'barbeiro_id' => $agendamento->barbeiro_id,
            'estrelas' => $data['estrelas'],
            'comentario' => $data['comentario'] ?? null,
        ]);

        $this->atualizarReputacao($agendamento->barbeiro_id, $data['estrelas']);

        return response()->json(['id' => $avaliacao->id], 201);
    }

    /**
     * Média corrida da nota do barbeiro: preserva a reputação já existente
     * (seed/histórico) e incorpora a nova avaliação, em vez de recalcular do
     * zero pela tabela — o que apagaria as avaliações que não estão nela.
     */
    private function atualizarReputacao(?string $barbeiroId, int $estrelas): void
    {
        if (! $barbeiroId) {
            return;
        }

        $barbeiro = Barbeiro::find($barbeiroId);
        if (! $barbeiro) {
            return;
        }

        $total = $barbeiro->avaliacoes + 1;
        $media = (($barbeiro->nota_media * $barbeiro->avaliacoes) + $estrelas) / $total;

        $barbeiro->update([
            'avaliacoes' => $total,
            'nota_media' => round($media, 1),
        ]);
    }
}

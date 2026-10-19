<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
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
        $cliente = $this->clienteAutenticado($request);

        $avaliacoes = Avaliacao::where('cliente_id', $cliente->id)->get();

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
        $cliente = $this->clienteAutenticado($request);
        $data = $request->validate([
            // A avaliação é sempre de um atendimento concluído — dele derivamos o
            // serviço e o barbeiro avaliados.
            'agendamentoId' => ['required', 'string'],
            'estrelas' => ['required', 'integer', 'min:1', 'max:5'],
            'comentario' => ['nullable', 'string'],
        ]);

        $avaliacao = DB::transaction(function () use ($data, $cliente) {
            // Serializa avaliações do mesmo atendimento antes de verificar duplicidade.
            $agendamento = Agendamento::whereKey($data['agendamentoId'])->lockForUpdate()->first();

            if (! $agendamento || $agendamento->cliente_id !== $cliente->id) {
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

            // Trava antes do INSERT para evitar upgrade do lock da FK no PostgreSQL.
            $barbeiro = $agendamento->barbeiro_id
                ? Barbeiro::whereKey($agendamento->barbeiro_id)->lockForUpdate()->first()
                : null;

            $avaliacao = Avaliacao::create([
                'tenant_id' => $agendamento->tenant_id,
                'cliente_id' => $cliente->id,
                'agendamento_id' => $agendamento->id,
                'barbeiro_id' => $agendamento->barbeiro_id,
                'estrelas' => $data['estrelas'],
                'comentario' => $data['comentario'] ?? null,
            ]);

            $this->atualizarReputacao($barbeiro, $data['estrelas']);

            return $avaliacao;
        });

        return response()->json(['id' => $avaliacao->id], 201);
    }

    private function clienteAutenticado(Request $request): Cliente
    {
        $cliente = $request->user();
        abort_unless($cliente instanceof Cliente, 403, 'Esta área é dos clientes da barbearia.');

        return $cliente;
    }

    /**
     * Média corrida da nota do barbeiro: preserva a reputação já existente
     * (seed/histórico) e incorpora a nova avaliação, em vez de recalcular do
     * zero pela tabela — o que apagaria as avaliações que não estão nela.
     */
    private function atualizarReputacao(?Barbeiro $barbeiro, int $estrelas): void
    {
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

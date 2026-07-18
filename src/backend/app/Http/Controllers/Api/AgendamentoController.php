<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\AgendamentoResource;
use App\Models\Agendamento;
use App\Models\Cliente;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class AgendamentoController extends Controller
{
    public function index(Request $request)
    {
        $query = Agendamento::query();

        if ($request->filled('data')) {
            $query->whereDate('data', $request->query('data'));
        }
        if ($request->filled('clienteId')) {
            $query->where('cliente_id', $request->query('clienteId'));
        }
        if ($request->filled('barbeiroId')) {
            $query->where('barbeiro_id', $request->query('barbeiroId'));
        }

        return AgendamentoResource::collection($query->orderBy('inicio_min')->get());
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'clienteId' => ['nullable', 'string'],
            'clienteNome' => ['nullable', 'string'],
            'servicoId' => ['nullable', 'string'],
            'servicoNome' => ['required', 'string'],
            'barbeiroId' => ['required', 'string'],
            'data' => ['required', 'date'],
            'inicioMin' => ['required', 'integer'],
            'duracaoMin' => ['required', 'integer', 'min:1'],
            'status' => ['nullable', 'in:agendado,confirmado,andamento,concluido,noshow,bloqueio'],
            'pago' => ['boolean'],
            'assinante' => ['boolean'],
            'observacoes' => ['nullable', 'string'],
            'formaPagamento' => ['nullable', 'string'],
        ]);

        $this->assertSemConflito(
            $data['barbeiroId'],
            $data['data'],
            $data['inicioMin'],
            $data['duracaoMin'],
        );

        $agendamento = Agendamento::create([
            'barbearia_id' => config('barbearia.id'),
            'cliente_id' => $data['clienteId'] ?? null,
            'cliente_nome' => $data['clienteNome'] ?? null,
            'servico_id' => $data['servicoId'] ?? null,
            'servico_nome' => $data['servicoNome'],
            'barbeiro_id' => $data['barbeiroId'],
            'data' => $data['data'],
            'inicio_min' => $data['inicioMin'],
            'duracao_min' => $data['duracaoMin'],
            'status' => $data['status'] ?? 'agendado',
            'pago' => $data['pago'] ?? false,
            'assinante' => $data['assinante'] ?? false,
            'observacoes' => $data['observacoes'] ?? null,
            'forma_pagamento' => $data['formaPagamento'] ?? null,
        ]);

        return (new AgendamentoResource($agendamento))->response()->setStatusCode(201);
    }

    public function update(Request $request, Agendamento $agendamento)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'in:agendado,confirmado,andamento,concluido,noshow,bloqueio'],
            'pago' => ['sometimes', 'boolean'],
            'formaPagamento' => ['sometimes', 'nullable', 'string'],
            'inicioMin' => ['sometimes', 'integer'],
            'duracaoMin' => ['sometimes', 'integer'],
            'data' => ['sometimes', 'date'],
            'observacoes' => ['sometimes', 'nullable', 'string'],
        ]);

        $agendamento->update(array_filter([
            'status' => $data['status'] ?? null,
            'pago' => array_key_exists('pago', $data) ? $data['pago'] : null,
            'forma_pagamento' => $data['formaPagamento'] ?? null,
            'inicio_min' => $data['inicioMin'] ?? null,
            'duracao_min' => $data['duracaoMin'] ?? null,
            'data' => $data['data'] ?? null,
            'observacoes' => $data['observacoes'] ?? null,
        ], fn ($v) => $v !== null));

        // Ao concluir, credita selo de fidelidade e conta a visita.
        if (($data['status'] ?? null) === 'concluido' && $agendamento->cliente_id) {
            Cliente::where('id', $agendamento->cliente_id)->update([
                'visitas' => DB::raw('visitas + 1'),
                'fidelidade_selos' => DB::raw('LEAST(fidelidade_selos + 1, 10)'),
            ]);
        }

        return new AgendamentoResource($agendamento->fresh());
    }

    public function destroy(Agendamento $agendamento)
    {
        // Política de reembolso: cancelamento de horário pago gera crédito
        // integral na conta do cliente (o valor do serviço é aproximado aqui
        // pelo serviço vinculado, quando houver).
        if ($agendamento->pago && $agendamento->cliente_id && $agendamento->servico_id) {
            $preco = optional($agendamento->servico)->preco ?? 0;
            if ($preco > 0) {
                Cliente::where('id', $agendamento->cliente_id)
                    ->update(['creditos' => DB::raw("creditos + {$preco}")]);
            }
        }

        $agendamento->delete();

        return response()->noContent();
    }

    private function assertSemConflito(string $barbeiroId, string $data, int $inicio, int $duracao): void
    {
        $fim = $inicio + $duracao;

        $conflito = Agendamento::where('barbeiro_id', $barbeiroId)
            ->whereDate('data', $data)
            ->where('status', '!=', 'noshow')
            ->get()
            ->first(function (Agendamento $a) use ($inicio, $fim) {
                $aFim = $a->inicio_min + $a->duracao_min;
                return $inicio < $aFim && $a->inicio_min < $fim;
            });

        if ($conflito) {
            throw ValidationException::withMessages([
                'inicioMin' => 'Este horário conflita com outro agendamento do barbeiro.',
            ]);
        }
    }
}

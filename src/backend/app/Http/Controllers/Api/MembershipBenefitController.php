<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Servico;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Tenant\AcessoDoBarbeiro;
use Illuminate\Http\Request;

class MembershipBenefitController extends Controller
{
    public function show(Request $request, MembershipEntitlementService $entitlements)
    {
        $actor = $request->user();

        $data = $request->validate([
            'servicoId' => ['nullable', 'string'],
            'data' => ['nullable', 'date'],
            'clienteId' => ['nullable', 'string'],
            'barbeiroId' => ['nullable', 'string'],
            'agendamentoId' => ['nullable', 'string'],
            'duracaoMin' => ['nullable', 'integer', 'min:1', 'max:1440'],
            // Hora escolhida (minutos do dia, fuso da barbearia): na rede, decide a data no fuso da origem.
            'inicioMin' => ['nullable', 'integer', 'min:0', 'max:1439'],
            // Extras do mesmo horário: quais o plano cobriria (o servidor decide de novo na reserva).
            'adicionais' => ['nullable', 'array', 'max:3'],
            'adicionais.*' => ['string'],
        ]);

        $cliente = $actor instanceof Cliente
            ? $actor
            : (! empty($data['clienteId']) ? Cliente::find($data['clienteId']) : null);
        abort_unless($cliente, 422, 'Selecione um cliente para consultar os benefícios do plano.');
        if ($actor instanceof User) {
            app(AcessoDoBarbeiro::class)->exigirCliente($actor, $cliente);
        }

        $ignore = null;
        if (! empty($data['agendamentoId'])) {
            $appointment = Agendamento::findOrFail($data['agendamentoId']);
            if ($actor instanceof User) {
                app(AcessoDoBarbeiro::class)->exigirAgendamento($actor, $appointment);
            }
            abort_unless($appointment->cliente_id === $cliente->id, 403);
            abort_unless($appointment->servico_id === ($data['servicoId'] ?? null), 422, 'Consulte o serviço do agendamento.');
            if ($appointment->assinante && $appointment->forma_pagamento === 'plano') {
                $ignore = $appointment->id;
            }
        }

        $beneficio = $entitlements->forService(
            $cliente,
            $data['servicoId'] ?? null,
            $data['data'] ?? null,
            false,
            $ignore,
            isset($data['inicioMin']) ? (int) $data['inicioMin'] : null,
            ($data['barbeiroId'] ?? null) === 'any' ? null : ($data['barbeiroId'] ?? null),
            isset($data['duracaoMin']) ? (int) $data['duracaoMin'] : null,
        );

        if (($beneficio['canUse'] ?? false) && ! empty($data['adicionais']) && ! empty($data['servicoId'])) {
            $extras = Servico::whereIn('id', $data['adicionais'])->where('ativo', true)->get()
                ->map(fn (Servico $s) => ['servicoId' => $s->id, 'nome' => $s->nome])->values()->all();
            $beneficio['adicionais'] = array_map(fn (array $e) => ['servicoId' => $e['servicoId'], 'coberto' => $e['plano']], $entitlements->cobrirAdicionais(
                $cliente, $data['servicoId'], $extras, $data['data'] ?? now(app(CurrentTenant::class)->timezone())->toDateString(),
                ($data['barbeiroId'] ?? null) === 'any' ? null : ($data['barbeiroId'] ?? null), $ignore,
            ));
        }

        // Chaves internas (assinatura/serviço da origem do uso) não saem na API.
        return response()->json(array_filter($beneficio, fn ($chave) => ! str_starts_with($chave, '_'), ARRAY_FILTER_USE_KEY));
    }
}

<?php

namespace App\Support\Memberships;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\PlanoServico;
use App\Models\Servico;
use App\Support\CurrentTenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/** Decide, no backend, se um serviço pode ser consumido pela assinatura. */
class MembershipEntitlementService
{
    /**
     * @return array<string, mixed>
     */
    public function forService(Cliente $cliente, ?string $servicoId, ?string $data = null, bool $lock = false): array
    {
        $query = Assinatura::with(['plano.itens'])
            ->where('cliente_id', $cliente->id)
            ->where('status', 'ativo')
            ->latest();

        if ($lock) {
            $query->lockForUpdate();
        }

        $assinatura = $query->first();
        if (! $assinatura) {
            return $this->emptyResult('Você não possui uma assinatura ativa.');
        }

        $base = [
            'isSubscriber' => true,
            'subscriptionId' => $assinatura->id,
            'subscriptionStatus' => $assinatura->status,
            'planId' => $assinatura->plano_id,
            'planName' => $assinatura->plano_nome,
            'serviceCovered' => false,
            'canUse' => false,
            'unlimited' => false,
            'limit' => null,
            'used' => 0,
            'remaining' => 0,
            'cycleStartsAt' => null,
            'cycleEndsAt' => null,
            'message' => null,
        ];

        if (! $servicoId) {
            return $base;
        }

        $servico = Servico::find($servicoId);
        if (! $servico) {
            return array_merge($base, ['message' => 'Serviço não encontrado.']);
        }

        $item = $assinatura->plano?->itens->first(
            fn (PlanoServico $item) => $this->itemCobreServico($item, $servico),
        );

        if (! $item) {
            return array_merge($base, [
                'message' => "Este serviço não está incluído no {$assinatura->plano_nome}.",
            ]);
        }

        $tz = app(CurrentTenant::class)->timezone();
        $alvo = Carbon::parse($data ?: now($tz)->toDateString(), $tz)->startOfDay();
        $inicioAssinatura = Carbon::parse($assinatura->created_at, $tz)->startOfDay();

        if ($alvo->lt($inicioAssinatura)) {
            return array_merge($base, [
                'serviceCovered' => true,
                'message' => 'O benefício do plano ainda não estava ativo nesta data.',
            ]);
        }

        [$inicio, $fim] = $this->cycleBounds($inicioAssinatura, $alvo, (string) ($assinatura->billing_cycle ?: 'mensal'));
        $usados = Agendamento::where('cliente_id', $cliente->id)
            ->where('assinante', true)
            ->where('forma_pagamento', 'plano')
            ->whereNotIn('status', ['cancelado', 'noshow'])
            ->whereDate('data', '>=', $inicio->toDateString())
            ->whereDate('data', '<', $fim->toDateString())
            ->get(['servico_id', 'servico_nome'])
            ->filter(fn (Agendamento $agendamento) => $this->itemCobreAgendamento($item, $agendamento))
            ->count();

        $limite = $item->quantidade === null ? null : (int) $item->quantidade;
        $ilimitado = $limite === null;
        $restantes = $ilimitado ? null : max(0, $limite - $usados);
        $disponivel = $ilimitado || $restantes > 0;

        return array_merge($base, [
            'serviceCovered' => true,
            'canUse' => $disponivel,
            'unlimited' => $ilimitado,
            'limit' => $limite,
            'used' => $usados,
            'remaining' => $restantes,
            'cycleStartsAt' => $inicio->toDateString(),
            'cycleEndsAt' => $fim->copy()->subDay()->toDateString(),
            'message' => $disponivel
                ? null
                : "Você já utilizou todos os {$limite} usos deste serviço no ciclo atual.",
        ]);
    }

    /** @return array<string, mixed> */
    private function emptyResult(string $message): array
    {
        return [
            'isSubscriber' => false,
            'subscriptionId' => null,
            'subscriptionStatus' => null,
            'planId' => null,
            'planName' => null,
            'serviceCovered' => false,
            'canUse' => false,
            'unlimited' => false,
            'limit' => null,
            'used' => 0,
            'remaining' => 0,
            'cycleStartsAt' => null,
            'cycleEndsAt' => null,
            'message' => $message,
        ];
    }

    /** @return array{Carbon, Carbon} */
    private function cycleBounds(Carbon $inicioAssinatura, Carbon $alvo, string $ciclo): array
    {
        $inicio = $inicioAssinatura->copy();
        $fim = $this->addCycle($inicio, $ciclo);

        while ($alvo->gte($fim)) {
            $inicio = $fim->copy();
            $fim = $this->addCycle($inicio, $ciclo);
        }

        return [$inicio, $fim];
    }

    private function addCycle(Carbon $data, string $ciclo): Carbon
    {
        return match ($ciclo) {
            'trimestral' => $data->copy()->addMonthsNoOverflow(3),
            'anual' => $data->copy()->addYearNoOverflow(),
            default => $data->copy()->addMonthNoOverflow(),
        };
    }

    private function itemCobreAgendamento(PlanoServico $item, Agendamento $agendamento): bool
    {
        if ($item->servico_id && $item->servico_id === $agendamento->servico_id) {
            return true;
        }

        return $this->legacyNameMatch((string) $item->servico_nome, (string) $agendamento->servico_nome);
    }

    private function itemCobreServico(PlanoServico $item, Servico $servico): bool
    {
        if ($item->servico_id && $item->servico_id === $servico->id) {
            return true;
        }

        // Compatibilidade com planos antigos que agrupavam variantes no nome,
        // por exemplo "Corte (Clássico ou Degradê)", usando um único serviço_id.
        return (bool) $servico->cobre_por_assinatura
            && $this->legacyNameMatch((string) $item->servico_nome, (string) $servico->nome);
    }

    private function legacyNameMatch(string $itemNome, string $servicoNome): bool
    {
        $itemNormalizado = $this->normalize($itemNome);
        if (! str_contains($itemNormalizado, ' ou ') && ! str_contains($itemNome, '(')) {
            return false;
        }

        $ignoradas = ['para', 'com', 'sem', 'servico'];
        $palavrasItem = collect(explode(' ', $itemNormalizado))
            ->filter(fn (string $p) => mb_strlen($p) >= 4 && ! in_array($p, $ignoradas, true));
        $palavrasServico = collect(explode(' ', $this->normalize($servicoNome)))
            ->filter(fn (string $p) => mb_strlen($p) >= 4 && ! in_array($p, $ignoradas, true));

        return $palavrasItem->intersect($palavrasServico)->isNotEmpty();
    }

    private function normalize(string $value): string
    {
        return preg_replace('/[^a-z0-9]+/', ' ', strtolower(Str::ascii($value))) ?: '';
    }
}

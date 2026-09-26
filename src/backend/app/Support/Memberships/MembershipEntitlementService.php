<?php

namespace App\Support\Memberships;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\PlanoServico;
use App\Models\Servico;
use App\Support\CurrentTenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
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
            'planName' => $assinatura->plano?->nome,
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
                'message' => "Este serviço não está incluído no {$assinatura->plano?->nome}.",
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

        [$inicio, $fim] = $this->cicloDaData($assinatura, $alvo);
        $usados = $this->usosNoCiclo($assinatura, $inicio, $fim)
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

    /**
     * Uso REAL do ciclo atual, por serviço do plano — é o que as telas mostram
     * (painel, perfil do cliente e "Minha conta"). Mesmas regras do forService.
     *
     * @return array{inicio: string, fim: string, itens: list<array{servicoNome: string, usados: int, limite: int|null}>}|null
     */
    public function resumoDoCiclo(Assinatura $assinatura, ?Carbon $alvo = null): ?array
    {
        $plano = $assinatura->plano;
        if ($plano === null) {
            return null;
        }

        $tz = app(CurrentTenant::class)->timezone();
        $alvo = ($alvo ?? now($tz))->copy()->setTimezone($tz)->startOfDay();
        [$inicio, $fim] = $this->cicloDaData($assinatura, $alvo);
        $agendamentos = $this->usosNoCiclo($assinatura, $inicio, $fim);

        return [
            'inicio' => $inicio->toDateString(),
            'fim' => $fim->copy()->subDay()->toDateString(),
            'itens' => $plano->itens->map(fn (PlanoServico $item) => [
                'servicoNome' => (string) $item->servico_nome,
                'usados' => $agendamentos->filter(fn (Agendamento $a) => $this->itemCobreAgendamento($item, $a))->count(),
                'limite' => $item->quantidade === null ? null : (int) $item->quantidade,
            ])->values()->all(),
        ];
    }

    /**
     * Agendamentos do cliente pagos pelo plano dentro do ciclo. Falta (no-show)
     * CONTA como uso — a vaga foi reservada; só o cancelamento devolve o uso.
     *
     * @return Collection<int, Agendamento>
     */
    private function usosNoCiclo(Assinatura $assinatura, Carbon $inicio, Carbon $fim)
    {
        return Agendamento::where('cliente_id', $assinatura->cliente_id)
            ->where('assinante', true)
            ->where('forma_pagamento', 'plano')
            ->where('status', '!=', 'cancelado')
            ->whereDate('data', '>=', $inicio->toDateString())
            ->whereDate('data', '<', $fim->toDateString())
            ->get(['servico_id', 'servico_nome']);
    }

    /**
     * O ciclo conta a partir do PAGAMENTO: a âncora é a data da última cobrança
     * confirmada (webhook do Asaas). Sem pagamento registrado ainda, usa a data
     * da assinatura. Datas após a âncora caem nos ciclos seguintes (projetados)
     * e datas anteriores, nos ciclos anteriores.
     *
     * @return array{Carbon, Carbon}
     */
    private function cicloDaData(Assinatura $assinatura, Carbon $alvo): array
    {
        $tz = $alvo->getTimezone();
        $ancora = $assinatura->ciclo_pago_em
            ? Carbon::parse($assinatura->ciclo_pago_em->toDateString(), $tz)
            : Carbon::parse($assinatura->created_at, $tz)->startOfDay();
        $ciclo = (string) ($assinatura->billing_cycle ?: 'mensal');

        $inicio = $ancora->copy();
        $fim = $this->addCycle($inicio, $ciclo);

        while ($alvo->gte($fim)) {
            $inicio = $fim->copy();
            $fim = $this->addCycle($inicio, $ciclo);
        }
        while ($alvo->lt($inicio)) {
            $fim = $inicio->copy();
            $inicio = $this->addCycle($inicio, $ciclo, -1);
        }

        return [$inicio, $fim];
    }

    private function addCycle(Carbon $data, string $ciclo, int $sinal = 1): Carbon
    {
        return match ($ciclo) {
            'trimestral' => $data->copy()->addMonthsNoOverflow(3 * $sinal),
            'anual' => $data->copy()->addYearsNoOverflow($sinal),
            default => $data->copy()->addMonthsNoOverflow($sinal),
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

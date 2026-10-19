<?php

namespace App\Support\Relatorios;

use App\Enums\PaymentStatus;
use App\Models\AssinaturaCobranca;
use App\Models\Comanda;
use App\Models\ComandaPagamento;
use App\Models\Payment;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * O dinheiro que entrou na barbearia, de onde veio e quando. É a mesma base do
 * Dashboard e de todos os Relatórios:
 *  - balcão: o que foi registrado ao fechar a comanda (PIX, cartão, dinheiro
 *    ou crédito do cliente);
 *  - site: PIX e cartão pagos na hora de marcar (`payments` confirmados);
 *  - mensalidade: cobranças pagas das assinaturas dos clientes.
 * Estorno entra como valor negativo, no dia em que aconteceu. Os dias são os
 * do fuso da barbearia.
 *
 * Comandas antigas de horários pagos pelo site (de antes de o item guardar o
 * pagamento) tiveram o serviço cobrado de novo na comanda: nelas vale o que a
 * comanda registrou, e o pagamento online daquele horário não entra, para não
 * contar duas vezes.
 */
final class Recebimentos
{
    public const BALCAO = 'balcao';

    public const SITE = 'site';

    public const MENSALIDADE = 'mensalidade';

    private const FORMA_ONLINE = ['pix' => 'pix', 'credit_card' => 'cartao', 'boleto' => 'boleto'];

    /**
     * @return Collection<int, array{dia: string, quando: CarbonImmutable, valor: float, origem: string, forma: string, estorno: bool, clienteId: ?string, comandaId: ?string, barbeiroId: ?string, agendamentoId: ?string, caixaId: ?string, plano: ?string}>
     */
    public static function entre(string $de, string $ate, string $tz): Collection
    {
        $deUtc = CarbonImmutable::parse($de, $tz)->startOfDay()->utc();
        $ateUtc = CarbonImmutable::parse($ate, $tz)->endOfDay()->utc();
        $noPeriodo = fn (?string $quando) => $quando !== null && $quando >= $deUtc->toDateTimeString() && $quando <= $ateUtc->toDateTimeString();
        $linha = function (string $quando, float $valor, string $origem, string $forma, bool $estorno, array $extra) use ($tz): array {
            $local = CarbonImmutable::parse($quando, 'UTC')->setTimezone($tz);

            return [
                'dia' => $local->toDateString(), 'quando' => $local, 'valor' => $estorno ? -$valor : $valor,
                'origem' => $origem, 'forma' => $forma, 'estorno' => $estorno,
                'clienteId' => null, 'comandaId' => null, 'barbeiroId' => null, 'agendamentoId' => null, 'caixaId' => null, 'plano' => null,
                ...$extra,
            ];
        };
        $itens = [];

        ComandaPagamento::query()->toBase()
            ->join('comandas', 'comandas.id', '=', 'comanda_pagamentos.comanda_id')
            ->whereBetween('comanda_pagamentos.created_at', [$deUtc, $ateUtc])
            ->get([
                'comanda_pagamentos.forma', 'comanda_pagamentos.valor', 'comanda_pagamentos.created_at', 'comanda_pagamentos.caixa_id',
                'comanda_pagamentos.comanda_id', 'comandas.cliente_id', 'comandas.barbeiro_id', 'comandas.agendamento_id',
            ])
            ->each(function (object $p) use (&$itens, $linha) {
                $itens[] = $linha((string) $p->created_at, (float) $p->valor, self::BALCAO, (string) $p->forma, false, [
                    'clienteId' => $p->cliente_id, 'comandaId' => $p->comanda_id, 'barbeiroId' => $p->barbeiro_id,
                    'agendamentoId' => $p->agendamento_id, 'caixaId' => $p->caixa_id,
                ]);
            });

        $site = Payment::query()->with('refundOperation.movements')
            ->whereIn('method', array_keys(self::FORMA_ONLINE))
            ->whereIn('status', [PaymentStatus::Paid->value, PaymentStatus::Refunded->value])
            ->whereNotNull('paid_at')
            ->where(fn ($q) => $q->whereBetween('paid_at', [$deUtc, $ateUtc])->orWhereBetween('refunded_at', [$deUtc, $ateUtc])->orWhereHas('refundOperation.movements', fn ($q) => $q->whereBetween('observed_at', [$deUtc, $ateUtc])))
            ->get(['id', 'amount', 'method', 'paid_at', 'refunded_at', 'cliente_id', 'agendamento_id']);
        $legado = self::horariosCobradosNaComanda($site->pluck('agendamento_id')->filter()->unique()->values()->all());
        foreach ($site as $p) {
            if ($p->agendamento_id && isset($legado[$p->agendamento_id])) {
                continue;
            }
            $extra = ['clienteId' => $p->cliente_id, 'agendamentoId' => $p->agendamento_id];
            $forma = self::FORMA_ONLINE[$p->method->value] ?? 'pix';
            if ($noPeriodo($p->paid_at)) {
                $itens[] = $linha($p->paid_at, (float) $p->amount, self::SITE, $forma, false, $extra);
            }
            $operation = $p->refundOperation;
            $baseline = $operation ? (float) $operation->legacy_accounted_amount : (float) $p->amount;
            if ($baseline > 0 && $noPeriodo($p->refunded_at)) {
                $itens[] = $linha($p->refunded_at, $baseline, self::SITE, $forma, true, $extra);
            }
            foreach ($operation?->movements ?? [] as $movement) {
                if ($noPeriodo($movement->observed_at)) {
                    $itens[] = $linha($movement->observed_at, (float) $movement->amount, self::SITE, $forma, true, $extra);
                }
            }
        }

        AssinaturaCobranca::query()->toBase()
            ->whereIn('status', [PaymentStatus::Paid->value, PaymentStatus::Refunded->value])
            ->whereNotNull('paid_at')
            ->where(fn ($q) => $q->whereBetween('paid_at', [$deUtc, $ateUtc])->orWhereBetween('refunded_at', [$deUtc, $ateUtc]))
            ->get(['amount', 'method', 'paid_at', 'refunded_at', 'cliente_id', 'plano_nome'])
            ->each(function (object $c) use (&$itens, $linha, $noPeriodo) {
                $extra = ['clienteId' => $c->cliente_id, 'plano' => $c->plano_nome];
                $forma = self::FORMA_ONLINE[$c->method] ?? 'cartao';
                if ($noPeriodo($c->paid_at)) {
                    $itens[] = $linha($c->paid_at, (float) $c->amount, self::MENSALIDADE, $forma, false, $extra);
                }
                if ($noPeriodo($c->refunded_at)) {
                    $itens[] = $linha($c->refunded_at, (float) $c->amount, self::MENSALIDADE, $forma, true, $extra);
                }
            });

        return collect($itens)->sortBy(fn (array $r) => $r['quando']->getTimestamp())->values();
    }

    /**
     * Vendas do período (base do ticket médio): comandas fechadas, mais os
     * horários pagos pelo site que não passaram por uma comanda.
     */
    public static function vendas(string $de, string $ate, string $tz): int
    {
        $deUtc = CarbonImmutable::parse($de, $tz)->startOfDay()->utc();
        $ateUtc = CarbonImmutable::parse($ate, $tz)->endOfDay()->utc();

        $comandas = Comanda::query()->where('status', 'fechada')->whereBetween('fechada_em', [$deUtc, $ateUtc])->count();
        $horarios = Payment::query()
            ->whereIn('method', array_keys(self::FORMA_ONLINE))
            ->whereIn('status', [PaymentStatus::Paid->value, PaymentStatus::Refunded->value])
            ->whereBetween('paid_at', [$deUtc, $ateUtc])
            ->pluck('agendamento_id');
        $comComanda = Comanda::query()->where('status', 'fechada')
            ->whereIn('agendamento_id', $horarios->filter()->unique()->values())
            ->pluck('agendamento_id')->flip();

        return $comandas + $horarios->filter(fn ($id) => ! $id || ! isset($comComanda[$id]))->count();
    }

    /**
     * Horários pagos pelo site cujo serviço a equipe cobrou de novo numa comanda
     * antiga (fechada, sem item quitado pelo site e com um serviço cobrado).
     *
     * @param  list<string>  $agendamentos
     * @return array<string, true>
     */
    private static function horariosCobradosNaComanda(array $agendamentos): array
    {
        if (! $agendamentos) {
            return [];
        }

        return Comanda::query()
            ->where('status', 'fechada')
            ->whereIn('agendamento_id', $agendamentos)
            ->whereDoesntHave('itens', fn ($q) => $q->whereNotNull('payment_id'))
            ->whereHas('itens', fn ($q) => $q->where('tipo', 'servico')->where('coberto', false))
            ->pluck('agendamento_id')
            ->mapWithKeys(fn ($id) => [$id => true])
            ->all();
    }
}

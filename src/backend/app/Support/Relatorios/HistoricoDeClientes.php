<?php

namespace App\Support\Relatorios;

use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\AssinaturaCobranca;
use App\Models\ComandaPagamento;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Histórico dos clientes para os relatórios: as visitas (atendimentos
 * concluídos) e o que cada cliente gastou, carregados uma vez por pedido.
 * Calcula a situação de cada cliente numa data de referência:
 *
 * - costume: mediana dos intervalos entre as visitas dos últimos 12 meses,
 *   entre 10 e 120 dias. Sem intervalo próprio, vale a mediana da barbearia;
 * - em dia, atrasado (passou do costume), em risco (passou 1,5× o costume),
 *   inativo (mais de 90 dias sem vir) ou perdido (mais de 180 dias);
 * - gasto: pagamentos das comandas do cliente e cobranças pagas da
 *   assinatura (a mesma conta do faturamento do painel).
 *
 * Datas no fuso da barbearia, como "Y-m-d".
 */
class HistoricoDeClientes
{
    /** Quanto do passado é carregado (cobre 12 meses antes do início do período). */
    public const JANELA_DIAS = 730;

    public const COSTUME_MIN = 10;

    public const COSTUME_MAX = 120;

    public const COSTUME_PADRAO = 30;

    public const DIAS_INATIVO = 90;

    public const DIAS_PERDIDO = 180;

    /** @var array<string, list<object>> visitas por cliente, da mais antiga para a mais recente */
    private array $visitas = [];

    /** @var array<string, array{primeira: string, ultima: string, total: int}> histórico inteiro */
    private array $resumo = [];

    /** @var list<array{0: string, 1: string, 2: float}> [cliente_id, data, valor] */
    private array $pagamentos = [];

    private ?int $costumeDaCasa = null;

    public readonly string $inicioJanela;

    public function __construct(public readonly string $referencia, public readonly string $tz)
    {
        $this->inicioJanela = self::somar($referencia, -self::JANELA_DIAS);
        $this->carregar();
    }

    private function carregar(): void
    {
        // Resumo de todo o histórico (primeira e última visita de cada um).
        Agendamento::query()->toBase()
            ->where('status', 'concluido')->whereNotNull('cliente_id')
            ->where('data', '<=', $this->referencia)
            ->groupBy('cliente_id')
            ->selectRaw('cliente_id, min(data) as primeira, max(data) as ultima, count(*) as total')
            ->get()
            ->each(function (object $r) {
                $this->resumo[$r->cliente_id] = ['primeira' => self::dia($r->primeira), 'ultima' => self::dia($r->ultima), 'total' => (int) $r->total];
            });

        Agendamento::query()->toBase()
            ->where('status', 'concluido')->whereNotNull('cliente_id')
            ->whereBetween('data', [$this->inicioJanela, $this->referencia])
            ->orderBy('data')->orderBy('inicio_min')
            ->get(['id', 'cliente_id', 'data', 'inicio_min', 'barbeiro_id', 'servico_id', 'servico_nome', 'servicos_adicionais', 'created_at'])
            ->each(function (object $v) {
                $v->data = self::dia($v->data);
                $this->visitas[$v->cliente_id][] = $v;
            });

        // Gasto: pagamentos das comandas com cliente + cobranças pagas da assinatura.
        $de = CarbonImmutable::parse($this->inicioJanela, $this->tz)->startOfDay()->utc();
        $ate = CarbonImmutable::parse($this->referencia, $this->tz)->endOfDay()->utc();
        ComandaPagamento::query()->toBase()
            ->join('comandas', 'comandas.id', '=', 'comanda_pagamentos.comanda_id')
            ->whereNotNull('comandas.cliente_id')
            ->whereBetween('comanda_pagamentos.created_at', [$de, $ate])
            ->get(['comandas.cliente_id', 'comanda_pagamentos.valor', 'comanda_pagamentos.created_at'])
            ->each(fn (object $p) => $this->pagamentos[] = [$p->cliente_id, $this->diaLocal($p->created_at), (float) $p->valor]);
        AssinaturaCobranca::query()->toBase()
            ->where('status', PaymentStatus::Paid->value)->whereNotNull('cliente_id')->whereNotNull('paid_at')
            ->whereBetween('paid_at', [$de, $ate])
            ->get(['cliente_id', 'amount', 'paid_at'])
            ->each(fn (object $c) => $this->pagamentos[] = [$c->cliente_id, $this->diaLocal($c->paid_at), (float) $c->amount]);
    }

    // ------------------------------------------------------------------ dados

    /** @return array<string, array{primeira: string, ultima: string, total: int}> */
    public function resumo(): array
    {
        return $this->resumo;
    }

    /** @return list<object> visitas do cliente na janela, em ordem */
    public function visitasDe(string $clienteId): array
    {
        return $this->visitas[$clienteId] ?? [];
    }

    /** @return array<string, list<object>> */
    public function todasAsVisitas(): array
    {
        return $this->visitas;
    }

    /** Visitas na janela entre duas datas (inclusive), de todos os clientes. */
    public function visitasEntre(string $de, string $ate): Collection
    {
        $lista = [];
        foreach ($this->visitas as $doCliente) {
            foreach ($doCliente as $v) {
                if ($v->data >= $de && $v->data <= $ate) {
                    $lista[] = $v;
                }
            }
        }

        return collect($lista);
    }

    /** @return array<string, float> gasto de cada cliente entre duas datas */
    public function gastoEntre(string $de, string $ate): array
    {
        $soma = [];
        foreach ($this->pagamentos as [$cliente, $dia, $valor]) {
            if ($dia >= $de && $dia <= $ate) {
                $soma[$cliente] = ($soma[$cliente] ?? 0) + $valor;
            }
        }

        return $soma;
    }

    // ---------------------------------------------------------------- situação

    /** Mediana dos intervalos de todos os clientes nos 12 meses até a referência. */
    public function costumeDaCasa(): int
    {
        if ($this->costumeDaCasa !== null) {
            return $this->costumeDaCasa;
        }
        $desde = self::somar($this->referencia, -365);
        $intervalos = [];
        foreach ($this->visitas as $doCliente) {
            array_push($intervalos, ...$this->intervalos($doCliente, $desde, $this->referencia));
        }

        return $this->costumeDaCasa = $intervalos ? self::limitarCostume((int) round(self::mediana($intervalos))) : self::COSTUME_PADRAO;
    }

    /**
     * Situação de cada cliente que já veio até a data `$em`.
     *
     * @return array<string, array{primeira: string, ultima: string, dias: int, visitas12: int, costume: int, costumeProprio: bool, status: string, gasto12: float}>
     */
    public function situacaoEm(string $em): array
    {
        $desde = self::somar($em, -365);
        $gasto12 = $this->gastoEntre(self::somar($desde, 1), $em);
        $casa = $this->costumeDaCasa();
        $situacao = [];

        foreach ($this->resumo as $id => $r) {
            if ($r['primeira'] > $em) {
                continue; // ainda não era cliente nessa data
            }
            $doCliente = array_values(array_filter($this->visitas[$id] ?? [], fn ($v) => $v->data <= $em));
            // Sem visita na janela até `$em`: a última foi antes da janela (há muito tempo).
            $ultima = $doCliente ? end($doCliente)->data : ($r['ultima'] <= $em ? $r['ultima'] : $this->inicioJanela);
            $dias = self::entre($ultima, $em);
            $visitas12 = count(array_filter($doCliente, fn ($v) => $v->data > $desde));
            $intervalos = $this->intervalos($doCliente, $desde, $em);
            $costume = $intervalos ? self::limitarCostume((int) round(self::mediana($intervalos))) : $casa;

            $situacao[$id] = [
                'primeira' => $r['primeira'],
                'ultima' => $ultima,
                'dias' => $dias,
                'visitas12' => $visitas12,
                'costume' => $costume,
                'costumeProprio' => (bool) $intervalos,
                'status' => self::status($dias, $costume),
                'gasto12' => round($gasto12[$id] ?? 0, 2),
            ];
        }

        return $situacao;
    }

    public static function status(int $dias, int $costume): string
    {
        return match (true) {
            $dias > self::DIAS_PERDIDO => 'perdido',
            $dias > self::DIAS_INATIVO => 'inativo',
            $dias > 1.5 * $costume => 'em_risco',
            $dias > $costume => 'atrasado',
            default => 'em_dia',
        };
    }

    /** Valor mais frequente (empate: o que apareceu por último). */
    public static function maisFrequente(array $valores): ?string
    {
        $valores = array_values(array_filter($valores, fn ($v) => $v !== null && $v !== ''));
        if (! $valores) {
            return null;
        }
        $contagem = [];
        foreach ($valores as $i => $v) {
            $contagem[$v] = [($contagem[$v][0] ?? 0) + 1, $i];
        }
        uasort($contagem, fn ($a, $b) => [$b[0], $b[1]] <=> [$a[0], $a[1]]);

        return (string) array_key_first($contagem);
    }

    // --------------------------------------------------------------- utilidades

    /** @return list<int> intervalos (dias) entre visitas consecutivas dentro do período */
    private function intervalos(array $visitas, string $desde, string $ate): array
    {
        $datas = array_values(array_unique(array_map(fn ($v) => $v->data, array_filter($visitas, fn ($v) => $v->data > $desde && $v->data <= $ate))));
        $intervalos = [];
        for ($i = 1; $i < count($datas); $i++) {
            $intervalos[] = self::entre($datas[$i - 1], $datas[$i]);
        }

        return $intervalos;
    }

    private static function limitarCostume(int $dias): int
    {
        return max(self::COSTUME_MIN, min(self::COSTUME_MAX, $dias));
    }

    public static function mediana(array $valores): float
    {
        if (! $valores) {
            return 0.0;
        }
        sort($valores);
        $n = count($valores);
        $meio = intdiv($n, 2);

        return $n % 2 ? (float) $valores[$meio] : ($valores[$meio - 1] + $valores[$meio]) / 2;
    }

    /** Dias de `$de` até `$ate` (datas "Y-m-d"). */
    public static function entre(string $de, string $ate): int
    {
        return (int) round((strtotime($ate.' 00:00:00 UTC') - strtotime($de.' 00:00:00 UTC')) / 86400);
    }

    public static function somar(string $dia, int $dias): string
    {
        return gmdate('Y-m-d', strtotime($dia.' 00:00:00 UTC') + $dias * 86400);
    }

    /** "2026-10-11" a partir do que o banco devolve (date ou datetime). */
    public static function dia(mixed $valor): string
    {
        return substr((string) $valor, 0, 10);
    }

    private function diaLocal(mixed $instante): string
    {
        return CarbonImmutable::parse((string) $instante, 'UTC')->setTimezone($this->tz)->toDateString();
    }
}

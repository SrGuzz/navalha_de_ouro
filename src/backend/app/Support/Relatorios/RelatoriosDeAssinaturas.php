<?php

namespace App\Support\Relatorios;

use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Plano;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Relatórios › Assinaturas: o dinheiro dos planos. Receita recorrente e o
 * movimento de entradas e saídas, as cobranças (atrasadas e a vencer), se cada
 * plano se paga e quanto tempo os assinantes ficam. Quem usa pouco o plano fica
 * em Relatórios › Clientes › Assinantes.
 *
 * Mensalidade de um plano trimestral ou anual = valor do ciclo ÷ meses. A troca
 * de plano de um assinante não fica registrada: vale o plano atual dele.
 */
class RelatoriosDeAssinaturas extends RelatorioDoPainel
{
    /** @var Collection<int, Assinatura>|null */
    private ?Collection $todas = null;

    public static function relatorios(): array
    {
        return ['recorrente', 'cobrancas', 'rentabilidade', 'permanencia'];
    }

    protected function calcular(string $relatorio): array
    {
        return match ($relatorio) {
            'recorrente' => $this->recorrente(),
            'cobrancas' => $this->cobrancas(),
            'rentabilidade' => $this->rentabilidade(),
            'permanencia' => $this->permanencia(),
        };
    }

    /** @return Collection<int, Assinatura> */
    private function todas(): Collection
    {
        return $this->todas ??= Assinatura::query()->with(['plano' => fn ($q) => $q->withTrashed(), 'cliente:id,nome,telefone'])->get();
    }

    private function ciclo(Assinatura $a): string
    {
        return (string) ($a->billing_cycle ?: $a->plano?->ciclo ?: 'mensal');
    }

    /** Valor de cada cobrança do ciclo. */
    private function valorDoCiclo(Assinatura $a): float
    {
        return (float) ($a->contracted_price ?? $a->plano?->preco_mensal ?? 0);
    }

    private function mensal(Assinatura $a): float
    {
        return match ($this->ciclo($a)) {
            'trimestral' => $this->valorDoCiclo($a) / 3,
            'anual' => $this->valorDoCiclo($a) / 12,
            default => $this->valorDoCiclo($a),
        };
    }

    private function entrouEm(Assinatura $a): ?string
    {
        return $a->created_at ? $a->created_at->copy()->setTimezone($this->tz)->toDateString() : null;
    }

    private function saiuEm(Assinatura $a): ?string
    {
        $quando = $a->canceled_at ?? ($a->status === 'cancelado' ? $a->updated_at : null);

        return $quando ? $quando->copy()->setTimezone($this->tz)->toDateString() : null;
    }

    /** Assinava no fim do dia `$dia`? Hoje (ou depois) vale o status atual. */
    private function ativaEm(Assinatura $a, string $dia): bool
    {
        if ($dia >= $this->hoje) {
            return $a->status === 'ativo';
        }
        $entrou = $this->entrouEm($a);
        $saiu = $this->saiuEm($a);

        return $entrou !== null && $entrou <= $dia && ($saiu === null || $saiu > $dia);
    }

    /**
     * MRR e assinantes ativos agora (o MRR da aba Recorrente): mensalidade de
     * cada assinatura ativa, trimestral e anual divididas pelos meses.
     *
     * @return array{mrr: float, ativas: int}
     */
    public function mrrAtual(): array
    {
        $ativas = $this->todas()->where('status', 'ativo');

        return ['mrr' => (float) $ativas->sum(fn ($a) => $this->mensal($a)), 'ativas' => $ativas->count()];
    }

    // ============================================================= recorrente

    private function recorrente(): array
    {
        $todas = $this->todas();
        $ativas = $todas->where('status', 'ativo');
        $noPeriodo = fn (?string $dia) => $dia !== null && $dia >= $this->de && $dia <= $this->referencia;
        $novas = $todas->filter(fn ($a) => $noPeriodo($this->entrouEm($a)));
        $canceladas = $todas->filter(fn ($a) => $noPeriodo($this->saiuEm($a)));
        $vespera = HistoricoDeClientes::somar($this->de, -1);
        $noInicio = $todas->filter(fn ($a) => $this->ativaEm($a, $vespera))->count();
        [, $antAte] = $this->anterior();
        $mrrAnterior = $todas->filter(fn ($a) => $this->ativaEm($a, $antAte))->sum(fn ($a) => $this->mensal($a));

        $planos = Plano::withTrashed()->orderBy('nome')->get();
        $porPlano = $planos->map(function (Plano $p) use ($todas, $ativas, $novas, $canceladas) {
            $deste = $ativas->where('plano_id', $p->id);

            return [
                'id' => $p->id,
                'nome' => $p->nome,
                'ativo' => (bool) $p->ativo && ! $p->trashed(),
                'ciclo' => $p->ciclo ?: 'mensal',
                'preco' => self::r2((float) $p->preco_mensal),
                'assinantes' => $deste->count(),
                'receita' => self::r2($deste->sum(fn ($a) => $this->mensal($a))),
                'novas' => $novas->where('plano_id', $p->id)->count(),
                'canceladas' => $canceladas->where('plano_id', $p->id)->count(),
                'existe' => $todas->where('plano_id', $p->id)->isNotEmpty(),
            ];
        })->filter(fn ($p) => $p['existe'] || $p['ativo'])->map(fn ($p) => array_diff_key($p, ['existe' => 1]))->values();

        $meses = array_map(function ($m) use ($todas, $planos) {
            $porPlano = [];
            foreach ($planos as $p) {
                $porPlano[$p->id] = self::r2($todas->where('plano_id', $p->id)->filter(fn ($a) => $this->ativaEm($a, $m['ate']))->sum(fn ($a) => $this->mensal($a)));
            }

            return [
                'mes' => $m['mes'],
                'porPlano' => $porPlano,
                'entraram' => $todas->filter(fn ($a) => ($d = $this->entrouEm($a)) !== null && $d >= $m['de'] && $d <= $m['ate'])->count(),
                'sairam' => $todas->filter(fn ($a) => ($d = $this->saiuEm($a)) !== null && $d >= $m['de'] && $d <= $m['ate'])->count(),
                'fim' => $todas->filter(fn ($a) => $this->ativaEm($a, $m['ate']))->count(),
            ];
        }, $this->meses());

        $mrr = $this->mrrAtual()['mrr'];

        return [
            'kpis' => [
                'mrr' => self::r2($mrr),
                'mrrAnterior' => self::r2($mrrAnterior),
                'ativos' => $ativas->count(),
                'inadimplentes' => $todas->where('status', 'inadimplente')->count(),
                'novas' => $novas->count(),
                'canceladas' => $canceladas->count(),
                'ativosNoInicio' => $noInicio,
                'cancelamento' => self::pct($canceladas->count(), $noInicio),
                'mensalidadeMedia' => $ativas->count() ? self::r2($mrr / $ativas->count()) : null,
            ],
            'planos' => $porPlano->all(),
            'meses' => $meses,
        ];
    }

    // ============================================================== cobrancas

    private function cobrancas(): array
    {
        $cobrancas = AssinaturaCobranca::query()->get();
        $pagasNoPeriodo = $cobrancas->filter(fn ($c) => $c->paid_at && $this->diaLocal($c->paid_at) >= $this->de && $this->diaLocal($c->paid_at) <= $this->referencia);
        $venceram = $cobrancas->filter(fn ($c) => $c->due_date && ($d = HistoricoDeClientes::dia($c->due_date)) >= $this->de && $d <= $this->referencia
            && in_array($c->status, [PaymentStatus::Paid, PaymentStatus::Pending, PaymentStatus::Failed, PaymentStatus::Expired], true));
        $emDia = $venceram->filter(fn ($c) => $c->status === PaymentStatus::Paid && $c->paid_at && $this->diaLocal($c->paid_at) <= HistoricoDeClientes::dia($c->due_date));

        // Em atraso: vencidas e não pagas, por assinatura (a mais antiga define há quanto tempo).
        $assinaturas = $this->todas()->keyBy('id');
        $atrasadas = $cobrancas->filter(fn ($c) => in_array($c->status, [PaymentStatus::Pending, PaymentStatus::Failed, PaymentStatus::Expired], true)
            && $c->due_date && HistoricoDeClientes::dia($c->due_date) < $this->hoje)
            ->groupBy('assinatura_id')
            ->map(function (Collection $l, $id) use ($assinaturas) {
                $a = $assinaturas->get($id);
                $primeira = $l->sortBy(fn ($c) => HistoricoDeClientes::dia($c->due_date))->first();

                return [
                    'assinaturaId' => $id,
                    'clienteId' => $a?->cliente_id ?? $primeira->cliente_id,
                    'nome' => $a?->cliente?->nome ?? '—',
                    'telefone' => $a?->cliente?->telefone,
                    'plano' => $a?->plano?->nome ?? $primeira->plano_nome ?? 'Plano',
                    'valor' => self::r2((float) $l->sum('amount')),
                    'cobrancas' => $l->count(),
                    'vencimento' => HistoricoDeClientes::dia($primeira->due_date),
                    'dias' => HistoricoDeClientes::entre(HistoricoDeClientes::dia($primeira->due_date), $this->hoje),
                    'situacao' => $l->contains(fn ($c) => $c->status === PaymentStatus::Failed) ? 'recusada' : 'aguardando',
                ];
            });
        foreach ($this->todas()->where('status', 'inadimplente') as $a) {
            if (! $atrasadas->has($a->id)) {
                $atrasadas->put($a->id, [
                    'assinaturaId' => $a->id, 'clienteId' => $a->cliente_id, 'nome' => $a->cliente?->nome ?? '—', 'telefone' => $a->cliente?->telefone,
                    'plano' => $a->plano?->nome ?? 'Plano', 'valor' => null, 'cobrancas' => 0, 'vencimento' => null, 'dias' => null, 'situacao' => 'inadimplente',
                ]);
            }
        }
        $atrasadas = $atrasadas->sortByDesc(fn ($x) => $x['dias'] ?? -1)->values();

        // A vencer nas próximas 4 semanas, pela próxima cobrança das assinaturas ativas.
        $fim = HistoricoDeClientes::somar($this->hoje, 27);
        $semanas = [];
        for ($i = 0; $i < 4; $i++) {
            $de = HistoricoDeClientes::somar($this->hoje, $i * 7);
            $semanas[$i] = ['de' => $de, 'ate' => HistoricoDeClientes::somar($de, 6), 'quantidade' => 0, 'valor' => 0.0];
        }
        foreach ($this->todas()->where('status', 'ativo') as $a) {
            $prox = $a->next_due_date ? HistoricoDeClientes::dia($a->next_due_date) : null;
            if ($prox === null || $prox < $this->hoje || $prox > $fim) {
                continue;
            }
            $i = intdiv(HistoricoDeClientes::entre($this->hoje, $prox), 7);
            $semanas[$i]['quantidade']++;
            $semanas[$i]['valor'] += $this->valorDoCiclo($a);
        }

        return [
            'kpis' => [
                'pagas' => ['quantidade' => $pagasNoPeriodo->count(), 'valor' => self::r2((float) $pagasNoPeriodo->sum('amount'))],
                'emDia' => self::pct($emDia->count(), $venceram->count()),
                'venceram' => $venceram->count(),
                'atrasadas' => ['quantidade' => $atrasadas->count(), 'valor' => self::r2((float) $atrasadas->sum('valor'))],
                'recusadas' => $atrasadas->where('situacao', 'recusada')->count(),
                'aReceber' => ['quantidade' => array_sum(array_column($semanas, 'quantidade')), 'valor' => self::r2(array_sum(array_column($semanas, 'valor')))],
            ],
            'atrasadas' => $atrasadas->all(),
            'semanas' => array_map(fn ($s) => [...$s, 'valor' => self::r2($s['valor'])], $semanas),
        ];
    }

    // ========================================================== rentabilidade

    private function rentabilidade(): array
    {
        $ativas = $this->todas()->where('status', 'ativo');
        $porCliente = $ativas->keyBy('cliente_id');
        $usos = Agendamento::query()->where('assinante', true)->where('forma_pagamento', 'plano')
            ->whereIn('status', ['concluido', 'noshow'])->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])
            ->whereIn('cliente_id', $porCliente->keys())->get(['cliente_id', 'servico_id', 'servicos_adicionais', 'status']);

        $porAssinante = [];
        foreach ($usos as $u) {
            // Principal e os extras que o plano cobriu na reserva (cada um é um uso).
            $cobertos = [
                ['servicoId' => $u->servico_id, 'preco' => null],
                ...array_filter($u->adicionais(), fn ($e) => ($e['plano'] ?? false) === true),
            ];
            foreach ($cobertos as $c) {
                $s = $this->servicos()->get($c['servicoId'] ?? '');
                $preco = (float) ($c['preco'] ?? $s?->preco ?? 0);
                $l = &$porAssinante[$u->cliente_id];
                $l['usos'] = ($l['usos'] ?? 0) + 1;
                $l['usado'] = ($l['usado'] ?? 0) + $preco;
                // Falta conta como uso do plano, mas não gera comissão.
                $l['comissao'] = ($l['comissao'] ?? 0) + ($u->status === 'concluido' ? $preco * (float) ($s?->comissao_pct ?? 0) / 100 : 0);
                unset($l);
            }
        }

        $planos = $ativas->groupBy('plano_id')->map(function (Collection $deste) use ($porAssinante) {
            $p = $deste->first()->plano;
            $n = $deste->count();
            $mensal = $deste->sum(fn ($a) => $this->mensal($a));
            $soma = fn (string $campo) => $deste->sum(fn ($a) => $porAssinante[$a->cliente_id][$campo] ?? 0);

            return [
                'id' => $p?->id,
                'nome' => $p?->nome ?? 'Plano',
                'assinantes' => $n,
                'mensalidade' => self::r2($mensal / $n),
                'usos' => round($soma('usos') / $n, 1),
                'usado' => self::r2($soma('usado') / $n),
                'comissao' => self::r2($soma('comissao') / $n),
                'sobra' => self::r2(($mensal - $soma('comissao')) / $n),
            ];
        })->sortByDesc('assinantes')->values();

        $acima = $ativas->map(fn ($a) => [
            'assinaturaId' => $a->id,
            'clienteId' => $a->cliente_id,
            'nome' => $a->cliente?->nome ?? '—',
            'plano' => $a->plano?->nome ?? 'Plano',
            'paga' => self::r2($this->mensal($a)),
            'usou' => self::r2($porAssinante[$a->cliente_id]['usado'] ?? 0),
            'usos' => $porAssinante[$a->cliente_id]['usos'] ?? 0,
        ])->filter(fn ($x) => $x['usou'] > $x['paga'])->sortByDesc(fn ($x) => $x['usou'] - $x['paga'])->values();

        $mensal = $ativas->sum(fn ($a) => $this->mensal($a));
        $comissao = array_sum(array_column($porAssinante, 'comissao'));

        return [
            'kpis' => [
                'assinantes' => $ativas->count(),
                'sobraMedia' => $ativas->count() ? self::r2(($mensal - $comissao) / $ativas->count()) : null,
                'acima' => $acima->count(),
                'usado' => self::r2(array_sum(array_column($porAssinante, 'usado'))),
                'mensalidades' => self::r2($mensal),
            ],
            'planos' => $planos->all(),
            'acima' => $acima->take(30)->all(),
        ];
    }

    // ============================================================ permanencia

    private function permanencia(): array
    {
        $todas = $this->todas()->filter(fn ($a) => $a->created_at);
        $hoje = CarbonImmutable::parse($this->hoje);

        $coortes = [];
        foreach ($this->meses() as $m) {
            $entraram = $todas->filter(fn ($a) => ($d = $this->entrouEm($a)) >= $m['de'] && $d <= CarbonImmutable::parse($m['de'])->endOfMonth()->toDateString());
            $continuam = [];
            for ($k = 1; $k <= 5; $k++) {
                $marco = CarbonImmutable::parse($m['de'])->addMonthsNoOverflow($k)->endOfMonth();
                if ($marco->greaterThan($hoje->endOfMonth()) || $entraram->isEmpty()) {
                    $continuam[] = null;

                    continue;
                }
                $dia = min($marco->toDateString(), $this->hoje);
                $continuam[] = self::pct($entraram->filter(fn ($a) => $this->ativaEm($a, $dia))->count(), $entraram->count());
            }
            $coortes[] = ['mes' => $m['mes'], 'novos' => $entraram->count(), 'continuam' => $continuam];
        }

        $continuamApos = function (int $meses) use ($todas, $hoje) {
            $elegiveis = $todas->filter(fn ($a) => CarbonImmutable::parse($this->entrouEm($a))->addMonthsNoOverflow($meses)->lessThanOrEqualTo($hoje));

            return self::pct($elegiveis->filter(fn ($a) => $this->ativaEm($a, CarbonImmutable::parse($this->entrouEm($a))->addMonthsNoOverflow($meses)->toDateString()))->count(), $elegiveis->count());
        };

        // Valor por assinante: o que já pagou (menos estornos), entre quem pagou ao menos uma vez.
        $pagos = AssinaturaCobranca::query()->whereIn('status', [PaymentStatus::Paid->value, PaymentStatus::Refunded->value])->whereNotNull('paid_at')
            ->get(['assinatura_id', 'amount', 'status'])
            ->groupBy('assinatura_id')->map(fn ($l) => (float) $l->where('status', PaymentStatus::Paid)->sum('amount'));
        $permanencias = $todas->map(fn ($a) => $a->created_at->diffInDays($a->canceled_at ?? now(), true) / 30.44)->all();

        return [
            'kpis' => [
                'permanenciaMeses' => $permanencias ? round(array_sum($permanencias) / count($permanencias), 1) : null,
                'continuam3' => $continuamApos(3),
                'continuam6' => $continuamApos(6),
                'valorPorAssinante' => $pagos->count() ? self::r2($pagos->avg()) : null,
                'assinaturas' => $todas->count(),
            ],
            'coortes' => $coortes,
        ];
    }
}

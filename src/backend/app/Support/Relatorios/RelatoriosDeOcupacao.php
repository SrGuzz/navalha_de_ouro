<?php

namespace App\Support\Relatorios;

use App\Models\Agendamento;
use App\Models\ListaEspera;
use App\Models\ScheduleException;
use App\Support\Tenant\Comissoes;
use Carbon\CarbonImmutable;

/**
 * Relatórios › Ocupação: quanto da agenda foi vendido (em horas), em que dias e
 * horas ela lota, o que está livre nos próximos dias, com quanta antecedência os
 * clientes marcam e quanto se perdeu com faltas, cancelamentos e folgas.
 * A capacidade vem de Capacidade (expediente ∩ escala − intervalo − folgas).
 */
class RelatoriosDeOcupacao extends RelatorioDoPainel
{
    private ?Capacidade $capacidade = null;

    public static function relatorios(): array
    {
        return ['taxa', 'mapa', 'proximos', 'antecedencia', 'perdas'];
    }

    protected function calcular(string $relatorio): array
    {
        return match ($relatorio) {
            'taxa' => $this->taxa(),
            'mapa' => $this->mapa(),
            'proximos' => $this->proximos(),
            'antecedencia' => $this->antecedencia(),
            'perdas' => $this->perdas(),
        };
    }

    private function cap(): Capacidade
    {
        return $this->capacidade ??= new Capacidade($this->tenant);
    }

    /**
     * Minutos disponíveis e vendidos por profissional e dia.
     *
     * @return array<string, array<string, array{0: int, 1: int}>> [dia][barbeiroId] => [disponível, vendido]
     */
    private function usoPorDia(string $de, string $ate): array
    {
        $janelas = $this->cap()->janelas($de, $ate);
        $ocupados = $this->cap()->ocupados($de, $ate);
        $uso = [];
        foreach ($janelas as $dia => $porBarbeiro) {
            foreach ($porBarbeiro as $b => $j) {
                $uso[$dia][$b] = [Capacidade::minutos($j), Capacidade::emComum($j, $ocupados[$dia][$b] ?? [])];
            }
        }

        return $uso;
    }

    /**
     * Minutos disponíveis e vendidos no período (até hoje), a base da taxa.
     *
     * @return array{disponivel: int, vendido: int}
     */
    public function minutos(): array
    {
        [$disp, $vend] = self::somarUso($this->usoPorDia($this->de, $this->referencia));

        return ['disponivel' => $disp, 'vendido' => $vend];
    }

    /**
     * @param  array<string, array<string, array{0: int, 1: int}>>  $uso
     * @return array{0: int, 1: int} [disponível, vendido], de todos ou de um profissional
     */
    private static function somarUso(array $uso, ?string $barbeiro = null): array
    {
        $disp = 0;
        $vend = 0;
        foreach ($uso as $porBarbeiro) {
            foreach ($porBarbeiro as $b => [$d, $v]) {
                if ($barbeiro === null || $barbeiro === $b) {
                    $disp += $d;
                    $vend += $v;
                }
            }
        }

        return [$disp, $vend];
    }

    /** Receita média por hora atendida: valor dos serviços concluídos ÷ horas deles. */
    private function receitaPorHora(): ?float
    {
        $concluidos = Agendamento::query()->where('status', 'concluido')->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])->get();
        $minutos = $concluidos->sum('duracao_min');
        $valor = $concluidos->sum(fn (Agendamento $a) => Comissoes::valorEComissao($a, $this->servicos())[0]);

        return $minutos > 0 ? self::r2($valor / ($minutos / 60)) : null;
    }

    // =================================================================== taxa

    private function taxa(): array
    {
        $uso = $this->usoPorDia($this->de, $this->referencia);
        [$antDe, $antAte] = $this->anterior();
        $usoAnterior = $this->usoPorDia($antDe, $antAte);
        $somar = fn (array $uso, ?string $barbeiro = null): array => self::somarUso($uso, $barbeiro);

        [$disp, $vend] = $somar($uso);
        [$dispAnt, $vendAnt] = $somar($usoAnterior);
        $porProfissional = array_map(function ($b) use ($somar, $uso) {
            [$d, $v] = $somar($uso, $b->id);

            return ['id' => $b->id, 'nome' => $b->nome, 'disponivel' => $d, 'vendido' => $v, 'pct' => self::pct($v, $d)];
        }, $this->cap()->profissionais());

        $semanas = [];
        foreach ($uso as $dia => $porBarbeiro) {
            $d = CarbonImmutable::parse($dia);
            $ini = max($this->de, $d->startOfWeek(CarbonImmutable::MONDAY)->toDateString());
            $semanas[$ini] ??= ['de' => $ini, 'ate' => min($this->referencia, $d->endOfWeek(CarbonImmutable::SUNDAY)->toDateString()), 'disponivel' => 0, 'vendido' => 0];
            foreach ($porBarbeiro as [$dd, $vv]) {
                $semanas[$ini]['disponivel'] += $dd;
                $semanas[$ini]['vendido'] += $vv;
            }
        }
        ksort($semanas);

        return [
            'kpis' => [
                'pct' => self::pct($vend, $disp),
                'pctAnterior' => self::pct($vendAnt, $dispAnt),
                'disponivel' => $disp,
                'vendido' => $vend,
                'receitaPorHora' => $this->receitaPorHora(),
            ],
            'porProfissional' => $porProfissional,
            'semanas' => array_values(array_map(fn ($s) => [...$s, 'pct' => self::pct($s['vendido'], $s['disponivel'])], $semanas)),
        ];
    }

    // =================================================================== mapa

    private function mapa(): array
    {
        $janelas = $this->cap()->janelas($this->de, $this->referencia);
        $ocupados = $this->cap()->ocupados($this->de, $this->referencia);
        $celulas = [];
        foreach ($janelas as $dia => $porBarbeiro) {
            $semana = CarbonImmutable::parse($dia)->dayOfWeek;
            foreach ($porBarbeiro as $b => $j) {
                $ocup = Capacidade::emComumLista($j, $ocupados[$dia][$b] ?? []);
                for ($h = intdiv($j[0][0], 60); $h * 60 < end($j)[1]; $h++) {
                    $hora = [[$h * 60, $h * 60 + 60]];
                    $disp = Capacidade::emComum($j, $hora);
                    if ($disp === 0) {
                        continue;
                    }
                    $chave = "{$b}|{$semana}|{$h}";
                    $celulas[$chave] ??= ['barbeiroId' => $b, 'semana' => $semana, 'hora' => $h, 'disponivel' => 0, 'vendido' => 0];
                    $celulas[$chave]['disponivel'] += $disp;
                    $celulas[$chave]['vendido'] += Capacidade::emComum($ocup, $hora);
                }
            }
        }
        $espera = ListaEspera::query()->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])->get(['data'])
            ->countBy(fn ($p) => CarbonImmutable::parse(HistoricoDeClientes::dia($p->data))->dayOfWeek);

        return [
            'profissionais' => array_map(fn ($b) => ['id' => $b->id, 'nome' => $b->nome], $this->cap()->profissionais()),
            'celulas' => array_values($celulas),
            'esperaPorSemana' => (object) $espera->all(),
        ];
    }

    // =============================================================== proximos

    private function proximos(): array
    {
        $fim = HistoricoDeClientes::somar($this->hoje, 6);
        $janelas = $this->cap()->janelas($this->hoje, $fim);
        $ocupados = $this->cap()->ocupados($this->hoje, $fim, ['cancelado']);
        $duracao = $this->duracaoMaisComum();
        $agora = CarbonImmutable::now($this->tz);
        $aPartirDe = $agora->hour * 60 + $agora->minute + (int) ($this->tenant->min_advance_minutes ?? 0);
        $passo = max(5, (int) ($this->tenant->slot_minutes ?: 30));
        $espera = ListaEspera::query()->whereIn('status', ListaEspera::ATIVOS)->whereBetween('data', [$this->hoje, HistoricoDeClientes::fimDoDia($fim)])->get(['data'])
            ->countBy(fn ($p) => HistoricoDeClientes::dia($p->data));
        $nomes = $this->barbeiros();

        $dias = [];
        $hoje = [];
        for ($d = CarbonImmutable::parse($this->hoje); $d->toDateString() <= $fim; $d = $d->addDay()) {
            $dia = $d->toDateString();
            if (! isset($janelas[$dia])) {
                continue;
            }
            $porProfissional = [];
            foreach ($janelas[$dia] as $b => $j) {
                $livres = Capacidade::subtrair($j, $ocupados[$dia][$b] ?? []);
                if ($dia === $this->hoje) {
                    $livres = Capacidade::subtrair($livres, [[0, $aPartirDe]]);
                }
                $qtd = 0;
                foreach ($livres as [$ini, $f]) {
                    // Primeiro horário no passo da agenda, depois um a cada serviço.
                    for ($t = (int) (ceil($ini / $passo) * $passo); $t + $duracao <= $f; $t += $duracao) {
                        $qtd++;
                        if ($dia === $this->hoje) {
                            $hoje[] = ['inicioMin' => $t, 'barbeiroId' => $b, 'nome' => $nomes[$b] ?? '—'];
                        }
                    }
                }
                $porProfissional[] = ['id' => $b, 'livres' => $qtd];
            }
            $dias[] = ['dia' => $dia, 'livres' => array_sum(array_column($porProfissional, 'livres')), 'porProfissional' => $porProfissional, 'espera' => $espera[$dia] ?? 0];
        }
        usort($hoje, fn ($a, $b) => $a['inicioMin'] <=> $b['inicioMin']);

        $recentes = Agendamento::query()->where('status', 'concluido')->whereBetween('data', [HistoricoDeClientes::somar($this->hoje, -90), HistoricoDeClientes::fimDoDia($this->hoje)])->get();
        $valorMedio = $recentes->count() ? $recentes->avg(fn (Agendamento $a) => Comissoes::valorEComissao($a, $this->servicos())[0]) : null;

        return [
            'duracao' => $duracao,
            'valorMedio' => $valorMedio !== null ? self::r2($valorMedio) : null,
            'profissionais' => array_map(fn ($b) => ['id' => $b->id, 'nome' => $b->nome], $this->cap()->profissionais()),
            'dias' => $dias,
            'hoje' => array_slice($hoje, 0, 24),
            'hojeTotal' => count($hoje),
        ];
    }

    /** Duração do serviço mais pedido nos últimos 90 dias (o tamanho do horário livre). */
    private function duracaoMaisComum(): int
    {
        $moda = Agendamento::query()->toBase()->where('status', 'concluido')
            ->whereBetween('data', [HistoricoDeClientes::somar($this->hoje, -90), HistoricoDeClientes::fimDoDia($this->hoje)])
            ->pluck('duracao_min')->countBy()->sortDesc()->keys()->first();

        return max(10, (int) ($moda ?: ($this->tenant->slot_minutes ?: 30)));
    }

    // =========================================================== antecedencia

    private function antecedencia(): array
    {
        $agendamentos = Agendamento::query()->toBase()->whereNotIn('status', ['cancelado', 'bloqueio'])->whereNotNull('created_at')
            ->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->referencia)])->get(['data', 'inicio_min', 'duracao_min', 'created_at']);
        $faixas = ['mesmo_dia' => 0, '1' => 0, '2_3' => 0, '4_7' => 0, '8_mais' => 0];
        $dias = [];
        $porSemana = [];
        foreach ($agendamentos as $a) {
            $dia = HistoricoDeClientes::dia($a->data);
            $inicio = CarbonImmutable::parse($dia, $this->tz)->addMinutes((int) $a->inicio_min);
            $marcado = CarbonImmutable::parse($a->created_at, 'UTC')->setTimezone($this->tz);
            $antes = max(0, HistoricoDeClientes::entre($marcado->toDateString(), $dia));
            $dias[] = max(0, $marcado->diffInMinutes($inicio, false)) / 1440;
            $faixas[match (true) {
                $antes === 0 => 'mesmo_dia',
                $antes === 1 => '1',
                $antes <= 3 => '2_3',
                $antes <= 7 => '4_7',
                default => '8_mais',
            }]++;
            $semana = $inicio->dayOfWeek;
            foreach ([7, 3, 1, 0] as $k) {
                $porSemana[$semana][$k] = ($porSemana[$semana][$k] ?? 0) + ($antes >= $k ? (int) $a->duracao_min : 0);
            }
        }

        // Quanto da capacidade de cada dia da semana já estava vendido 7, 3 e 1 dia antes, e no fim.
        $disponivel = [];
        foreach ($this->cap()->janelas($this->de, $this->referencia) as $dia => $porBarbeiro) {
            $s = CarbonImmutable::parse($dia)->dayOfWeek;
            $disponivel[$s] = ($disponivel[$s] ?? 0) + array_sum(array_map(fn ($j) => Capacidade::minutos($j), $porBarbeiro));
        }
        ksort($disponivel);
        $enchimento = [];
        foreach ($disponivel as $s => $disp) {
            $enchimento[] = [
                'semana' => $s,
                'antes7' => self::pct(min($disp, $porSemana[$s][7] ?? 0), $disp),
                'antes3' => self::pct(min($disp, $porSemana[$s][3] ?? 0), $disp),
                'vespera' => self::pct(min($disp, $porSemana[$s][1] ?? 0), $disp),
                'final' => self::pct(min($disp, $porSemana[$s][0] ?? 0), $disp),
            ];
        }

        return [
            'total' => $agendamentos->count(),
            'medianaDias' => $dias ? round(HistoricoDeClientes::mediana($dias), 1) : null,
            'faixas' => $faixas,
            'enchimento' => $enchimento,
        ];
    }

    // ================================================================= perdas

    private function perdas(): array
    {
        $limite = (int) ($this->tenant->cancellation_limit_hours ?? 0);
        $linhas = [];
        foreach ($this->cap()->profissionais() as $b) {
            $linhas[$b->id] = ['id' => $b->id, 'nome' => $b->nome, 'faltas' => 0, 'faltasMin' => 0, 'tardios' => 0, 'tardiosMin' => 0, 'folgaDias' => 0, 'folgaMin' => 0, 'bloqueioMin' => 0];
        }

        $agendamentos = Agendamento::query()->whereIn('status', ['noshow', 'cancelado'])->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])->get();
        $valorFaltas = 0.0;
        foreach ($agendamentos as $a) {
            if (! isset($linhas[$a->barbeiro_id])) {
                continue;
            }
            if ($a->status === 'noshow') {
                $linhas[$a->barbeiro_id]['faltas']++;
                $linhas[$a->barbeiro_id]['faltasMin'] += (int) $a->duracao_min;
                $valorFaltas += Comissoes::valorEComissao($a, $this->servicos())[0];

                continue;
            }
            if (! $a->cancelado_em || $a->cancelado_de === 'aguardando_pagamento') {
                continue;
            }
            $inicio = CarbonImmutable::parse(HistoricoDeClientes::dia($a->data), $this->tz)->addMinutes((int) $a->inicio_min);
            if (CarbonImmutable::parse($a->cancelado_em)->setTimezone($this->tz)->greaterThan($inicio->subHours($limite))) {
                $linhas[$a->barbeiro_id]['tardios']++;
                $linhas[$a->barbeiro_id]['tardiosMin'] += (int) $a->duracao_min;
            }
        }

        // Folgas e bloqueios: o que a escala teria menos o que sobrou depois deles.
        $escala = $this->cap()->janelas($this->de, $this->referencia, false);
        $real = $this->cap()->janelas($this->de, $this->referencia);
        $diaInteiro = ScheduleException::query()->where('dia_inteiro', true)->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->referencia)])
            ->get(['data', 'barbeiro_id'])->map(fn ($e) => [HistoricoDeClientes::dia($e->data), $e->barbeiro_id]);
        foreach ($escala as $dia => $porBarbeiro) {
            foreach ($porBarbeiro as $b => $j) {
                if (! isset($linhas[$b])) {
                    continue;
                }
                $tirado = Capacidade::minutos($j) - Capacidade::minutos($real[$dia][$b] ?? []);
                $folga = $diaInteiro->contains(fn ($e) => $e[0] === $dia && ($e[1] === null || $e[1] === $b));
                if ($folga) {
                    $linhas[$b]['folgaDias']++;
                    $linhas[$b]['folgaMin'] += $tirado;
                } else {
                    $linhas[$b]['bloqueioMin'] += $tirado;
                }
            }
        }

        $lista = array_values($linhas);
        $soma = fn (string $campo) => array_sum(array_column($lista, $campo));
        $base = array_sum(array_map(fn ($porBarbeiro) => array_sum(array_map(fn ($j) => Capacidade::minutos($j), $porBarbeiro)), $escala));
        $perdidos = $soma('faltasMin') + $soma('tardiosMin') + $soma('folgaMin') + $soma('bloqueioMin');
        $porHora = $this->receitaPorHora();

        return [
            'kpis' => [
                'minutos' => $perdidos,
                'pctDaEscala' => self::pct($perdidos, $base),
                'valorEstimado' => $porHora !== null ? self::r2($perdidos / 60 * $porHora) : null,
                'valorFaltas' => self::r2($valorFaltas),
                'faltas' => $soma('faltas'),
                'faltasMin' => $soma('faltasMin'),
                'tardios' => $soma('tardios'),
                'tardiosMin' => $soma('tardiosMin'),
                'folgaMin' => $soma('folgaMin'),
                'bloqueioMin' => $soma('bloqueioMin'),
                'prazoHoras' => $limite,
            ],
            'porProfissional' => $lista,
        ];
    }
}

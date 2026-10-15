<?php

namespace App\Support\Relatorios;

use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Caixa;
use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\ComandaPagamento;
use App\Models\Despesa;
use App\Models\DespesaFixa;
use App\Models\MovimentoCaixa;
use App\Models\Payment;
use App\Models\ScheduleException;
use App\Support\Tenant\Comissoes;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Relatórios › Faturamento: quanto entrou, quanto sobrou (lucro), de onde, em
 * que dias, por quais serviços e produtos, de que forma, como fecharam os caixas
 * e o que ainda deve entrar. Os valores vêm de Recebimentos (balcão, site e mensalidades,
 * menos estornos).
 */
class RelatoriosDeFaturamento extends RelatorioDoPainel
{
    public static function relatorios(): array
    {
        return ['resumo', 'lucro', 'diario', 'itens', 'formas', 'caixa', 'receber'];
    }

    protected function calcular(string $relatorio): array
    {
        return match ($relatorio) {
            'resumo' => $this->resumo(),
            'lucro' => $this->lucro(),
            'diario' => $this->diario(),
            'itens' => $this->itens(),
            'formas' => $this->formas(),
            'caixa' => $this->caixa(),
            'receber' => $this->receber(),
        };
    }

    // ================================================================= resumo

    private function resumo(): array
    {
        $meses = $this->meses();
        $todos = Recebimentos::entre($meses[0]['de'], $this->referencia, $this->tz);
        [$antDe, $antAte] = $this->anterior();
        $entre = fn (string $de, string $ate) => $todos->filter(fn ($r) => $r['dia'] >= $de && $r['dia'] <= $ate);
        $atual = $this->composicao($entre($this->de, $this->referencia));
        $anterior = $this->composicao($antDe < $meses[0]['de'] ? Recebimentos::entre($antDe, $antAte, $this->tz) : $entre($antDe, $antAte));
        $vendas = Recebimentos::vendas($this->de, $this->referencia, $this->tz);

        return [
            'kpis' => [
                ...$atual,
                'ticketMedio' => self::ticketMedio($atual['servicosBalcao'] + $atual['servicosSite'] + $atual['produtos'], $vendas),
                'vendas' => $vendas,
            ],
            'anterior' => $anterior,
            'meses' => array_map(fn ($m) => ['mes' => $m['mes'], ...$this->composicao($entre($m['de'], $m['ate']))], $meses),
        ];
    }

    /**
     * Receita, vendas e ticket médio do período (até hoje), como o Resumo
     * mostra, e os brutos sem arredondar (`receitaBruta` e `baseDoTicketBruta`,
     * serviços + produtos sem mensalidades nem estornos) para quem soma
     * unidades arredondar só no fim.
     *
     * @return array{receita: float, vendas: int, ticketMedio: ?float, receitaBruta: float, baseDoTicketBruta: float}
     */
    public function totais(): array
    {
        $bruta = $this->composicaoBruta(Recebimentos::entre($this->de, $this->referencia, $this->tz));
        $c = self::arredondar($bruta);
        $vendas = Recebimentos::vendas($this->de, $this->referencia, $this->tz);

        return [
            'receita' => $c['receita'],
            'vendas' => $vendas,
            'ticketMedio' => self::ticketMedio($c['servicosBalcao'] + $c['servicosSite'] + $c['produtos'], $vendas),
            'receitaBruta' => $bruta['servicosBalcao'] + $bruta['servicosSite'] + $bruta['produtos'] + $bruta['mensalidades'] - $bruta['estornos'],
            'baseDoTicketBruta' => $bruta['servicosBalcao'] + $bruta['servicosSite'] + $bruta['produtos'],
        ];
    }

    /** Ticket médio: serviços + produtos ÷ vendas (mensalidades e estornos ficam fora). */
    public static function ticketMedio(float $servicosEProdutos, int $vendas): ?float
    {
        return $vendas > 0 ? self::r2($servicosEProdutos / $vendas) : null;
    }

    /**
     * Separa o que entrou: serviços (balcão e site), produtos, mensalidades e
     * estornos. O pagamento de uma comanda divide-se entre serviços e produtos
     * na proporção dos itens cobrados nela.
     *
     * @param  Collection<int, array<string, mixed>>  $recebimentos
     * @return array{receita: float, servicosBalcao: float, servicosSite: float, produtos: float, mensalidades: float, estornos: float}
     */
    private function composicao(Collection $recebimentos): array
    {
        return self::arredondar($this->composicaoBruta($recebimentos));
    }

    /**
     * As partes de `composicao`, sem arredondar.
     *
     * @param  Collection<int, array<string, mixed>>  $recebimentos
     * @return array{servicosBalcao: float, servicosSite: float, produtos: float, mensalidades: float, estornos: float}
     */
    private function composicaoBruta(Collection $recebimentos): array
    {
        $partes = $this->partesDasComandas($recebimentos->pluck('comandaId')->filter()->unique()->values()->all());
        $c = ['servicosBalcao' => 0.0, 'servicosSite' => 0.0, 'produtos' => 0.0, 'mensalidades' => 0.0, 'estornos' => 0.0];
        foreach ($recebimentos as $r) {
            if ($r['estorno']) {
                $c['estornos'] += -$r['valor'];

                continue;
            }
            if ($r['origem'] === Recebimentos::MENSALIDADE) {
                $c['mensalidades'] += $r['valor'];
            } elseif ($r['origem'] === Recebimentos::SITE) {
                $c['servicosSite'] += $r['valor'];
            } else {
                $fracaoProdutos = $partes[$r['comandaId']] ?? 0.0;
                $c['produtos'] += $r['valor'] * $fracaoProdutos;
                $c['servicosBalcao'] += $r['valor'] * (1 - $fracaoProdutos);
            }
        }

        return $c;
    }

    /**
     * @param  array{servicosBalcao: float, servicosSite: float, produtos: float, mensalidades: float, estornos: float}  $c
     * @return array{receita: float, servicosBalcao: float, servicosSite: float, produtos: float, mensalidades: float, estornos: float}
     */
    private static function arredondar(array $c): array
    {
        $c = array_map(fn ($v) => self::r2($v), $c);

        return ['receita' => self::r2($c['servicosBalcao'] + $c['servicosSite'] + $c['produtos'] + $c['mensalidades'] - $c['estornos'])] + $c;
    }

    /**
     * Fração de produtos no que cada comanda cobrou.
     *
     * @param  list<string>  $comandas
     * @return array<string, float>
     */
    private function partesDasComandas(array $comandas): array
    {
        if (! $comandas) {
            return [];
        }
        $partes = [];
        foreach (array_chunk($comandas, 500) as $lote) {
            ComandaItem::query()->whereIn('comanda_id', $lote)->where('coberto', false)->whereNull('payment_id')
                ->get(['comanda_id', 'tipo', 'valor', 'quantidade'])
                ->groupBy('comanda_id')
                ->each(function ($itens, $comanda) use (&$partes) {
                    $total = $itens->sum(fn ($i) => $i->valor * $i->quantidade);
                    $produtos = $itens->where('tipo', 'produto')->sum(fn ($i) => $i->valor * $i->quantidade);
                    $partes[$comanda] = $total > 0 ? $produtos / $total : 0.0;
                });
        }

        return $partes;
    }

    // ================================================================== lucro

    /**
     * Lucro = receita (Recebimentos) − comissões dos atendimentos concluídos −
     * despesas lançadas. Com o período em andamento, tudo vai até hoje; as
     * despesas lançadas para depois e as fixas ainda não lançadas aparecem à parte.
     */
    private function lucro(): array
    {
        $meses = $this->meses();
        [$antDe, $antAte] = $this->anterior();
        $desde = min($meses[0]['de'], $antDe);
        $recebimentos = Recebimentos::entre($desde, $this->referencia, $this->tz);
        $despesas = Despesa::query()->whereBetween('data', [$desde, HistoricoDeClientes::fimDoDia($this->ate)])
            ->get(['data', 'categoria', 'valor'])
            ->map(fn (Despesa $d) => ['dia' => $d->data->toDateString(), 'categoria' => $d->categoria, 'valor' => (float) $d->valor]);
        $entre = fn (Collection $l, string $de, string $ate, string $campo) => $l->filter(fn ($x) => $x[$campo] >= $de && $x[$campo] <= $ate);
        $resultado = function (string $de, string $ate) use ($recebimentos, $despesas, $entre): array {
            $receita = $entre($recebimentos, $de, $ate, 'dia')->sum('valor');
            $comissoes = array_sum(array_column(Comissoes::porBarbeiro($de, HistoricoDeClientes::fimDoDia($ate)), 'total'));
            $gastos = $entre($despesas, $de, $ate, 'dia')->sum('valor');

            return [
                'receita' => self::r2($receita), 'comissoes' => self::r2($comissoes), 'despesas' => self::r2($gastos),
                'lucro' => self::r2($receita - $comissoes - $gastos), 'margem' => self::pct($receita - $comissoes - $gastos, $receita),
            ];
        };

        $atual = $resultado($this->de, $this->referencia);
        $anterior = $resultado($antDe, $antAte);
        $doPeriodo = $entre($despesas, $this->de, $this->referencia, 'dia');
        $depois = $despesas->filter(fn ($d) => $d['dia'] > $this->referencia && $d['dia'] <= $this->ate);

        // Mês inteiro escolhido: as fixas ativas que ainda não entraram nele.
        $mes = substr($this->de, 0, 7);
        $mesInteiro = str_ends_with($this->de, '-01') && $this->ate === CarbonImmutable::parse($this->de)->endOfMonth()->toDateString();
        $pendentes = $mesInteiro
            ? DespesaFixa::query()->where('ativa', true)
                ->whereDoesntHave('lancamentos', fn ($q) => $q->where('competencia', $mes))->get(['valor'])
            : collect();

        return [
            'kpis' => [...$atual, 'lucroAnterior' => $anterior['lucro'], 'receitaAnterior' => $anterior['receita']],
            'receita' => $this->composicao($entre($recebimentos, $this->de, $this->referencia, 'dia')),
            'despesas' => $doPeriodo->groupBy('categoria')
                ->map(fn ($l, $categoria) => ['categoria' => $categoria, 'valor' => self::r2($l->sum('valor')), 'quantidade' => $l->count()])
                ->sortByDesc('valor')->values()->all(),
            'depois' => ['quantidade' => $depois->count(), 'valor' => self::r2($depois->sum('valor'))],
            'fixasPendentes' => ['mes' => $mesInteiro ? $mes : null, 'quantidade' => $pendentes->count(), 'valor' => self::r2((float) $pendentes->sum('valor'))],
            'semDespesas' => ! Despesa::query()->exists(),
            'meses' => array_map(fn ($m) => ['mes' => $m['mes'], ...$resultado($m['de'], $m['ate'])], $meses),
        ];
    }

    // ================================================================= diario

    private function diario(): array
    {
        [$antDe, $antAte] = $this->anterior();
        $porDia = fn (Collection $r) => $r->groupBy('dia')->map(fn ($l) => self::r2($l->sum('valor')))->all();
        $atual = $porDia(Recebimentos::entre($this->de, $this->referencia, $this->tz));
        $antes = $porDia(Recebimentos::entre($antDe, $antAte, $this->tz));
        $fechados = ScheduleException::query()->whereNull('barbeiro_id')->where('dia_inteiro', true)
            ->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])->pluck('data')->map(fn ($d) => HistoricoDeClientes::dia($d))->flip()->all();

        $dias = [];
        for ($d = CarbonImmutable::parse($this->de); $d->toDateString() <= $this->ate; $d = $d->addDay()) {
            $dia = $d->toDateString();
            $dias[] = [
                'dia' => $dia,
                'semana' => $d->dayOfWeek,
                'aberto' => $this->tenant->horarioDoDia($d->dayOfWeek)['aberto'] && ! isset($fechados[$dia]),
                'valor' => $dia <= $this->referencia ? ($atual[$dia] ?? 0.0) : null,
            ];
        }
        $anteriores = [];
        for ($d = CarbonImmutable::parse($antDe); $d->toDateString() <= $antAte; $d = $d->addDay()) {
            $anteriores[] = ['dia' => $d->toDateString(), 'valor' => $antes[$d->toDateString()] ?? 0.0];
        }

        $abertosAteHoje = array_filter($dias, fn ($d) => $d['aberto'] && $d['valor'] !== null);
        $total = array_sum(array_column($dias, 'valor'));
        $media = $abertosAteHoje ? $total / count($abertosAteHoje) : null;
        $faltam = count(array_filter($dias, fn ($d) => $d['aberto'] && $d['dia'] > $this->referencia));
        $ordenados = array_values($abertosAteHoje);
        usort($ordenados, fn ($a, $b) => $b['valor'] <=> $a['valor']);

        $porSemana = [];
        foreach ($abertosAteHoje as $d) {
            $porSemana[$d['semana']] ??= ['semana' => $d['semana'], 'valor' => 0.0, 'dias' => 0];
            $porSemana[$d['semana']]['valor'] += $d['valor'];
            $porSemana[$d['semana']]['dias']++;
        }
        ksort($porSemana);

        return [
            'kpis' => [
                'total' => self::r2($total),
                'mediaDiaAberto' => $media !== null ? self::r2($media) : null,
                'diasAbertos' => count($abertosAteHoje),
                'melhor' => $ordenados[0] ?? null,
                'pior' => $ordenados ? $ordenados[count($ordenados) - 1] : null,
                'projecao' => $this->emAndamento() && $media !== null ? self::r2($total + $media * $faltam) : null,
            ],
            'dias' => $dias,
            'anterior' => $anteriores,
            'porSemana' => array_values(array_map(fn ($s) => ['semana' => $s['semana'], 'valor' => self::r2($s['valor']), 'dias' => $s['dias']], $porSemana)),
        ];
    }

    // ================================================================== itens

    private function itens(): array
    {
        $comandas = Comanda::query()->where('status', 'fechada')
            ->whereBetween('fechada_em', [$this->utc($this->de), $this->utc($this->referencia, true)])
            ->pluck('agendamento_id', 'id');
        $servicos = [];
        $produtos = [];
        $cobertos = ['quantidade' => 0, 'valor' => 0.0];
        $somar = function (array &$lista, string $chave, string $nome, int $qtd, float $valor) {
            $lista[$chave] ??= ['nome' => $nome, 'quantidade' => 0, 'receita' => 0.0];
            $lista[$chave]['quantidade'] += $qtd;
            $lista[$chave]['receita'] += $valor * $qtd;
        };
        foreach (array_chunk($comandas->keys()->all(), 500) as $lote) {
            ComandaItem::query()->whereIn('comanda_id', $lote)->get(['tipo', 'nome', 'servico_id', 'produto_id', 'valor', 'quantidade', 'coberto'])
                ->each(function (ComandaItem $i) use (&$servicos, &$produtos, &$cobertos, $somar) {
                    if ($i->coberto) {
                        $cobertos['quantidade'] += $i->quantidade;
                        $cobertos['valor'] += $i->valor * $i->quantidade;

                        return;
                    }
                    if ($i->tipo === 'produto') {
                        $somar($produtos, $i->produto_id ?: $i->nome, $i->nome, $i->quantidade, $i->valor);
                    } else {
                        $somar($servicos, $i->servico_id ?: $i->nome, $this->servicos()->get($i->servico_id ?? '')?->nome ?? $i->nome, $i->quantidade, $i->valor);
                    }
                });
        }

        // Horários pagos pelo site que não passaram por uma comanda: os serviços deles.
        $pagosNoSite = Payment::query()->whereIn('status', [PaymentStatus::Paid->value, PaymentStatus::Refunded->value])->whereNotNull('agendamento_id')
            ->whereBetween('paid_at', [$this->utc($this->de), $this->utc($this->referencia, true)])
            ->pluck('agendamento_id')->unique()->values();
        $comComanda = Comanda::query()->where('status', 'fechada')->whereIn('agendamento_id', $pagosNoSite)->pluck('agendamento_id')->flip();
        $soSite = $pagosNoSite->filter(fn ($id) => ! isset($comComanda[$id]))->values();
        Agendamento::query()->whereIn('id', $soSite)->get()->each(function (Agendamento $a) use (&$servicos, $somar) {
            if ($a->servico_id) {
                $s = $this->servicos()->get($a->servico_id);
                $somar($servicos, $a->servico_id, $s?->nome ?? $a->servico_nome, 1, (float) ($s?->preco ?? 0));
            }
            foreach ($a->adicionais() as $extra) {
                $somar($servicos, $extra['servicoId'] ?? $extra['nome'], $extra['nome'] ?? 'Serviço', 1, (float) ($extra['preco'] ?? 0));
            }
        });

        // Combinações: horários concluídos com serviço adicional.
        $concluidos = Agendamento::query()->where('status', 'concluido')->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])
            ->get(['servico_nome', 'servicos_adicionais']);
        $combos = $concluidos->filter(fn (Agendamento $a) => $a->adicionais())->countBy('servico_nome')->sortDesc()->take(6);

        $ordenar = function (array $lista) {
            $lista = array_values(array_map(fn ($l) => [...$l, 'receita' => self::r2($l['receita'])], $lista));
            usort($lista, fn ($a, $b) => $b['receita'] <=> $a['receita']);

            return $lista;
        };

        return [
            'servicos' => $ordenar($servicos),
            'produtos' => $ordenar($produtos),
            'cobertos' => ['quantidade' => $cobertos['quantidade'], 'valor' => self::r2($cobertos['valor'])],
            'comAdicional' => self::pct($concluidos->filter(fn (Agendamento $a) => $a->adicionais())->count(), $concluidos->count()),
            'combinacoes' => $combos->map(fn ($n, $nome) => ['nome' => $nome, 'vezes' => $n])->values()->all(),
        ];
    }

    // ================================================================= formas

    private function formas(): array
    {
        $recebimentos = Recebimentos::entre($this->de, $this->referencia, $this->tz);
        $formas = $recebimentos->where('estorno', false)
            ->groupBy(fn ($r) => $r['origem'].'|'.$r['forma'])
            ->map(function ($l, $chave) {
                [$origem, $forma] = explode('|', $chave);

                return ['origem' => $origem, 'forma' => $forma, 'valor' => self::r2($l->sum('valor')), 'quantidade' => $l->count()];
            })
            ->sortByDesc('valor')->values()->all();
        $estornos = $recebimentos->where('estorno', true);

        return [
            'formas' => $formas,
            'total' => self::r2(array_sum(array_column($formas, 'valor'))),
            'estornos' => ['valor' => self::r2(-$estornos->sum('valor')), 'quantidade' => $estornos->count()],
        ];
    }

    // ================================================================== caixa

    private function caixa(): array
    {
        $de = $this->utc($this->de);
        $ate = $this->utc($this->referencia, true);
        $caixas = Caixa::query()->where('status', 'fechado')->whereBetween('fechado_em', [$de, $ate])->orderByDesc('fechado_em')->get();
        $dinheiro = ComandaPagamento::query()->whereIn('caixa_id', $caixas->pluck('id'))->where('forma', 'dinheiro')
            ->get(['caixa_id', 'valor'])->groupBy('caixa_id')->map(fn ($l) => (float) $l->sum('valor'));
        $movimentos = MovimentoCaixa::query()->whereBetween('created_at', [$de, $ate])->orderByDesc('created_at')->get();

        $fechamentos = $caixas->map(fn (Caixa $c) => [
            'id' => $c->id,
            'abertoEm' => $c->aberto_em ? CarbonImmutable::parse($c->aberto_em)->setTimezone($this->tz)->toIso8601String() : null,
            'fechadoEm' => CarbonImmutable::parse($c->fechado_em)->setTimezone($this->tz)->toIso8601String(),
            'abertoPor' => $c->aberto_por_nome,
            'fechadoPor' => $c->fechado_por_nome,
            'inicial' => self::r2((float) $c->valor_inicial),
            'dinheiro' => self::r2($dinheiro[$c->id] ?? 0),
            'esperado' => $c->valor_esperado !== null ? self::r2((float) $c->valor_esperado) : null,
            'contado' => $c->valor_informado !== null ? self::r2((float) $c->valor_informado) : null,
            'diferenca' => $c->diferenca !== null ? self::r2((float) $c->diferenca) : null,
            'observacao' => $c->observacao,
        ])->values();
        $comDiferenca = $fechamentos->filter(fn ($f) => $f['diferenca'] !== null && abs($f['diferenca']) >= 0.01);
        $tipo = fn (string $t) => $movimentos->where('tipo', $t);

        return [
            'kpis' => [
                'fechamentos' => $fechamentos->count(),
                'comDiferenca' => $comDiferenca->count(),
                'somaDiferencas' => self::r2($comDiferenca->sum('diferenca')),
                'sangrias' => ['valor' => self::r2($tipo('sangria')->sum('valor')), 'quantidade' => $tipo('sangria')->count()],
                'suprimentos' => ['valor' => self::r2($tipo('suprimento')->sum('valor')), 'quantidade' => $tipo('suprimento')->count()],
                'abertos' => Caixa::query()->where('status', 'aberto')->count(),
            ],
            'fechamentos' => $fechamentos->all(),
            'movimentos' => $movimentos->map(fn (MovimentoCaixa $m) => [
                'id' => $m->id, 'dia' => $this->diaLocal($m->created_at), 'tipo' => $m->tipo,
                'motivo' => $m->motivo, 'por' => $m->criado_por_nome, 'valor' => self::r2((float) $m->valor),
            ])->values()->all(),
        ];
    }

    // ================================================================ receber

    private function receber(): array
    {
        if (! $this->emAndamento()) {
            return ['emAndamento' => false];
        }
        // Horários de hoje (ainda não feitos) até o fim do período, sem pagamento.
        $horarios = Agendamento::query()->whereIn('status', ['agendado', 'confirmado', 'andamento', 'aguardando_pagamento'])
            ->where('pago', false)->whereBetween('data', [$this->hoje, HistoricoDeClientes::fimDoDia($this->ate)])->get();
        $valorDe = fn (Agendamento $a) => (float) ($this->servicos()->get($a->servico_id ?? '')?->preco ?? 0)
            + array_sum(array_map(fn ($s) => (float) ($s['preco'] ?? 0), $a->adicionais()));

        // Taxa de faltas dos últimos 90 dias desconta a previsão.
        $base = Agendamento::query()->whereIn('status', ['concluido', 'noshow'])->whereBetween('data', [HistoricoDeClientes::somar($this->hoje, -90), HistoricoDeClientes::fimDoDia($this->hoje)]);
        $total = (clone $base)->count();
        $faltas = $total > 0 ? (clone $base)->where('status', 'noshow')->count() / $total : 0.0;

        $assinaturas = Assinatura::query()->with('plano:id,preco_mensal')->where('status', 'ativo')
            ->whereBetween('next_due_date', [$this->hoje, HistoricoDeClientes::fimDoDia($this->ate)])->get();
        $mensalidades = $assinaturas->sum(fn (Assinatura $a) => (float) ($a->contracted_price ?? $a->plano?->preco_mensal ?? 0));
        $pix = Payment::query()->where('status', PaymentStatus::Pending->value)->where('method', 'pix')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))->get(['amount']);

        $semanas = [];
        foreach ($horarios as $a) {
            $d = CarbonImmutable::parse(HistoricoDeClientes::dia($a->data));
            $ini = max($this->hoje, $d->startOfWeek(CarbonImmutable::MONDAY)->toDateString());
            $chave = $ini;
            $semanas[$chave] ??= ['de' => $ini, 'ate' => min($this->ate, $d->endOfWeek(CarbonImmutable::SUNDAY)->toDateString()), 'horarios' => 0, 'valor' => 0.0];
            $semanas[$chave]['horarios']++;
            $semanas[$chave]['valor'] += $valorDe($a) * (1 - $faltas);
        }
        ksort($semanas);
        $bruto = $horarios->sum($valorDe);
        $liquido = $bruto * (1 - $faltas);
        $recebido = Recebimentos::entre($this->de, $this->hoje, $this->tz)->sum('valor');

        return [
            'emAndamento' => true,
            'desde' => $this->hoje,
            'kpis' => [
                'recebido' => self::r2($recebido),
                'horarios' => ['quantidade' => $horarios->count(), 'valor' => self::r2($bruto)],
                'mensalidades' => ['quantidade' => $assinaturas->count(), 'valor' => self::r2($mensalidades)],
                'pixAguardando' => ['quantidade' => $pix->count(), 'valor' => self::r2((float) $pix->sum('amount'))],
                'taxaFaltas' => round($faltas * 100, 1),
                'previsto' => self::r2($liquido + $mensalidades),
                'fechamento' => self::r2($recebido + $liquido + $mensalidades),
            ],
            'semanas' => array_values(array_map(fn ($s) => [...$s, 'valor' => self::r2($s['valor'])], $semanas)),
        ];
    }
}

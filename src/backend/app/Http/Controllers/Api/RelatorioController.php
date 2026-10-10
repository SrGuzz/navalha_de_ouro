<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\ComandaPagamento;
use App\Models\Produto;
use App\Models\Servico;
use App\Support\CurrentTenant;
use App\Support\Tenant\Comissoes;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * Relatórios do painel, calculados dos dados reais do tenant no período. Cada
 * relatório sai no mesmo formato que a tela consome (gráfico de barras + tabela).
 *
 * Básicos (todo plano): faturamento, comissões e ocupação — o dia a dia da casa.
 * Avançados (plano com `advanced_reports`): clientes (retenção), assinaturas
 * (receita recorrente), produtos (lucro) e no-show (efeito do sinal). Sem o
 * recurso, os avançados nem são calculados: a resposta lista quais estão
 * bloqueados para a tela oferecer o upgrade.
 */
class RelatorioController extends Controller
{
    public function index(Request $request)
    {
        $data = $request->validate([
            'de' => ['required', 'date'],
            'ate' => ['required', 'date', 'after_or_equal:de'],
        ]);

        $de = Carbon::parse($data['de'])->startOfDay();
        $ate = Carbon::parse($data['ate'])->endOfDay();

        $resposta = [
            'periodo' => ['de' => $de->toDateString(), 'ate' => $ate->toDateString()],
            'faturamento' => $this->faturamento($de, $ate),
            'comissoes' => $this->comissoes($de, $ate),
            'ocupacao' => $this->ocupacao($de, $ate),
        ];

        $avancado = app(CurrentTenant::class)->getOrFail()->hasFeature('advanced_reports');
        $resposta['avancado'] = $avancado;
        if (! $avancado) {
            $resposta['bloqueados'] = self::AVANCADOS;

            return response()->json($resposta);
        }

        return response()->json($resposta + [
            'clientes' => $this->clientes($de, $ate),
            'assinaturas' => $this->assinaturas($de, $ate),
            'produtos' => $this->produtos($de, $ate),
            'noshow' => $this->noshow($de, $ate),
        ]);
    }

    /** Relatórios que exigem o recurso `advanced_reports` do plano. */
    public const AVANCADOS = ['clientes', 'assinaturas', 'produtos', 'noshow'];

    /** Sem vir há este tanto de dias (e com visita nos últimos 4 meses) = em risco. */
    private const DIAS_EM_RISCO = 45;

    private const DIAS_JANELA_RISCO = 120;

    /**
     * Retenção: quem é novo, quem voltou e quem parou de vir — com a lista de
     * clientes a chamar de volta (os de mais visitas primeiro).
     *
     * @return array<string, mixed>
     */
    private function clientes(Carbon $de, Carbon $ate): array
    {
        $historico = Agendamento::where('status', 'concluido')
            ->whereNotNull('cliente_id')
            ->where('data', '<=', $ate->toDateString())
            ->groupBy('cliente_id')
            ->selectRaw('cliente_id, min(data) as primeira, max(data) as ultima, count(*) as visitas')
            ->get();

        $atendidos = Agendamento::where('status', 'concluido')->whereNotNull('cliente_id')
            ->whereBetween('data', [$de->toDateString(), $ate->toDateString()])
            ->distinct()->pluck('cliente_id');
        $primeira = $historico->pluck('primeira', 'cliente_id');
        $novos = $atendidos->filter(fn ($id) => Carbon::parse($primeira[$id])->gte($de->copy()->startOfDay()))->count();
        $voltaram = $atendidos->count() - $novos;

        // Em risco: última visita entre 45 e 120 dias antes do fim do período e
        // nenhum horário marcado daqui pra frente.
        $comHorarioMarcado = Agendamento::whereIn('status', ['agendado', 'confirmado'])
            ->whereNotNull('cliente_id')->where('data', '>=', now()->toDateString())
            ->distinct()->pluck('cliente_id')->flip();
        $limite = $ate->copy()->startOfDay()->subDays(self::DIAS_EM_RISCO);
        $janela = $ate->copy()->startOfDay()->subDays(self::DIAS_JANELA_RISCO);
        $emRisco = $historico
            ->filter(function ($h) use ($limite, $janela, $comHorarioMarcado) {
                $ultima = Carbon::parse($h->ultima);

                return $ultima->lte($limite) && $ultima->gte($janela) && ! isset($comHorarioMarcado[$h->cliente_id]);
            })
            ->sortBy([['visitas', 'desc'], ['ultima', 'desc']])
            ->values();

        $valores = ['Novos' => $novos, 'Voltaram' => $voltaram, 'Em risco (45+ dias sem vir)' => $emRisco->count()];
        $max = max(1, ...array_values($valores));
        $bars = [];
        foreach ($valores as $label => $qt) {
            $bars[] = ['label' => $label, 'val' => $qt.' '.($qt === 1 ? 'cliente' : 'clientes'), 'pct' => (int) round($qt / $max * 100)];
        }

        $top = $emRisco->take(6);
        $nomes = Cliente::whereIn('id', $top->pluck('cliente_id'))->pluck('nome', 'id');
        $rows = $top->map(fn ($h) => [
            (string) ($nomes[$h->cliente_id] ?? '—'),
            Carbon::parse($h->ultima)->format('d/m/Y'),
            (string) $h->visitas,
        ])->all();

        return [
            'chartTitle' => 'Clientes no período',
            'bars' => $bars,
            'tableTitle' => 'Chame de volta (sem vir há 45+ dias)',
            'headers' => ['Cliente', 'Última visita', 'Visitas'],
            'rows' => $rows,
        ];
    }

    /**
     * Receita recorrente dos planos vendidos aos clientes: quanto entra por mês
     * em cada plano e o movimento do período (novas, canceladas, inadimplentes).
     *
     * @return array<string, mixed>
     */
    private function assinaturas(Carbon $de, Carbon $ate): array
    {
        $todas = Assinatura::with('plano')->get();
        $mensal = function (Assinatura $a): float {
            $valor = (float) ($a->contracted_price ?? $a->plano?->preco_mensal ?? 0);

            return match ($a->billing_cycle ?: $a->plano?->ciclo) {
                'trimestral' => $valor / 3,
                'anual' => $valor / 12,
                default => $valor,
            };
        };

        $ativas = $todas->where('status', 'ativo');
        $porPlano = [];
        foreach ($ativas as $a) {
            $nome = $a->plano?->nome ?? '—';
            $porPlano[$nome] = ($porPlano[$nome] ?? 0) + $mensal($a);
        }
        arsort($porPlano);
        $max = max(1, ...(array_values($porPlano) ?: [0]));
        $bars = [];
        foreach (array_slice($porPlano, 0, 6, true) as $nome => $valor) {
            $bars[] = ['label' => $nome, 'val' => $this->brl(round($valor, 2)).'/mês', 'pct' => (int) round($valor / $max * 100)];
        }

        $soma = fn ($col) => $this->brl(round($col->sum($mensal), 2));
        $novas = $todas->filter(fn ($a) => $a->created_at && $a->created_at->between($de, $ate));
        $canceladas = $todas->filter(fn ($a) => $a->canceled_at && $a->canceled_at->between($de, $ate));
        $inadimplentes = $todas->where('status', 'inadimplente');

        return [
            'chartTitle' => 'Receita recorrente por plano',
            'bars' => $bars,
            'tableTitle' => 'Movimento das assinaturas',
            'headers' => ['Indicador', 'Qtd', 'Valor/mês'],
            'rows' => [
                ['Ativas hoje', (string) $ativas->count(), $soma($ativas)],
                ['Novas no período', (string) $novas->count(), $soma($novas)],
                ['Canceladas no período', (string) $canceladas->count(), $soma($canceladas)],
                ['Inadimplentes hoje', (string) $inadimplentes->count(), $soma($inadimplentes)],
            ],
        ];
    }

    private function brl(float $v): string
    {
        return 'R$ '.number_format($v, 2, ',', '.');
    }

    /**
     * @return array<string, mixed>
     */
    private function faturamento(Carbon $de, Carbon $ate): array
    {
        $pagamentos = ComandaPagamento::whereBetween('created_at', [$de, $ate])->get(['forma', 'valor', 'created_at']);

        // Barras: faturamento por semana do período.
        $porSemana = [];
        foreach ($pagamentos as $p) {
            $idx = intdiv($de->diffInDays(Carbon::parse($p->created_at)), 7);
            $porSemana[$idx] = ($porSemana[$idx] ?? 0) + (float) $p->valor;
        }
        $semanas = max(1, (int) ceil(($de->diffInDays($ate) + 1) / 7));
        $maxSemana = max(1, ...array_map(fn ($i) => $porSemana[$i] ?? 0, range(0, $semanas - 1)));
        $bars = [];
        for ($i = 0; $i < $semanas; $i++) {
            $v = round($porSemana[$i] ?? 0, 2);
            $bars[] = ['label' => 'Semana '.($i + 1), 'val' => $this->brl($v), 'pct' => (int) round($v / $maxSemana * 100)];
        }

        // Tabela: por forma de pagamento.
        $labels = ['pix' => 'PIX', 'cartao' => 'Cartão', 'dinheiro' => 'Dinheiro', 'credito' => 'Crédito'];
        $grupos = $pagamentos->groupBy('forma');
        $rows = [];
        foreach ($labels as $key => $label) {
            $itens = $grupos->get($key);
            if (! $itens) {
                continue;
            }
            $rows[] = [$label, (string) $itens->count(), $this->brl(round($itens->sum('valor'), 2))];
        }

        return [
            'chartTitle' => 'Faturamento por semana',
            'bars' => $bars,
            'tableTitle' => 'Por forma de pagamento',
            'headers' => ['Forma', 'Transações', 'Total'],
            'rows' => $rows,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function produtos(Carbon $de, Carbon $ate): array
    {
        // Produtos vendidos = itens (tipo produto) de comandas fechadas no período.
        $comandaIds = Comanda::where('status', 'fechada')
            ->whereBetween('fechada_em', [$de, $ate])
            ->pluck('id');

        $itens = ComandaItem::whereIn('comanda_id', $comandaIds)->where('tipo', 'produto')->get();
        $custos = Produto::pluck('custo', 'id'); // id => custo

        $porProduto = [];
        foreach ($itens as $item) {
            $chave = $item->produto_id ?: $item->nome;
            $porProduto[$chave] ??= ['nome' => $item->nome, 'produtoId' => $item->produto_id, 'qtd' => 0, 'receita' => 0.0];
            $porProduto[$chave]['qtd'] += (int) $item->quantidade;
            $porProduto[$chave]['receita'] += (float) $item->valor * (int) $item->quantidade;
        }
        $lista = array_values($porProduto);

        // Barras: mais vendidos (por quantidade).
        $porQtd = $lista;
        usort($porQtd, fn ($a, $b) => $b['qtd'] <=> $a['qtd']);
        $porQtd = array_slice($porQtd, 0, 5);
        $maxQtd = max(1, ...array_map(fn ($p) => $p['qtd'], $porQtd ?: [['qtd' => 0]]));
        $bars = array_map(fn ($p) => [
            'label' => $p['nome'],
            'val' => $p['qtd'].' un',
            'pct' => (int) round($p['qtd'] / $maxQtd * 100),
        ], $porQtd);

        // Tabela: lucro por produto (receita − custo × qtd).
        $porReceita = $lista;
        usort($porReceita, fn ($a, $b) => $b['receita'] <=> $a['receita']);
        $rows = array_map(function ($p) use ($custos) {
            $custoUnit = $p['produtoId'] ? (float) ($custos[$p['produtoId']] ?? 0) : 0;
            $lucro = round($p['receita'] - $custoUnit * $p['qtd'], 2);

            return [$p['nome'], (string) $p['qtd'], $this->brl($lucro)];
        }, array_slice($porReceita, 0, 6));

        return [
            'chartTitle' => 'Produtos mais vendidos',
            'bars' => $bars,
            'tableTitle' => 'Lucro por produto',
            'headers' => ['Produto', 'Vendidos', 'Lucro'],
            'rows' => $rows,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function comissoes(Carbon $de, Carbon $ate): array
    {
        $concluidos = Agendamento::where('status', 'concluido')
            ->whereBetween('data', [$de->toDateString(), $ate->toDateString()])->get();
        $servicos = Servico::withTrashed()->get(['id', 'preco', 'comissao_pct'])->keyBy('id'); // histórico: inclui excluídos
        $nomes = Barbeiro::pluck('nome', 'id');

        // Mesma regra da tela de Equipe (inclui os serviços adicionais do horário).
        $comissaoDe = fn ($a) => Comissoes::valorEComissao($a, $servicos)[1];

        $porBarbeiro = [];
        foreach ($concluidos as $a) {
            $porBarbeiro[$a->barbeiro_id] ??= ['nome' => $nomes[$a->barbeiro_id] ?? '—', 'comissao' => 0.0];
            $porBarbeiro[$a->barbeiro_id]['comissao'] += $comissaoDe($a);
        }
        $lista = array_values($porBarbeiro);
        usort($lista, fn ($a, $b) => $b['comissao'] <=> $a['comissao']);
        $max = max(1, ...array_map(fn ($p) => $p['comissao'], $lista ?: [['comissao' => 0]]));
        $bars = array_map(fn ($p) => [
            'label' => $p['nome'], 'val' => $this->brl(round($p['comissao'], 2)), 'pct' => (int) round($p['comissao'] / $max * 100),
        ], array_slice($lista, 0, 6));

        $avulso = $concluidos->where('assinante', false);
        $assinatura = $concluidos->where('assinante', true);
        $somaCom = fn ($col) => $this->brl(round($col->sum($comissaoDe), 2));
        $rows = [
            ['Avulso', (string) $avulso->count(), $somaCom($avulso)],
            ['Assinatura', (string) $assinatura->count(), $somaCom($assinatura)],
        ];

        return [
            'chartTitle' => 'Comissões por barbeiro',
            'bars' => $bars,
            'tableTitle' => 'Origem do valor',
            'headers' => ['Origem', 'Atend.', 'Comissão'],
            'rows' => $rows,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function ocupacao(Carbon $de, Carbon $ate): array
    {
        $ativos = Agendamento::whereNotIn('status', ['cancelado', 'noshow', 'bloqueio'])
            ->whereBetween('data', [$de->toDateString(), $ate->toDateString()])->get();
        $nomes = Barbeiro::pluck('nome', 'id');

        $porBarbeiro = [];
        foreach ($ativos as $a) {
            $porBarbeiro[$a->barbeiro_id] = ($porBarbeiro[$a->barbeiro_id] ?? 0) + 1;
        }
        arsort($porBarbeiro);
        $max = max(1, ...(array_values($porBarbeiro) ?: [0]));
        $bars = [];
        foreach (array_slice($porBarbeiro, 0, 6, true) as $bid => $qt) {
            $bars[] = ['label' => $nomes[$bid] ?? '—', 'val' => $qt.' atend.', 'pct' => (int) round($qt / $max * 100)];
        }

        $faixas = ['8h — 11h' => [480, 660], '11h — 14h' => [660, 840], '14h — 17h' => [840, 1020], '17h — 20h' => [1020, 1200]];
        $total = max(1, $ativos->count());
        $rows = [];
        foreach ($faixas as $label => [$ini, $fim]) {
            $c = $ativos->filter(fn ($a) => $a->inicio_min >= $ini && $a->inicio_min < $fim)->count();
            $rows[] = [$label, (string) $c, round($c / $total * 100).'%'];
        }

        return [
            'chartTitle' => 'Atendimentos por barbeiro',
            'bars' => $bars,
            'tableTitle' => 'Movimento por faixa de horário',
            'headers' => ['Faixa', 'Atend.', '%'],
            'rows' => $rows,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function noshow(Carbon $de, Carbon $ate): array
    {
        $meses = ['', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

        // Barras: taxa de no-show nos 3 meses até o fim do período.
        $taxas = [];
        for ($i = 2; $i >= 0; $i--) {
            $ini = $ate->copy()->startOfMonth()->subMonthsNoOverflow($i);
            $fim = $ini->copy()->endOfMonth();
            $tot = Agendamento::whereBetween('data', [$ini->toDateString(), $fim->toDateString()])
                ->whereNotIn('status', ['bloqueio', 'cancelado'])->count();
            $ns = Agendamento::whereBetween('data', [$ini->toDateString(), $fim->toDateString()])
                ->where('status', 'noshow')->count();
            $taxas[] = ['label' => $meses[$ini->month], 'taxa' => $tot > 0 ? round($ns / $tot * 100, 1) : 0.0];
        }
        $maxTaxa = max(0.1, ...array_map(fn ($t) => $t['taxa'], $taxas));
        $bars = array_map(fn ($t) => [
            'label' => $t['label'],
            'val' => str_replace('.', ',', (string) $t['taxa']).'%',
            'pct' => (int) round($t['taxa'] / $maxTaxa * 100),
        ], $taxas);

        // Tabela: efeito do sinal no período.
        $noPeriodo = Agendamento::whereBetween('data', [$de->toDateString(), $ate->toDateString()])
            ->whereNotIn('status', ['bloqueio', 'cancelado'])->get();
        $grupo = function ($col) {
            $t = $col->count();
            $ns = $col->where('status', 'noshow')->count();

            return [$t, $t > 0 ? round($ns / $t * 100, 1) : 0.0];
        };
        [$t1, $r1] = $grupo($noPeriodo->where('pago', true));
        [$t2, $r2] = $grupo($noPeriodo->where('assinante', true));
        [$t3, $r3] = $grupo($noPeriodo->where('pago', false)->where('assinante', false));
        $pct = fn ($r) => str_replace('.', ',', (string) $r).'%';
        $rows = [
            ['Com sinal pago', (string) $t1, $pct($r1)],
            ['Assinantes', (string) $t2, $pct($r2)],
            ['Sem sinal', (string) $t3, $pct($r3)],
        ];

        return [
            'chartTitle' => 'No-show por mês',
            'bars' => $bars,
            'tableTitle' => 'Efeito do sinal',
            'headers' => ['Grupo', 'Agend.', 'No-show'],
            'rows' => $rows,
        ];
    }
}

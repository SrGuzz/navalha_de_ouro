<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\ComandaPagamento;
use App\Models\Produto;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * Relatórios do painel, calculados dos dados reais do tenant no período. Cada
 * relatório sai no mesmo formato que a tela consome (gráfico de barras + tabela).
 * Parte A: Faturamento e Produtos (derivados do PDV).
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

        return response()->json([
            'periodo' => ['de' => $de->toDateString(), 'ate' => $ate->toDateString()],
            'faturamento' => $this->faturamento($de, $ate),
            'produtos' => $this->produtos($de, $ate),
        ]);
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
}

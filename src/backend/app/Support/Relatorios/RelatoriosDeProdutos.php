<?php

namespace App\Support\Relatorios;

use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\Produto;
use Illuminate\Support\Collection;

/**
 * Relatórios › Produtos: vendas, estoque (quanto dura e o que comprar), margem,
 * produtos parados e quem vende. Vendas = produtos lançados em comandas
 * fechadas. O lucro usa o custo atual do cadastro: o custo na data da venda não
 * fica guardado.
 */
class RelatoriosDeProdutos extends RelatorioDoPainel
{
    /** Vendas por dia: média dos últimos 90 dias. */
    private const DIAS_MEDIA = 90;

    /** Cobertura que a sugestão de compra busca. */
    private const DIAS_COMPRA = 30;

    private const DIAS_PARADO = 60;

    private const MARGEM_BAIXA = 40;

    public static function relatorios(): array
    {
        return ['vendas', 'estoque', 'margem', 'parados', 'equipe'];
    }

    protected function calcular(string $relatorio): array
    {
        return match ($relatorio) {
            'vendas' => $this->vendas(),
            'estoque' => $this->estoque(),
            'margem' => $this->margem(),
            'parados' => $this->parados(),
            'equipe' => $this->equipe(),
        };
    }

    /**
     * Produtos vendidos entre dois dias (comandas fechadas), com a comanda e o profissional.
     *
     * @return Collection<int, array{comandaId: string, barbeiroId: ?string, dia: string, produtoId: ?string, nome: string, quantidade: int, valor: float}>
     */
    private function vendidos(string $de, string $ate): Collection
    {
        $comandas = Comanda::query()->where('status', 'fechada')->whereBetween('fechada_em', [$this->utc($de), $this->utc($ate, true)])
            ->get(['id', 'barbeiro_id', 'fechada_em'])->keyBy('id');
        $itens = collect();
        foreach (array_chunk($comandas->keys()->all(), 500) as $lote) {
            $itens = $itens->concat(ComandaItem::query()->whereIn('comanda_id', $lote)->where('tipo', 'produto')
                ->get(['comanda_id', 'produto_id', 'nome', 'quantidade', 'valor'])
                ->map(fn (ComandaItem $i) => [
                    'comandaId' => $i->comanda_id,
                    'barbeiroId' => $comandas[$i->comanda_id]->barbeiro_id,
                    'dia' => $this->diaLocal($comandas[$i->comanda_id]->fechada_em),
                    'produtoId' => $i->produto_id,
                    'nome' => $i->nome,
                    'quantidade' => (int) $i->quantidade,
                    'valor' => (float) $i->valor,
                ]));
        }

        return $itens;
    }

    /** @return Collection<string, Produto> */
    private function produtos(): Collection
    {
        return Produto::query()->orderBy('nome')->get()->keyBy('id');
    }

    /**
     * Soma por produto: unidades, receita e lucro (pelo custo atual).
     *
     * @return list<array{id: ?string, nome: string, unidades: int, receita: float, lucro: ?float}>
     */
    private function porProduto(Collection $vendidos, Collection $produtos): array
    {
        $lista = $vendidos->groupBy(fn ($v) => $v['produtoId'] ?: $v['nome'])->map(function (Collection $l) use ($produtos) {
            $p = $produtos->get($l->first()['produtoId'] ?? '');
            $unidades = $l->sum('quantidade');
            $receita = $l->sum(fn ($v) => $v['valor'] * $v['quantidade']);

            return [
                'id' => $p?->id,
                'nome' => $p?->nome ?? $l->first()['nome'],
                'unidades' => $unidades,
                'receita' => self::r2($receita),
                'lucro' => $p ? self::r2($receita - (float) $p->custo * $unidades) : null,
            ];
        })->sortByDesc('receita')->values()->all();

        return $lista;
    }

    // ================================================================= vendas

    private function vendas(): array
    {
        $produtos = $this->produtos();
        $meses = $this->meses();
        $todos = $this->vendidos($meses[0]['de'], $this->referencia);
        $doPeriodo = $todos->filter(fn ($v) => $v['dia'] >= $this->de);
        [$antDe, $antAte] = $this->anterior();
        $anteriores = $antDe < $meses[0]['de'] ? $this->vendidos($antDe, $antAte) : $todos->filter(fn ($v) => $v['dia'] >= $antDe && $v['dia'] <= $antAte);
        $lista = $this->porProduto($doPeriodo, $produtos);
        $receita = array_sum(array_column($lista, 'receita'));
        $comandas = Comanda::query()->where('status', 'fechada')->whereBetween('fechada_em', [$this->utc($this->de), $this->utc($this->referencia, true)])->count();

        return [
            'kpis' => [
                'receita' => self::r2($receita),
                'receitaAnterior' => self::r2($anteriores->sum(fn ($v) => $v['valor'] * $v['quantidade'])),
                'unidades' => array_sum(array_column($lista, 'unidades')),
                'lucro' => self::r2(array_sum(array_map(fn ($l) => $l['lucro'] ?? 0, $lista))),
                'comandasComProduto' => self::pct($doPeriodo->pluck('comandaId')->unique()->count(), $comandas),
            ],
            'produtos' => $lista,
            'meses' => array_map(fn ($m) => [
                'mes' => $m['mes'],
                'receita' => self::r2($todos->filter(fn ($v) => $v['dia'] >= $m['de'] && $v['dia'] <= $m['ate'])->sum(fn ($v) => $v['valor'] * $v['quantidade'])),
            ], $meses),
        ];
    }

    // ================================================================ estoque

    private function estoque(): array
    {
        $produtos = $this->produtos();
        $vendidos = $this->vendidos(HistoricoDeClientes::somar($this->hoje, -(self::DIAS_MEDIA - 1)), $this->hoje)
            ->groupBy('produtoId')->map(fn ($l) => $l->sum('quantidade'));

        $lista = $produtos->map(function (Produto $p) use ($vendidos) {
            $porDia = ($vendidos[$p->id] ?? 0) / self::DIAS_MEDIA;
            $qtd = (int) $p->quantidade;
            $minimo = (int) $p->minimo;
            $dura = $porDia > 0 ? (int) floor(max(0, $qtd) / $porDia) : null;
            $comprar = $p->categoria === 'insumo'
                ? max(0, $minimo - $qtd)
                : max(0, (int) ceil(round(self::DIAS_COMPRA * $porDia, 4)) - $qtd, $minimo - $qtd);

            return [
                'id' => $p->id,
                'nome' => $p->nome,
                'categoria' => $p->categoria,
                'quantidade' => $qtd,
                'minimo' => $minimo,
                'custo' => self::r2((float) $p->custo),
                'venda' => $p->venda !== null ? self::r2((float) $p->venda) : null,
                'porDia' => round($porDia, 2),
                'dura' => $dura,
                'comprar' => $comprar,
                'situacao' => match (true) {
                    $qtd <= 0 => 'zerado',
                    $qtd < $minimo => 'abaixo',
                    $dura !== null && $dura > 90 => 'sobrando',
                    default => 'ok',
                },
            ];
        })->values();
        $ordem = ['zerado' => 0, 'abaixo' => 1, 'ok' => 2, 'sobrando' => 3];
        $lista = $lista->sortBy(fn ($p) => [$ordem[$p['situacao']], $p['dura'] ?? 99999, $p['nome']])->values();

        return [
            'kpis' => [
                'valorCusto' => self::r2($lista->sum(fn ($p) => max(0, $p['quantidade']) * $p['custo'])),
                'valorVenda' => self::r2($lista->sum(fn ($p) => max(0, $p['quantidade']) * ($p['venda'] ?? 0))),
                'abaixo' => $lista->where('situacao', 'abaixo')->count(),
                'zerados' => $lista->where('situacao', 'zerado')->count(),
                'comprarCusto' => self::r2($lista->sum(fn ($p) => $p['comprar'] * $p['custo'])),
                'produtos' => $lista->count(),
            ],
            'produtos' => $lista->all(),
            'diasMedia' => self::DIAS_MEDIA,
            'diasCompra' => self::DIAS_COMPRA,
        ];
    }

    // ================================================================= margem

    private function margem(): array
    {
        $produtos = $this->produtos()->where('categoria', 'revenda');
        $vendas = collect($this->porProduto($this->vendidos($this->de, $this->referencia), $produtos))->keyBy('id');
        $lista = $produtos->map(function (Produto $p) use ($vendas) {
            $venda = $p->venda !== null && (float) $p->venda > 0 ? (float) $p->venda : null;
            $margem = $venda !== null ? round(($venda - (float) $p->custo) / $venda * 100, 1) : null;

            return [
                'id' => $p->id,
                'nome' => $p->nome,
                'custo' => self::r2((float) $p->custo),
                'venda' => $venda !== null ? self::r2($venda) : null,
                'margem' => $margem,
                'unidades' => $vendas->get($p->id)['unidades'] ?? 0,
                'lucro' => $vendas->get($p->id)['lucro'] ?? 0.0,
                'situacao' => $venda === null ? 'sem_preco' : ($margem < self::MARGEM_BAIXA ? 'margem_baixa' : null),
            ];
        })->sortByDesc('lucro')->values();
        $vendidos = $lista->filter(fn ($p) => $p['unidades'] > 0 && $p['venda'] !== null);
        $receita = $vendidos->sum(fn ($p) => $p['venda'] * $p['unidades']);

        return [
            'kpis' => [
                'margemMedia' => $receita > 0 ? round($vendidos->sum('lucro') / $receita * 100, 1) : null,
                'semPreco' => $lista->where('situacao', 'sem_preco')->count(),
                'margemBaixa' => $lista->where('situacao', 'margem_baixa')->count(),
                'limite' => self::MARGEM_BAIXA,
            ],
            'produtos' => $lista->all(),
        ];
    }

    // ================================================================ parados

    private function parados(): array
    {
        $produtos = $this->produtos()->where('categoria', 'revenda')->filter(fn (Produto $p) => (int) $p->quantidade > 0);
        $ultimas = [];
        if ($produtos->isNotEmpty()) {
            ComandaItem::query()->toBase()
                ->join('comandas', 'comandas.id', '=', 'comanda_itens.comanda_id')
                ->where('comandas.tenant_id', $this->tenant->id)
                ->where('comandas.status', 'fechada')
                ->whereIn('comanda_itens.produto_id', $produtos->keys())
                ->groupBy('comanda_itens.produto_id')
                ->selectRaw('comanda_itens.produto_id as produto, max(comandas.fechada_em) as ultima')
                ->get()
                ->each(function (object $u) use (&$ultimas) {
                    $ultimas[$u->produto] = $this->diaLocal($u->ultima);
                });
        }
        $limite = HistoricoDeClientes::somar($this->hoje, -self::DIAS_PARADO);
        $lista = $produtos->map(function (Produto $p) use ($ultimas) {
            $ultima = $ultimas[$p->id] ?? null;
            $desde = $ultima ?? ($p->created_at ? $p->created_at->copy()->setTimezone($this->tz)->toDateString() : null);

            return [
                'id' => $p->id,
                'nome' => $p->nome,
                'quantidade' => (int) $p->quantidade,
                'custo' => self::r2((float) $p->custo),
                'parado' => self::r2((int) $p->quantidade * (float) $p->custo),
                'ultimaVenda' => $ultima,
                'dias' => $desde ? HistoricoDeClientes::entre($desde, $this->hoje) : null,
                'desde' => $desde,
            ];
        })->filter(fn ($p) => $p['desde'] !== null && $p['desde'] <= $limite)
            ->sortByDesc('parado')->values();

        return [
            'kpis' => ['produtos' => $lista->count(), 'valor' => self::r2($lista->sum('parado')), 'dias' => self::DIAS_PARADO],
            'produtos' => $lista->map(fn ($p) => array_diff_key($p, ['desde' => 1]))->all(),
        ];
    }

    // ================================================================= equipe

    private function equipe(): array
    {
        $vendidos = $this->vendidos($this->de, $this->referencia);
        $comandas = Comanda::query()->where('status', 'fechada')->whereBetween('fechada_em', [$this->utc($this->de), $this->utc($this->referencia, true)])
            ->pluck('barbeiro_id')->countBy();
        $ids = collect(array_keys($this->barbeiros()))->filter(fn ($id) => isset($comandas[$id]) || $vendidos->contains('barbeiroId', $id));
        $linhas = $ids->map(function ($id) use ($vendidos, $comandas) {
            $deles = $vendidos->where('barbeiroId', $id);

            return [
                'id' => $id,
                'nome' => $this->barbeiros()[$id] ?? '—',
                'unidades' => $deles->sum('quantidade'),
                'receita' => self::r2($deles->sum(fn ($v) => $v['valor'] * $v['quantidade'])),
                'comandas' => $comandas[$id] ?? 0,
                'comandasComProduto' => $deles->pluck('comandaId')->unique()->count(),
                'pct' => self::pct($deles->pluck('comandaId')->unique()->count(), $comandas[$id] ?? 0),
            ];
        })->sortByDesc('receita')->values();

        return ['profissionais' => $linhas->all()];
    }
}

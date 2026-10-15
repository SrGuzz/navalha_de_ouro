<?php

namespace App\Support\Relatorios;

use App\Models\Agendamento;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Comanda;
use App\Models\ComandaItem;
use Illuminate\Support\Collection;

/**
 * Relatórios › Comissões: produção e comissão de cada profissional (mesma regra
 * da tela Equipe, com os adicionais do horário), o extrato de cada um para
 * conferir, quanto cada serviço deixa para a casa e o desempenho lado a lado.
 */
class RelatoriosDeComissoes extends RelatorioDoPainel
{
    public static function relatorios(): array
    {
        return ['profissional', 'extrato', 'servico', 'desempenho'];
    }

    protected function calcular(string $relatorio): array
    {
        return match ($relatorio) {
            'profissional' => $this->porProfissional(),
            'extrato' => $this->extrato(),
            'servico' => $this->porServico(),
            'desempenho' => $this->desempenho(),
        };
    }

    /**
     * Atendimentos concluídos entre dois dias. Vai até o fim do período (e não só
     * até hoje): um horário concluído é passado, qualquer que seja a data dele.
     *
     * @return Collection<int, Agendamento>
     */
    private function concluidos(string $de, string $ate, ?string $barbeiro = null): Collection
    {
        return Agendamento::query()->where('status', 'concluido')->whereBetween('data', [$de, HistoricoDeClientes::fimDoDia($ate)])
            ->when($barbeiro, fn ($q, $id) => $q->where('barbeiro_id', $id))
            ->orderByDesc('data')->orderByDesc('inicio_min')->get();
    }

    /**
     * Cada serviço do horário com valor, % e comissão (mesma conta de Comissoes::valorEComissao).
     *
     * @return list<array{servicoId: ?string, nome: string, valor: float, pct: float, comissao: float}>
     */
    private function itensDoHorario(Agendamento $a): array
    {
        $itens = [];
        if ($a->servico_id) {
            $s = $this->servicos()->get($a->servico_id);
            $valor = (float) ($s?->preco ?? 0);
            $pct = (float) ($s?->comissao_pct ?? 0);
            $itens[] = ['servicoId' => $a->servico_id, 'nome' => (string) ($s?->nome ?? $a->servico_nome), 'valor' => $valor, 'pct' => $pct, 'comissao' => $valor * $pct / 100];
        }
        foreach ($a->adicionais() as $extra) {
            $valor = (float) ($extra['preco'] ?? 0);
            $pct = (float) ($this->servicos()->get($extra['servicoId'] ?? '')?->comissao_pct ?? 0);
            $itens[] = ['servicoId' => $extra['servicoId'] ?? null, 'nome' => (string) ($extra['nome'] ?? 'Serviço'), 'valor' => $valor, 'pct' => $pct, 'comissao' => $valor * $pct / 100];
        }

        return $itens;
    }

    /** @return array{0: float, 1: float} produção e comissão de uma lista de horários */
    private function somar(Collection $horarios): array
    {
        $prod = 0.0;
        $com = 0.0;
        foreach ($horarios as $a) {
            foreach ($this->itensDoHorario($a) as $i) {
                $prod += $i['valor'];
                $com += $i['comissao'];
            }
        }

        return [$prod, $com];
    }

    /**
     * Comissão do período sem arredondar (a do KPI de Profissionais, que
     * arredonda só a soma): quem soma unidades arredonda só no fim.
     */
    public function comissaoBruta(): float
    {
        return $this->somar($this->concluidos($this->de, $this->ate))[1];
    }

    // ============================================================ profissional

    private function porProfissional(): array
    {
        $meses = $this->meses();
        $todos = $this->concluidos($meses[0]['de'], $this->ate);
        [$antDe, $antAte] = $this->anterior();
        $anteriores = $antDe < $meses[0]['de'] ? $this->concluidos($antDe, $antAte) : $todos->filter(fn ($a) => HistoricoDeClientes::dia($a->data) >= $antDe && HistoricoDeClientes::dia($a->data) <= $antAte);
        $doPeriodo = $todos->filter(fn ($a) => HistoricoDeClientes::dia($a->data) >= $this->de);

        $ids = collect(array_keys($this->barbeirosAtivos()))->merge($doPeriodo->pluck('barbeiro_id'))->unique()->values();
        $linhas = $ids->map(function ($id) use ($doPeriodo, $anteriores, $todos, $meses) {
            $deles = $doPeriodo->where('barbeiro_id', $id);
            [$prod, $com] = $this->somar($deles);
            [$prodAnt, $comAnt] = $this->somar($anteriores->where('barbeiro_id', $id));

            return [
                'id' => $id,
                'nome' => $this->barbeiros()[$id] ?? '—',
                'atendimentos' => $deles->count(),
                'producao' => self::r2($prod),
                'comissao' => self::r2($com),
                'pct' => self::pct($com, $prod),
                'producaoAnterior' => self::r2($prodAnt),
                'comissaoAnterior' => self::r2($comAnt),
                'historico' => array_map(fn ($m) => self::r2($this->somar($todos->where('barbeiro_id', $id)
                    ->filter(fn ($a) => HistoricoDeClientes::dia($a->data) >= $m['de'] && HistoricoDeClientes::dia($a->data) <= $m['ate']))[0]), $meses),
            ];
        })->sortByDesc('comissao')->values()->all();

        [$prod, $com] = $this->somar($doPeriodo);
        [$prodAnt, $comAnt] = $this->somar($anteriores);

        return [
            'kpis' => [
                'producao' => self::r2($prod), 'comissao' => self::r2($com), 'pct' => self::pct($com, $prod),
                'casa' => self::r2($prod - $com), 'atendimentos' => $doPeriodo->count(),
                'producaoAnterior' => self::r2($prodAnt), 'comissaoAnterior' => self::r2($comAnt),
            ],
            'meses' => array_column($meses, 'mes'),
            'profissionais' => $linhas,
        ];
    }

    /** @return array<string, string> */
    private function barbeirosAtivos(): array
    {
        return Barbeiro::query()->where('ativo', true)->orderBy('nome')->pluck('nome', 'id')->all();
    }

    // ================================================================= extrato

    private function extrato(): array
    {
        $doPeriodo = $this->concluidos($this->de, $this->ate);
        $porBarbeiro = $doPeriodo->groupBy('barbeiro_id');
        $opcoes = collect($this->barbeirosAtivos())->keys()->merge($porBarbeiro->keys())->unique()
            ->map(fn ($id) => ['id' => $id, 'nome' => $this->barbeiros()[$id] ?? '—', 'atendimentos' => $porBarbeiro->get($id)?->count() ?? 0])
            ->sortBy('nome')->values();
        $pedido = $this->opcoes['profissional'] ?? null;
        $escolhido = $opcoes->firstWhere('id', $pedido)['id']
            ?? $opcoes->sortByDesc('atendimentos')->first()['id'] ?? null;

        $horarios = $escolhido ? ($porBarbeiro->get($escolhido) ?? collect()) : collect();
        $linhas = $horarios->map(function (Agendamento $a) {
            $itens = $this->itensDoHorario($a);

            return [
                'id' => $a->id,
                'data' => HistoricoDeClientes::dia($a->data),
                'inicioMin' => (int) $a->inicio_min,
                'clienteId' => $a->cliente_id,
                'cliente' => $a->cliente_nome,
                'plano' => (bool) $a->assinante && $a->forma_pagamento === 'plano',
                'itens' => array_map(fn ($i) => [...$i, 'valor' => self::r2($i['valor']), 'comissao' => self::r2($i['comissao'])], $itens),
                'valor' => self::r2(array_sum(array_column($itens, 'valor'))),
                'comissao' => self::r2(array_sum(array_column($itens, 'comissao'))),
            ];
        })->values();

        return [
            'profissionais' => $opcoes->all(),
            'profissional' => $escolhido,
            'totais' => [
                'atendimentos' => $linhas->count(),
                'producao' => self::r2($linhas->sum('valor')),
                'comissao' => self::r2($linhas->sum('comissao')),
                'peloPlano' => $linhas->where('plano', true)->count(),
            ],
            'linhas' => $linhas->all(),
        ];
    }

    // ================================================================= servico

    private function porServico(): array
    {
        $porServico = [];
        foreach ($this->concluidos($this->de, $this->ate) as $a) {
            foreach ($this->itensDoHorario($a) as $i) {
                $chave = $i['servicoId'] ?? $i['nome'];
                $porServico[$chave] ??= ['servicoId' => $i['servicoId'], 'nome' => $this->servicos()->get($i['servicoId'] ?? '')?->nome ?? $i['nome'], 'quantidade' => 0, 'producao' => 0.0, 'comissao' => 0.0];
                $porServico[$chave]['quantidade']++;
                $porServico[$chave]['producao'] += $i['valor'];
                $porServico[$chave]['comissao'] += $i['comissao'];
            }
        }
        $lista = array_values(array_map(fn ($s) => [
            ...$s,
            'producao' => self::r2($s['producao']),
            'comissao' => self::r2($s['comissao']),
            'casa' => self::r2($s['producao'] - $s['comissao']),
            'pct' => self::pct($s['comissao'], $s['producao']),
        ], $porServico));
        usort($lista, fn ($a, $b) => $b['casa'] <=> $a['casa']);

        return ['servicos' => $lista];
    }

    // ============================================================= desempenho

    private function desempenho(): array
    {
        $doPeriodo = $this->concluidos($this->de, $this->ate);
        $ocupacao = (new RelatoriosDeOcupacao($this->tenant, $this->de, $this->ate))->gerar('taxa')['porProfissional'];
        $ocupacao = collect($ocupacao)->keyBy('id');
        $clientes = new RelatoriosDeClientes($this->tenant, $this->de, $this->ate);
        [, , $retorno] = $clientes->retornoDosNovos(60, HistoricoDeClientes::somar($this->referencia, -240), HistoricoDeClientes::somar($this->referencia, -60));
        $notas = Avaliacao::query()->whereBetween('created_at', [$this->utc($this->de), $this->utc($this->referencia, true)])
            ->get(['barbeiro_id', 'estrelas'])->groupBy('barbeiro_id');
        $faltas = Agendamento::query()->where('status', 'noshow')->whereBetween('data', [$this->de, HistoricoDeClientes::fimDoDia($this->ate)])
            ->pluck('barbeiro_id')->countBy();

        $comandas = Comanda::query()->where('status', 'fechada')
            ->whereBetween('fechada_em', [$this->utc($this->de), $this->utc($this->referencia, true)])->pluck('barbeiro_id', 'id');
        $produtos = [];
        foreach (array_chunk($comandas->keys()->all(), 500) as $lote) {
            ComandaItem::query()->whereIn('comanda_id', $lote)->where('tipo', 'produto')->get(['comanda_id', 'valor', 'quantidade'])
                ->each(function ($i) use (&$produtos, $comandas) {
                    $b = (string) $comandas[$i->comanda_id];
                    $produtos[$b] = [($produtos[$b][0] ?? 0) + $i->quantidade, ($produtos[$b][1] ?? 0) + $i->valor * $i->quantidade];
                });
        }

        $linhas = collect($this->barbeirosAtivos())->map(function ($nome, $id) use ($doPeriodo, $ocupacao, $retorno, $notas, $faltas, $produtos) {
            $deles = $doPeriodo->where('barbeiro_id', $id);
            [$prod] = $this->somar($deles);
            $nota = $notas->get($id);

            return [
                'id' => $id,
                'nome' => $nome,
                'atendimentos' => $deles->count(),
                'producao' => self::r2($prod),
                'ticket' => $deles->count() ? self::r2($prod / $deles->count()) : null,
                'ocupacao' => $ocupacao->get($id)['pct'] ?? null,
                'retorno' => isset($retorno[$id]) ? self::pct($retorno[$id][0], $retorno[$id][1]) : null,
                'novos' => $retorno[$id][1] ?? 0,
                'nota' => $nota && $nota->count() ? round($nota->avg('estrelas'), 1) : null,
                'avaliacoes' => $nota?->count() ?? 0,
                'faltas' => $faltas[$id] ?? 0,
                'produtosUnidades' => (int) ($produtos[$id][0] ?? 0),
                'produtosReceita' => self::r2($produtos[$id][1] ?? 0),
            ];
        })->values()->all();

        return ['profissionais' => $linhas];
    }
}

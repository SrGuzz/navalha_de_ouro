<?php

namespace App\Support\Tenant;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Servico;
use Illuminate\Support\Collection;

/**
 * Comissão dos profissionais no período: atendimentos concluídos × % de
 * comissão de cada serviço (inclusive os adicionais do mesmo horário).
 * Avulso e assinatura separam o valor dos serviços pela forma de cobrança;
 * a comissão incide nos dois. Mesma regra para a tela de Equipe e Relatórios.
 */
class Comissoes
{
    /**
     * @return list<array{barbeiroId: string, nome: string, atendimentos: int, avulso: float, assinatura: float, percentual: float, total: float}>
     */
    public static function porBarbeiro(string $de, string $ate, ?string $somenteBarbeiroId = null): array
    {
        $servicos = Servico::withTrashed()->get(['id', 'preco', 'comissao_pct'])->keyBy('id');
        $concluidos = Agendamento::where('status', 'concluido')
            ->whereBetween('data', [$de, $ate])
            ->when($somenteBarbeiroId, fn ($q, $id) => $q->where('barbeiro_id', $id))
            ->get(['barbeiro_id', 'servico_id', 'assinante', 'servicos_adicionais']);

        // Profissionais ativos aparecem mesmo sem atendimento no período.
        $linhas = [];
        $barbeiros = Barbeiro::query()
            ->when($somenteBarbeiroId, fn ($q, $id) => $q->whereKey($id), fn ($q) => $q->where('ativo', true))
            ->orderBy('nome')->get(['id', 'nome']);
        foreach ($barbeiros as $b) {
            $linhas[$b->id] = ['barbeiroId' => $b->id, 'nome' => $b->nome, 'atendimentos' => 0, 'avulso' => 0.0, 'assinatura' => 0.0, 'total' => 0.0];
        }

        foreach ($concluidos as $a) {
            if (! isset($linhas[$a->barbeiro_id])) {
                $nome = Barbeiro::whereKey($a->barbeiro_id)->value('nome') ?? '—';
                $linhas[$a->barbeiro_id] = ['barbeiroId' => (string) $a->barbeiro_id, 'nome' => $nome, 'atendimentos' => 0, 'avulso' => 0.0, 'assinatura' => 0.0, 'total' => 0.0];
            }
            [$valor, $comissao] = self::valorEComissao($a, $servicos);
            $linha = &$linhas[$a->barbeiro_id];
            $linha['atendimentos']++;
            // Pelo plano, só o que o plano cobriu vai para "assinatura"; extras pagos são avulsos.
            $avulsoDoPlano = $a->assinante
                ? array_sum(array_map(fn ($e) => ($e['plano'] ?? false) === true ? 0 : (float) ($e['preco'] ?? 0), $a->adicionais()))
                : 0.0;
            $linha['assinatura'] += $a->assinante ? $valor - $avulsoDoPlano : 0;
            $linha['avulso'] += $a->assinante ? $avulsoDoPlano : $valor;
            $linha['total'] += $comissao;
            unset($linha);
        }

        return array_values(array_map(function (array $l) {
            $base = $l['avulso'] + $l['assinatura'];

            return [
                ...$l,
                'avulso' => round($l['avulso'], 2),
                'assinatura' => round($l['assinatura'], 2),
                'total' => round($l['total'], 2),
                'percentual' => $base > 0 ? round($l['total'] / $base * 100, 1) : 0.0,
            ];
        }, $linhas));
    }

    /**
     * Valor dos serviços do horário e a comissão sobre eles.
     *
     * @param  Collection<string, Servico>  $servicos
     * @return array{0: float, 1: float}
     */
    public static function valorEComissao(Agendamento $a, $servicos): array
    {
        $principal = $a->servico_id ? $servicos->get($a->servico_id) : null;
        $valor = (float) ($principal?->preco ?? 0);
        $comissao = $valor * (float) ($principal?->comissao_pct ?? 0) / 100;

        foreach ($a->adicionais() as $extra) {
            $preco = (float) ($extra['preco'] ?? 0);
            $valor += $preco;
            $comissao += $preco * (float) ($servicos->get($extra['servicoId'] ?? '')?->comissao_pct ?? 0) / 100;
        }

        return [$valor, $comissao];
    }
}

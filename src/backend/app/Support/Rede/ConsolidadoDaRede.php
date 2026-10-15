<?php

namespace App\Support\Rede;

use App\Enums\TenantStatus;
use App\Models\Organization;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Relatorios\RelatorioDoPainel;
use App\Support\Relatorios\RelatoriosDeAssinaturas;
use App\Support\Relatorios\RelatoriosDeComissoes;
use App\Support\Relatorios\RelatoriosDeFaturamento;
use App\Support\Relatorios\RelatoriosDeOcupacao;

/**
 * Relatório consolidado da rede: uma linha por unidade ativa e o total. Cada
 * número vem da mesma regra do relatório da própria unidade:
 *  - faturamento, vendas e ticket médio: Faturamento › Resumo (Recebimentos);
 *  - minutos disponíveis/vendidos e ocupação: Ocupação › Taxa (Capacidade);
 *  - comissões: Comissões › Profissionais (o KPI, sem somar arredondados);
 *  - MRR e assinaturas ativas: Assinaturas › Recorrente (situação atual).
 *
 * Cada unidade é calculada dentro de `CurrentTenant::run($unidade)`: as
 * consultas passam pelo TenantScope dela, nunca por uma consulta global.
 * A linha de cada unidade mostra os números como o relatório dela; o total
 * soma os brutos (sem arredondar), recalcula ticket e ocupação (nunca a
 * média dos percentuais) e só então arredonda. Os dias são os do fuso de cada unidade; com fusos diferentes
 * na rede não há total (os mesmos dias seriam horários diferentes).
 * Só números: nenhum dado de cliente, profissional ou nota sai daqui.
 */
class ConsolidadoDaRede
{
    /** @return array<string, mixed> */
    public function gerar(Organization $rede, string $de, string $ate): array
    {
        // Tenant não tem TenantScope: o filtro é a rede, explicitamente.
        $unidades = Tenant::query()
            ->where('organization_id', $rede->id)
            ->where('status', TenantStatus::Active)
            ->orderBy('nome')
            ->get();

        $linhas = [];
        $brutos = [];
        foreach ($unidades as $unidade) {
            [$linhas[], $brutos[]] = app(CurrentTenant::class)->run($unidade, fn () => $this->daUnidade($rede, $unidade, $de, $ate));
        }

        $fusos = array_values(array_unique(array_column($linhas, 'timezone')));
        $fusoUnico = count($fusos) <= 1;

        return [
            'periodo' => ['de' => $de, 'ate' => $ate],
            'rede' => ['id' => $rede->id, 'nome' => $rede->nome],
            'fusoUnico' => $fusoUnico,
            'fuso' => $fusoUnico ? ($fusos[0] ?? null) : null,
            'unidades' => $linhas,
            'total' => $fusoUnico ? $this->total($brutos) : null,
        ];
    }

    /**
     * @return array{0: array<string, mixed>, 1: array<string, int|float>}
     */
    private function daUnidade(Organization $rede, Tenant $unidade, string $de, string $ate): array
    {
        $faturamento = (new RelatoriosDeFaturamento($unidade, $de, $ate))->totais();
        $minutos = (new RelatoriosDeOcupacao($unidade, $de, $ate))->minutos();
        $assinaturas = (new RelatoriosDeAssinaturas($unidade, $de, $ate))->mrrAtual();
        // Como em Relatórios › Comissões: concluídos até o fim do período.
        $comissoes = (new RelatoriosDeComissoes($unidade, $de, $ate))->comissaoBruta();

        $bruto = [
            'faturamento' => (float) $faturamento['receitaBruta'],
            'vendas' => (int) $faturamento['vendas'],
            'baseDoTicket' => (float) $faturamento['baseDoTicketBruta'],
            'minutosDisponiveis' => (int) $minutos['disponivel'],
            'minutosVendidos' => (int) $minutos['vendido'],
            'comissoes' => (float) $comissoes,
            'mrr' => (float) $assinaturas['mrr'],
            'assinaturasAtivas' => (int) $assinaturas['ativas'],
        ];

        return [[
            'id' => $unidade->id,
            'nome' => $unidade->nome,
            'matriz' => $unidade->id === $rede->primary_tenant_id,
            'timezone' => $unidade->timezone ?: config('tenant.timezone'),
            ...$this->numeros($bruto),
            // Faturamento e ticket exatamente como o Resumo da unidade mostra.
            'faturamento' => $faturamento['receita'],
            'ticketMedio' => $faturamento['ticketMedio'],
        ], $bruto];
    }

    /**
     * @param  list<array<string, int|float>>  $brutos
     * @return array<string, int|float|null>
     */
    private function total(array $brutos): array
    {
        $soma = [];
        foreach (['faturamento', 'vendas', 'baseDoTicket', 'minutosDisponiveis', 'minutosVendidos', 'comissoes', 'mrr', 'assinaturasAtivas'] as $campo) {
            $soma[$campo] = array_sum(array_column($brutos, $campo));
        }

        return $this->numeros($soma);
    }

    /**
     * @param  array<string, int|float>  $b
     * @return array<string, int|float|null>
     */
    private function numeros(array $b): array
    {
        return [
            'faturamento' => round((float) $b['faturamento'], 2),
            'vendas' => (int) $b['vendas'],
            'ticketMedio' => RelatoriosDeFaturamento::ticketMedio((float) $b['baseDoTicket'], (int) $b['vendas']),
            'minutosDisponiveis' => (int) $b['minutosDisponiveis'],
            'minutosVendidos' => (int) $b['minutosVendidos'],
            'ocupacao' => RelatorioDoPainel::pct((int) $b['minutosVendidos'], (int) $b['minutosDisponiveis']),
            'comissoes' => round((float) $b['comissoes'], 2),
            'mrr' => round((float) $b['mrr'], 2),
            'assinaturasAtivas' => (int) $b['assinaturasAtivas'],
        ];
    }
}

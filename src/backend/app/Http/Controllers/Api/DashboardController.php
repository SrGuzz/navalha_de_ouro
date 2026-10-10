<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentStatus;
use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Barbeiro;
use App\Models\Comanda;
use App\Models\ComandaPagamento;
use App\Models\ListaEspera;
use App\Models\Plano;
use App\Models\Produto;
use App\Models\ScheduleException;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Visão geral da unidade com os números reais do banco, no fuso da barbearia.
 * Faturamento = pagamentos registrados no caixa (avulso) + cobranças pagas das
 * assinaturas dos clientes (mesma base dos Relatórios).
 */
class DashboardController extends Controller
{
    /** Bloqueio não é atendimento; cancelado não chegou a acontecer. */
    private const NAO_ATENDIMENTO = ['bloqueio', 'cancelado'];

    public function index()
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $tz = app(CurrentTenant::class)->timezone();
        $agora = Carbon::now($tz);
        $hoje = $agora->toDateString();
        $inicioMes = $agora->copy()->startOfMonth();
        // Mesmo trecho do mês anterior (dia 1 até o dia de hoje), para comparar.
        $inicioAnterior = $inicioMes->copy()->subMonthNoOverflow();
        $fimAnterior = $inicioAnterior->copy()->addDays($agora->day - 1)->min($inicioMes->copy()->subDay());

        // Receita por dia local (avulso no caixa e assinaturas pagas).
        $avulsoPorDia = $this->porDia(
            ComandaPagamento::where('created_at', '>=', $inicioAnterior->copy()->subDays(31)->utc())->get(['valor', 'created_at']),
            'created_at', 'valor', $tz,
        );
        $assinaturaPorDia = $this->porDia(
            AssinaturaCobranca::where('status', PaymentStatus::Paid)->whereNotNull('paid_at')
                ->where('paid_at', '>=', $inicioAnterior->copy()->subDays(31)->utc())->get(['amount', 'paid_at']),
            'paid_at', 'amount', $tz,
        );
        $somar = fn (array $porDia, Carbon $de, Carbon $ate) => array_sum(array_filter(
            $porDia,
            fn ($dia) => $dia >= $de->toDateString() && $dia <= $ate->toDateString(),
            ARRAY_FILTER_USE_KEY,
        ));

        $avulsoMes = $somar($avulsoPorDia, $inicioMes, $agora);
        $faturamentoMes = $avulsoMes + $somar($assinaturaPorDia, $inicioMes, $agora);
        $faturamentoAnterior = $somar($avulsoPorDia, $inicioAnterior, $fimAnterior) + $somar($assinaturaPorDia, $inicioAnterior, $fimAnterior);
        $comandasPagasMes = Comanda::where('status', 'fechada')->where('fechada_em', '>=', $inicioMes->copy()->utc())->count();

        $serie = [];
        for ($d = $agora->copy()->subDays(29)->startOfDay(); $d->lte($agora); $d->addDay()) {
            $dia = $d->toDateString();
            $serie[] = ['data' => $dia, 'avulso' => round($avulsoPorDia[$dia] ?? 0, 2), 'assinaturas' => round($assinaturaPorDia[$dia] ?? 0, 2)];
        }

        $ativas = Assinatura::where('status', 'ativo')->get();

        return response()->json([
            'kpis' => [
                'faturamentoMes' => round($faturamentoMes, 2),
                'faturamentoMesAnterior' => round($faturamentoAnterior, 2),
                'mrr' => round($ativas->sum(fn (Assinatura $a) => $this->mensal($a)), 2),
                'assinantesAtivos' => $ativas->count(),
                'novosAssinantesMes' => $ativas->filter(fn ($a) => $a->created_at && $a->created_at->gte($inicioMes))->count(),
                'agendamentosHoje' => Agendamento::whereDate('data', $hoje)->whereNotIn('status', self::NAO_ATENDIMENTO)->count(),
                'concluidosHoje' => Agendamento::whereDate('data', $hoje)->where('status', 'concluido')->count(),
                'ocupacaoHoje' => $this->ocupacao($tenant, $agora),
                'taxaNoShow30d' => $this->taxaNoShow($agora->copy()->subDays(29)->toDateString(), $hoje),
                'taxaNoShowAnterior' => $this->taxaNoShow($agora->copy()->subDays(59)->toDateString(), $agora->copy()->subDays(30)->toDateString()),
                'ticketMedio' => $comandasPagasMes > 0 ? round($avulsoMes / $comandasPagasMes, 2) : null,
            ],
            'serie' => $serie,
            'topServicos' => $this->topServicos($agora->copy()->subDays(29)->toDateString(), $hoje),
            'alertas' => $this->alertas($hoje),
        ]);
    }

    /**
     * @param  Collection<int, mixed>  $linhas
     * @return array<string, float>
     */
    private function porDia(Collection $linhas, string $campoData, string $campoValor, string $tz): array
    {
        $porDia = [];
        foreach ($linhas as $l) {
            $dia = Carbon::parse($l->{$campoData})->setTimezone($tz)->toDateString();
            $porDia[$dia] = ($porDia[$dia] ?? 0) + (float) $l->{$campoValor};
        }

        return $porDia;
    }

    private function mensal(Assinatura $a): float
    {
        $plan = Plano::withTrashed()->find($a->plano_id);
        $price = (float) ($a->contracted_price ?? $plan?->preco_mensal ?? 0);

        return match ($a->billing_cycle ?: $plan?->ciclo) {
            'trimestral' => $price / 3,
            'anual' => $price / 12,
            default => $price,
        };
    }

    /** No-show sobre os atendimentos que deveriam ter acontecido (concluído + falta). */
    private function taxaNoShow(string $de, string $ate): ?float
    {
        $base = Agendamento::whereBetween('data', [$de, $ate])->whereIn('status', ['concluido', 'noshow']);
        $total = (clone $base)->count();

        return $total > 0 ? round((clone $base)->where('status', 'noshow')->count() / $total * 100, 1) : null;
    }

    /**
     * Minutos marcados ÷ minutos de trabalho de hoje (expediente da barbearia ∩
     * escala do profissional, sem intervalo e sem quem está de folga o dia todo).
     */
    private function ocupacao(Tenant $tenant, Carbon $agora): ?float
    {
        $diaSemana = $agora->dayOfWeek;
        $func = $tenant->horarioDoDia($diaSemana);
        $hoje = $agora->toDateString();
        if (! $func['aberto']
            || ScheduleException::whereDate('data', $hoje)->whereNull('barbeiro_id')->where('dia_inteiro', true)->exists()) {
            return null;
        }
        $deFolga = ScheduleException::whereDate('data', $hoje)->whereNotNull('barbeiro_id')->where('dia_inteiro', true)->pluck('barbeiro_id')->all();

        $disponivel = 0;
        $ids = [];
        foreach (Barbeiro::where('ativo', true)->get() as $b) {
            if (! $b->trabalhaEm($diaSemana) || in_array($b->id, $deFolga, true)) {
                continue;
            }
            $inicio = max((int) $func['inicioMin'], (int) $b->inicio_min);
            $fim = min((int) $func['fimMin'], (int) $b->fim_min);
            $minutos = max(0, $fim - $inicio);
            if ($b->temIntervalo()) {
                $minutos -= max(0, min($fim, (int) $b->intervalo_fim_min) - max($inicio, (int) $b->intervalo_inicio_min));
            }
            if ($minutos > 0) {
                $disponivel += $minutos;
                $ids[] = $b->id;
            }
        }
        if ($disponivel === 0) {
            return null;
        }

        $marcado = (int) Agendamento::whereDate('data', $hoje)->whereIn('barbeiro_id', $ids)
            ->whereNotIn('status', [...self::NAO_ATENDIMENTO, 'noshow'])->sum('duracao_min');

        return round(min(100, $marcado / $disponivel * 100), 1);
    }

    /** @return list<array{nome: string, qtd: int}> */
    private function topServicos(string $de, string $ate): array
    {
        $contagem = [];
        $agendamentos = Agendamento::whereBetween('data', [$de, $ate])->where('status', 'concluido')
            ->with('servico:id,nome')->get(['servico_id', 'servico_nome', 'servicos_adicionais']);
        foreach ($agendamentos as $a) {
            // Corte + Barba conta um de cada.
            $nomes = [$a->servico?->nome ?? $a->servico_nome, ...array_column($a->adicionais(), 'nome')];
            foreach (array_filter($nomes) as $nome) {
                $contagem[$nome] = ($contagem[$nome] ?? 0) + 1;
            }
        }
        arsort($contagem);
        $top = array_slice($contagem, 0, 5, true);

        return array_map(fn ($nome) => ['nome' => (string) $nome, 'qtd' => $top[$nome]], array_keys($top));
    }

    /** @return list<array{tipo: string, titulo: string, descricao: string, path: string}> */
    private function alertas(string $hoje): array
    {
        $alertas = [];

        $estoque = Produto::whereColumn('quantidade', '<', 'minimo')->orderBy('nome')->pluck('nome');
        if ($estoque->isNotEmpty()) {
            $alertas[] = [
                'tipo' => 'critico',
                'titulo' => $estoque->count() === 1 ? 'Estoque baixo — 1 produto' : "Estoque baixo — {$estoque->count()} produtos",
                'descricao' => $estoque->take(3)->implode(', ').($estoque->count() > 3 ? ' e outros' : '').' abaixo do mínimo.',
                'path' => '/admin/estoque',
            ];
        }

        $inadimplentes = Assinatura::where('status', 'inadimplente')->with('cliente:id,nome')->get();
        if ($inadimplentes->isNotEmpty()) {
            $nomes = $inadimplentes->map(fn ($a) => $a->cliente?->nome)->filter()->take(3)->implode(', ');
            $alertas[] = [
                'tipo' => 'atencao',
                'titulo' => $inadimplentes->count() === 1 ? '1 assinatura inadimplente' : "{$inadimplentes->count()} assinaturas inadimplentes",
                'descricao' => $nomes !== '' ? "Cobrança pendente: {$nomes}." : 'Há cobranças de assinatura não pagas.',
                'path' => '/admin/assinaturas',
            ];
        }

        $aguardando = Agendamento::whereDate('data', '>=', $hoje)->where('status', 'aguardando_pagamento')->count();
        if ($aguardando > 0) {
            $alertas[] = [
                'tipo' => 'info',
                'titulo' => $aguardando === 1 ? '1 horário aguardando PIX' : "{$aguardando} horários aguardando PIX",
                'descricao' => 'Reservados, mas o pagamento ainda não entrou.',
                'path' => '/admin/agenda',
            ];
        }

        $espera = ListaEspera::whereDate('data', $hoje)->whereIn('status', ListaEspera::ATIVOS)->count();
        if ($espera > 0) {
            $alertas[] = [
                'tipo' => 'info',
                'titulo' => $espera === 1 ? '1 cliente na lista de espera hoje' : "{$espera} clientes na lista de espera hoje",
                'descricao' => 'Se alguém desmarcar, eles são avisados por e-mail.',
                'path' => '/admin/agenda',
            ];
        }

        return $alertas;
    }
}

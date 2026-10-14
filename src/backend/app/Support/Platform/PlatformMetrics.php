<?php

namespace App\Support\Platform;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Enums\TenantStatus;
use App\Models\PlatformMetricSnapshot;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Indicadores da plataforma. Dois tipos:
 *  - EVENTOS com data (tenant criado, trial iniciado, cancelamento, fatura
 *    emitida/paga): têm histórico completo, agrupados por dia ou mês;
 *  - ESTADO (MRR, assinaturas e tenants por status): o banco guarda só o atual,
 *    então o histórico vem das fotos diárias (PlatformMetricSnapshot). O período
 *    corrente usa sempre o valor ao vivo.
 */
class PlatformMetrics
{
    private const MESES = ['', 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

    /** Retrato atual — mesmo formato do endpoint /dashboard (e da foto diária). */
    public function atual(): array
    {
        $subsPorStatus = SaasSubscription::query()
            ->select('status', DB::raw('count(*) as total'))
            ->groupBy('status')->pluck('total', 'status');

        $invoicesPorStatus = SaasInvoice::query()
            ->select('status', DB::raw('count(*) as total'))
            ->groupBy('status')->pluck('total', 'status');

        $tenants = Tenant::where('is_system', false)
            ->select('status', DB::raw('count(*) as total'))
            ->groupBy('status')->pluck('total', 'status');

        return [
            'tenants' => [
                'total' => (int) $tenants->sum(),
                'ativos' => (int) ($tenants[TenantStatus::Active->value] ?? 0),
                'inativos' => (int) ($tenants[TenantStatus::Inactive->value] ?? 0),
                'suspensos' => (int) ($tenants[TenantStatus::Suspended->value] ?? 0),
                'cancelados' => (int) ($tenants[TenantStatus::Canceled->value] ?? 0),
            ],
            'subscriptions' => [
                'total' => (int) $subsPorStatus->sum(),
                'trialing' => (int) ($subsPorStatus[SaasSubscriptionStatus::Trialing->value] ?? 0),
                'active' => (int) ($subsPorStatus[SaasSubscriptionStatus::Active->value] ?? 0),
                'pastDue' => (int) ($subsPorStatus[SaasSubscriptionStatus::PastDue->value] ?? 0),
                'suspended' => (int) ($subsPorStatus[SaasSubscriptionStatus::Suspended->value] ?? 0),
                'canceled' => (int) ($subsPorStatus[SaasSubscriptionStatus::Canceled->value] ?? 0),
            ],
            'invoices' => [
                'pending' => (int) ($invoicesPorStatus[SaasInvoiceStatus::Pending->value] ?? 0),
                'paid' => (int) ($invoicesPorStatus[SaasInvoiceStatus::Paid->value] ?? 0),
            ],
            'saasPlans' => SaasPlan::count(),
            // MRR: assinaturas ativas × valor cobrado (combinado ou preço do plano; anual normalizado p/ mês).
            'mrr' => $this->mrr(),
        ];
    }

    /** Grava (ou atualiza) a foto do dia corrente, no fuso da plataforma. */
    public function registrarFotoDoDia(): PlatformMetricSnapshot
    {
        return PlatformMetricSnapshot::updateOrCreate(
            ['date' => Carbon::now($this->fuso())->toDateString()],
            ['metrics' => $this->atual()],
        );
    }

    /**
     * Séries para os gráficos: últimos 30 dias (dia) ou 12 meses (mes).
     *
     * @return array<string, mixed>
     */
    public function series(string $granularidade): array
    {
        $porMes = $granularidade === 'mes';
        $fuso = $this->fuso();
        $agora = Carbon::now($fuso);
        $formato = $porMes ? 'Y-m' : 'Y-m-d';

        $buckets = [];
        for ($i = $porMes ? 11 : 29; $i >= 0; $i--) {
            $ini = $porMes ? $agora->copy()->startOfMonth()->subMonthsNoOverflow($i) : $agora->copy()->startOfDay()->subDays($i);
            $buckets[] = [
                'chave' => $ini->format($formato),
                'label' => $porMes ? self::MESES[$ini->month].'/'.$ini->format('y') : $ini->format('d/m'),
                'ini' => $ini,
            ];
        }
        $n = count($buckets);
        $indice = array_flip(array_column($buckets, 'chave'));
        $inicio = $buckets[0]['ini']->copy()->setTimezone(config('app.timezone'));
        $fim = ($porMes ? $agora->copy()->endOfMonth() : $agora->copy()->endOfDay())->setTimezone(config('app.timezone'));
        $bucketDe = fn (?Carbon $t) => $t ? ($indice[$t->copy()->setTimezone($fuso)->format($formato)] ?? null) : null;
        $zeros = array_fill(0, $n, 0);

        // ---- eventos (histórico completo)
        $tenantsNovos = $zeros;
        foreach (Tenant::where('is_system', false)->whereBetween('created_at', [$inicio, $fim])->pluck('created_at') as $t) {
            if (($i = $bucketDe(Carbon::parse($t))) !== null) {
                $tenantsNovos[$i]++;
            }
        }
        $acumulado = Tenant::where('is_system', false)->where('created_at', '<', $inicio)->count();
        $tenantsTotal = [];
        foreach ($tenantsNovos as $novos) {
            $tenantsTotal[] = $acumulado += $novos;
        }

        $trialsIniciados = $zeros;
        foreach (SaasSubscription::whereNotNull('trial_ends_at')->whereBetween('created_at', [$inicio, $fim])->get(['created_at']) as $s) {
            if (($i = $bucketDe($s->created_at)) !== null) {
                $trialsIniciados[$i]++;
            }
        }
        $cancelamentos = $zeros;
        foreach (SaasSubscription::whereBetween('cancelled_at', [$inicio, $fim])->get(['cancelled_at']) as $s) {
            if (($i = $bucketDe($s->cancelled_at)) !== null) {
                $cancelamentos[$i]++;
            }
        }

        $faturasEmitidas = $zeros;
        foreach (SaasInvoice::whereBetween('created_at', [$inicio, $fim])->get(['created_at', 'amount']) as $f) {
            if (($i = $bucketDe($f->created_at)) !== null) {
                $faturasEmitidas[$i] = round($faturasEmitidas[$i] + (float) $f->amount, 2);
            }
        }
        $faturasPagas = $zeros;
        foreach (SaasInvoice::whereBetween('paid_at', [$inicio, $fim])->get(['paid_at', 'amount']) as $f) {
            if (($i = $bucketDe($f->paid_at)) !== null) {
                $faturasPagas[$i] = round($faturasPagas[$i] + (float) $f->amount, 2);
            }
        }

        // ---- estado (fotos diárias; o período corrente é ao vivo)
        $fotos = array_fill(0, $n, null);
        $snapshots = PlatformMetricSnapshot::whereBetween('date', [
            $buckets[0]['ini']->toDateString(), $agora->toDateString(),
        ])->orderBy('date')->get();
        foreach ($snapshots as $s) {
            $i = $indice[Carbon::parse($s->date)->format($formato)] ?? null;
            if ($i !== null) {
                $fotos[$i] = $s->metrics; // em "mês", fica a última foto do mês
            }
        }
        $atual = $this->atual();
        $fotos[$n - 1] = $atual;
        $estado = fn (callable $ler) => array_map(fn ($f) => $f === null ? null : $ler($f), $fotos);

        return [
            'granularidade' => $porMes ? 'mes' : 'dia',
            'buckets' => array_map(fn ($b) => ['chave' => $b['chave'], 'label' => $b['label']], $buckets),
            'series' => [
                'tenantsNovos' => $tenantsNovos,
                'tenantsTotal' => $tenantsTotal,
                'trialsIniciados' => $trialsIniciados,
                'cancelamentos' => $cancelamentos,
                'faturasEmitidas' => $faturasEmitidas,
                'faturasPagas' => $faturasPagas,
                'mrr' => $estado(fn ($f) => (float) $f['mrr']),
                'assinaturasAtivas' => $estado(fn ($f) => $f['subscriptions']['active']),
                'trials' => $estado(fn ($f) => $f['subscriptions']['trialing']),
                'pastDue' => $estado(fn ($f) => $f['subscriptions']['pastDue']),
                'suspensas' => $estado(fn ($f) => $f['subscriptions']['suspended']),
                'tenantsAtivos' => $estado(fn ($f) => $f['tenants']['ativos']),
                'tenantsInativos' => $estado(fn ($f) => $f['tenants']['inativos']),
                'tenantsSuspensos' => $estado(fn ($f) => $f['tenants']['suspensos']),
                'tenantsCancelados' => $estado(fn ($f) => $f['tenants']['cancelados']),
            ],
            // Desde quando há foto diária (os gráficos de estado só têm histórico a partir daí).
            'historicoDesde' => PlatformMetricSnapshot::min('date'),
            'atual' => $atual,
            'porPlano' => $this->assinaturasPorPlano(),
        ];
    }

    /** Assinaturas vigentes (trial, ativa, em atraso) por plano. */
    private function assinaturasPorPlano(): array
    {
        return SaasPlan::query()
            ->leftJoin('saas_subscriptions', function ($j) {
                $j->on('saas_subscriptions.saas_plan_id', '=', 'saas_plans.id')
                    ->whereIn('saas_subscriptions.status', [
                        SaasSubscriptionStatus::Trialing->value,
                        SaasSubscriptionStatus::Active->value,
                        SaasSubscriptionStatus::PastDue->value,
                    ]);
            })
            ->groupBy('saas_plans.id', 'saas_plans.nome')
            ->orderByDesc(DB::raw('count(saas_subscriptions.id)'))
            ->orderBy('saas_plans.nome')
            ->get(['saas_plans.nome', DB::raw('count(saas_subscriptions.id) as total')])
            ->map(fn ($r) => ['plano' => $r->nome, 'assinaturas' => (int) $r->total])
            ->all();
    }

    /** Receita recorrente mensal estimada, por agregação no banco. */
    private function mrr(): string
    {
        $valor = SaasSubscription::query()
            ->join('saas_plans', 'saas_plans.id', '=', 'saas_subscriptions.saas_plan_id')
            ->where('saas_subscriptions.status', SaasSubscriptionStatus::Active->value)
            // Valor combinado com a AW Code substitui o preço do plano.
            ->selectRaw("COALESCE(SUM(CASE WHEN saas_plans.billing_interval = 'yearly' THEN COALESCE(saas_subscriptions.contracted_price, saas_plans.preco) / 12 ELSE COALESCE(saas_subscriptions.contracted_price, saas_plans.preco) END), 0) as mrr")
            ->value('mrr');

        return number_format((float) $valor, 2, '.', '');
    }

    private function fuso(): string
    {
        return (string) config('tenant.timezone', 'America/Sao_Paulo');
    }
}

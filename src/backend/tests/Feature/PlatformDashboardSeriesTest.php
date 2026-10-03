<?php

namespace Tests\Feature;

use App\Enums\UserType;
use App\Models\PlatformMetricSnapshot;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Painel da plataforma com gráficos: séries por dia/mês e foto diária. */
class PlatformDashboardSeriesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // O tenant padrão dos testes nasce "agora"; fixa antes da janela analisada.
        $this->tenant->forceFill(['created_at' => '2026-01-01 10:00:00'])->saveQuietly();
        $this->travelTo(Carbon::parse('2026-10-15 15:00:00', 'America/Sao_Paulo'));
    }

    private function comoAdmin(): void
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        Sanctum::actingAs($admin);
        app(CurrentTenant::class)->forget();
    }

    private function plano(): SaasPlan
    {
        return SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '99.90', 'billing_interval' => 'monthly',
            'trial_days' => 14, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
    }

    private function em(string $quando, callable $fn): mixed
    {
        $this->travelTo(Carbon::parse($quando, 'America/Sao_Paulo'));
        $r = $fn();
        $this->travelTo(Carbon::parse('2026-10-15 15:00:00', 'America/Sao_Paulo'));

        return $r;
    }

    /** @param array<string, mixed> $over */
    private function foto(string $data, float $mrr, array $over = []): void
    {
        PlatformMetricSnapshot::create(['date' => $data, 'metrics' => array_replace_recursive([
            'tenants' => ['total' => 1, 'ativos' => 1, 'inativos' => 0, 'suspensos' => 0, 'cancelados' => 0],
            'subscriptions' => ['total' => 1, 'trialing' => 0, 'active' => 1, 'pastDue' => 0, 'suspended' => 0, 'canceled' => 0],
            'invoices' => ['pending' => 0, 'paid' => 0],
            'saasPlans' => 1,
            'mrr' => number_format($mrr, 2, '.', ''),
        ], $over)]);
    }

    public function test_por_dia_agrupa_os_eventos_nos_ultimos_30_dias(): void
    {
        $this->comoAdmin();
        $plano = $this->plano();
        $this->em('2026-10-10 09:00:00', fn () => $this->criarTenant('t-novo', 'novo'));
        $sub = $this->em('2026-10-10 09:30:00', fn () => SaasSubscription::create([
            'tenant_id' => 't-novo', 'saas_plan_id' => $plano->id, 'status' => 'trialing',
            'trial_ends_at' => '2026-10-24 09:30:00', 'cancelled_at' => Carbon::parse('2026-10-12 18:00:00', 'America/Sao_Paulo'),
        ]));
        $this->em('2026-10-11 10:00:00', fn () => SaasInvoice::create([
            'tenant_id' => 't-novo', 'saas_subscription_id' => $sub->id, 'amount' => '99.90', 'status' => 'paid',
            'paid_at' => Carbon::parse('2026-10-13 08:00:00', 'America/Sao_Paulo'),
        ]));

        $r = $this->getJson('/api/platform/dashboard/series?granularidade=dia')->assertOk();

        $chaves = array_column($r->json('buckets'), 'chave');
        $this->assertCount(30, $chaves);
        $this->assertSame('2026-10-15', end($chaves));
        $this->assertSame('15/10', $r->json('buckets.29.label'));
        $em = fn (string $serie, string $dia) => $r->json("series.{$serie}")[array_search($dia, $chaves, true)];

        $this->assertSame(1, $em('tenantsNovos', '2026-10-10'));
        $this->assertSame(2, $r->json('series.tenantsTotal.29')); // o de antes da janela + o novo
        $this->assertSame(1, $r->json('series.tenantsTotal.0'));
        $this->assertSame(1, $em('trialsIniciados', '2026-10-10'));
        $this->assertSame(1, $em('cancelamentos', '2026-10-12'));
        $this->assertEquals(99.9, $em('faturasEmitidas', '2026-10-11'));
        $this->assertEquals(99.9, $em('faturasPagas', '2026-10-13'));
        $this->assertSame([['plano' => 'Pro', 'assinaturas' => 1]], $r->json('porPlano'));
    }

    public function test_estado_vem_das_fotos_e_hoje_e_ao_vivo(): void
    {
        $this->comoAdmin();
        $this->foto('2026-10-13', 150.0, ['subscriptions' => ['pastDue' => 2]]);

        $r = $this->getJson('/api/platform/dashboard/series')->assertOk();
        $chaves = array_column($r->json('buckets'), 'chave');
        $i = array_search('2026-10-13', $chaves, true);

        $this->assertEquals(150.0, $r->json("series.mrr.{$i}"));
        $this->assertSame(2, $r->json("series.pastDue.{$i}"));
        $this->assertNull($r->json('series.mrr.'.($i - 1)));     // sem foto = sem dado (não inventa zero)
        $this->assertEquals(0.0, $r->json('series.mrr.29'));     // hoje: ao vivo
        $this->assertSame(1, $r->json('series.tenantsAtivos.29'));
        $this->assertSame('2026-10-13', $r->json('historicoDesde'));
    }

    public function test_por_mes_usa_a_ultima_foto_de_cada_mes(): void
    {
        $this->comoAdmin();
        $this->foto('2026-09-10', 50.0);
        $this->foto('2026-09-28', 80.0);

        $r = $this->getJson('/api/platform/dashboard/series?granularidade=mes')->assertOk();
        $labels = array_column($r->json('buckets'), 'label');

        $this->assertCount(12, $labels);
        $this->assertSame('nov/25', $labels[0]);
        $this->assertSame('out/26', $labels[11]);
        $this->assertEquals(80.0, $r->json('series.mrr.10')); // setembro
    }

    public function test_comando_grava_a_foto_do_dia_sem_duplicar(): void
    {
        $this->artisan('platform:metrics-snapshot')->assertSuccessful();
        $this->artisan('platform:metrics-snapshot')->assertSuccessful();

        $this->assertSame(1, PlatformMetricSnapshot::count());
        $foto = PlatformMetricSnapshot::first();
        $this->assertSame('2026-10-15', $foto->date->toDateString());
        $this->assertSame(1, $foto->metrics['tenants']['total']);
    }

    public function test_series_exige_admin_da_plataforma(): void
    {
        $this->atuarComoDono();
        app(CurrentTenant::class)->forget();
        $this->getJson('/api/platform/dashboard/series')->assertForbidden();
    }
}

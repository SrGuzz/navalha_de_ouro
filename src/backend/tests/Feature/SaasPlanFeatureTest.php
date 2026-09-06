<?php

namespace Tests\Feature;

use App\Models\Barbeiro;
use App\Models\SaasPlan;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\UsageLimitManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Fase F — features e limites do plano, centralizados (PlanFeatureManager /
 * UsageLimitManager). Nada de `if ($plan->nome === 'PRO')` espalhado.
 */
class SaasPlanFeatureTest extends TestCase
{
    use RefreshDatabase;

    private function plano(array $o = []): SaasPlan
    {
        return SaasPlan::create(array_merge([
            'nome' => 'Plano', 'slug' => 'p-'.uniqid(), 'preco' => '0.00', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'max_barbers' => null, 'max_users' => null, 'max_whatsapp_messages' => null,
            'allow_custom_whatsapp' => false, 'allow_online_payments' => false, 'features' => [], 'ativo' => true,
        ], $o));
    }

    private function barbeiro(string $id, bool $ativo = true): void
    {
        app(CurrentTenant::class)->run($this->tenant, fn () => Barbeiro::create([
            'id' => $id, 'nome' => 'B '.$id, 'iniciais' => 'BX', 'cor' => '#000', 'especialidades' => 'Corte',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => $ativo,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]));
    }

    public function test_feature_contratada_e_permitida(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano([
            'allow_custom_whatsapp' => true, 'features' => ['advanced_reports'],
        ]));

        $this->assertTrue($this->tenant->hasFeature('custom_whatsapp'));
        $this->assertTrue($this->tenant->hasFeature('advanced_reports'));
    }

    public function test_feature_nao_contratada_e_bloqueada(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano([
            'allow_custom_whatsapp' => false, 'features' => ['advanced_reports'],
        ]));

        $this->assertFalse($this->tenant->hasFeature('custom_whatsapp'));
        $this->assertFalse($this->tenant->hasFeature('api_access'));
    }

    public function test_max_barbers_respeitado_no_manager(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(['max_barbers' => 2]));

        $this->barbeiro('b1');
        $this->assertTrue(UsageLimitManager::for($this->tenant)->canCreate('barbers'));

        $this->barbeiro('b2');
        $this->assertFalse(UsageLimitManager::for($this->tenant)->canCreate('barbers'));
    }

    public function test_max_barbers_respeitado_via_endpoint(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(['max_barbers' => 1]));
        $this->barbeiro('b1'); // já no limite
        $this->atuarComoDono();

        $this->postJson('/api/barbeiros', [
            'nome' => 'Novo Barbeiro', 'cor' => '#3FA96F', 'especialidades' => 'Corte',
            'diasTrabalho' => [2, 3, 4, 5, 6], 'inicioMin' => 600, 'fimMin' => 1200,
        ])->assertStatus(422)->assertJsonValidationErrorFor('plano');
    }

    public function test_barbeiro_inativo_nao_conta_no_limite(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(['max_barbers' => 1]));

        // Um desligado não ocupa vaga — ainda dá para cadastrar/repor.
        $this->barbeiro('b1', ativo: false);
        $this->assertTrue(UsageLimitManager::for($this->tenant)->canCreate('barbers'));

        // Um ativo ocupa — aí sim atinge o teto.
        $this->barbeiro('b2');
        $this->assertFalse(UsageLimitManager::for($this->tenant)->canCreate('barbers'));
    }

    public function test_reativar_barbeiro_respeita_limite_de_ativos(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(['max_barbers' => 1]));
        $this->barbeiro('b1');               // ativo — ocupa a única vaga
        $this->barbeiro('b2', ativo: false); // desligado
        $this->atuarComoDono();

        // Reativar b2 estouraria o limite de ativos → recusado, e b2 segue inativo.
        $this->patchJson('/api/barbeiros/b2', [
            'nome' => 'B b2', 'cor' => '#3FA96F', 'especialidades' => 'Corte',
            'diasTrabalho' => [2, 3, 4, 5, 6], 'inicioMin' => 540, 'fimMin' => 1140, 'ativo' => true,
        ])->assertStatus(422)->assertJsonValidationErrorFor('ativo');

        $this->assertFalse((bool) app(CurrentTenant::class)->run($this->tenant, fn () => Barbeiro::find('b2')->ativo));
    }

    public function test_max_users_respeitado_no_manager(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(['max_users' => 2]));

        app(CurrentTenant::class)->run($this->tenant, function () {
            User::create(['name' => 'U1', 'email' => 'u1@x.com', 'password' => 'segredo123']);
            $this->assertTrue(UsageLimitManager::for($this->tenant)->canCreate('users'));
            User::create(['name' => 'U2', 'email' => 'u2@x.com', 'password' => 'segredo123']);
        });

        $this->assertFalse(UsageLimitManager::for($this->tenant)->canCreate('users'));
    }

    public function test_limite_ilimitado_nunca_bloqueia(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(['max_barbers' => null]));
        $this->barbeiro('b1');
        $this->barbeiro('b2');

        $this->assertTrue(UsageLimitManager::for($this->tenant)->canCreate('barbers'));
    }
}

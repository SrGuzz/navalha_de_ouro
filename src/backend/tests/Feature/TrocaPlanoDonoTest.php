<?php

namespace Tests\Feature;

use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Models\Barbeiro;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\UsageLimitManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * O dono troca o plano da plataforma em Faturas: mesma regra do painel da
 * plataforma (remote-first, valor do SaasPlan), com as travas de autoatendimento
 * calculadas no servidor (em dia, uso dentro dos limites, dados de cobrança).
 */
class TrocaPlanoDonoTest extends TestCase
{
    use RefreshDatabase;

    private SaasPlan $start;

    private SaasPlan $pro;

    private SaasPlan $premium;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');

        $base = ['billing_interval' => 'monthly', 'trial_days' => 0, 'allow_custom_whatsapp' => false, 'ativo' => true];
        $this->start = SaasPlan::create(array_merge($base, [
            'nome' => 'Start', 'slug' => 'start-t', 'preco' => '0.00', 'max_barbers' => 2, 'max_users' => 3,
            'max_whatsapp_messages' => 0, 'allow_online_payments' => false, 'features' => [],
        ]));
        $this->pro = SaasPlan::create(array_merge($base, [
            'nome' => 'Pro', 'slug' => 'pro-t', 'preco' => '129.90', 'max_barbers' => 8, 'max_users' => 15,
            'max_whatsapp_messages' => 2000, 'allow_online_payments' => true, 'features' => ['advanced_reports'],
        ]));
        $this->premium = SaasPlan::create(array_merge($base, [
            'nome' => 'Premium', 'slug' => 'premium-t', 'preco' => '299.90', 'allow_online_payments' => true,
            'allow_custom_whatsapp' => true, 'features' => ['advanced_reports'],
        ]));
        SaasPlan::create(array_merge($base, [
            'nome' => 'Rede', 'slug' => 'rede-t', 'preco' => '0.00', 'price_on_request' => true,
            'allow_online_payments' => true, 'features' => [],
        ]));
    }

    /** @param  array<string, mixed>  $rotas  "MÉTODO /regex" => resposta (ausente = 404) */
    private function asaas(array $rotas): void
    {
        Http::fake(function (Request $req) use ($rotas) {
            $path = preg_replace('~^/api/v3~', '', (string) parse_url($req->url(), PHP_URL_PATH));
            foreach ($rotas as $padrao => $resposta) {
                [$metodo, $regex] = explode(' ', $padrao, 2);
                if ($req->method() === $metodo && preg_match('~^'.$regex.'$~', $path)) {
                    return is_int(array_key_first((array) $resposta)) ? Http::response(...$resposta) : Http::response($resposta, 200);
                }
            }

            return Http::response(['errors' => [['code' => 'not_mocked', 'description' => $req->method().' '.$path]]], 404);
        });
    }

    private function assinatura(SaasPlan $plano, array $o = []): SaasSubscription
    {
        return SaasSubscription::create(array_merge([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => (float) $plano->preco > 0 ? 'sub_1' : null,
            'status' => SaasSubscriptionStatus::Active, 'starts_at' => now()->subMonth(),
            'current_period_start' => now()->subDays(5), 'current_period_end' => now()->addDays(25),
        ], $o));
    }

    private function perfilCompleto(): SaasBillingProfile
    {
        return SaasBillingProfile::create([
            'tenant_id' => $this->tenant->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_1',
            'billing_type' => SaasBillingType::Pix, 'billing_name' => 'Dono Teste', 'billing_email' => 'dono@teste.com',
            'billing_cpf_cnpj' => '52998224725', 'billing_postal_code' => '30130000',
            'billing_address_number' => '100', 'billing_phone' => '31999998888',
        ]);
    }

    private function trocar(SaasPlan $plano)
    {
        return $this->postJson('/api/billing/plan', ['saasPlanId' => $plano->id]);
    }

    private function opcao(array $json, SaasPlan $plano): array
    {
        return collect($json['plans'])->firstWhere('id', $plano->id);
    }

    public function test_lista_os_planos_com_efeito_perdas_e_planos_sob_consulta(): void
    {
        $this->asaas([]);
        $this->assinatura($this->pro);
        $this->atuarComoDono();

        $json = $this->getJson('/api/billing/plans')->assertOk()
            ->assertJsonPath('currentPlanId', $this->pro->id)
            ->assertJsonPath('blocked', null)->json();

        $this->assertTrue($this->opcao($json, $this->pro)['current']);
        $this->assertStringContainsString('próximas mensalidades', $this->opcao($json, $this->premium)['effect']);
        $this->assertSame(['online_payments', 'advanced_reports'], $this->opcao($json, $this->start)['losses']);
        $this->assertStringContainsString('cobrança recorrente é encerrada', $this->opcao($json, $this->start)['effect']);
        $rede = collect($json['plans'])->firstWhere('nome', 'Rede');
        $this->assertSame('price_on_request', $rede['blockers'][0]['code']);
        $this->assertNull($rede['preco']);
        Http::assertNothingSent();
    }

    public function test_so_o_dono_ve_e_troca_o_plano(): void
    {
        $this->asaas([]);
        $this->assinatura($this->pro);
        $this->atuarComo('gerente');

        $this->getJson('/api/billing/plans')->assertForbidden();
        $this->trocar($this->premium)->assertForbidden();
        $this->assertSame($this->pro->id, SaasSubscription::first()->saas_plan_id);
    }

    public function test_subir_entre_planos_pagos_atualiza_o_valor_no_asaas(): void
    {
        $this->asaas(['POST /subscriptions/sub_1' => ['status' => 'ACTIVE', 'value' => 299.90]]);
        $sub = $this->assinatura($this->pro);
        $dono = $this->atuarComoDono();

        $this->trocar($this->premium)->assertOk()
            ->assertJsonPath('message', 'Plano alterado para Premium.')
            ->assertJsonPath('effect', 'Os recursos mudam na hora; o novo valor (R$ 299,90/mês) entra nas próximas mensalidades. Faturas já emitidas mantêm o valor anterior.');

        $this->assertSame($this->premium->id, $sub->refresh()->saas_plan_id);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions/sub_1')
            && abs((float) $r['value'] - 299.90) < 0.001 && $r['updatePendingPayments'] === false);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'plan_changed', 'actor_type' => 'tenant_owner', 'actor_id' => (string) $dono->id]);
        $this->assertTrue($this->tenant->fresh()->hasFeature('custom_whatsapp'));
    }

    private function faturaAberta(SaasSubscription $sub, string $valor): SaasInvoice
    {
        return SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_prox', 'amount' => $valor, 'status' => 'pending', 'due_at' => now()->addDays(25), 'billing_type' => 'PIX',
        ]);
    }

    public function test_rebaixar_com_mes_pago_agenda_para_o_fim_do_periodo_e_baixa_a_fatura_ja_emitida(): void
    {
        $this->asaas(['POST /subscriptions/sub_1' => ['status' => 'ACTIVE', 'value' => 129.90]]);
        $sub = $this->assinatura($this->premium);
        // A tela mostra a data no fuso da barbearia (perto da meia-noite, o dia em UTC já é outro).
        $fimDoPago = $sub->current_period_end->copy()->timezone($this->tenant->timezone ?: config('tenant.timezone'));
        $aberta = $this->faturaAberta($sub, '299.90');
        $this->atuarComoDono();

        $pro = $this->opcao($this->getJson('/api/billing/plans')->json(), $this->pro);
        $this->assertTrue($pro['schedules']);
        $this->assertStringContainsString('Você continua no plano Premium até '.$fimDoPago->format('d/m/Y'), $pro['effect']);

        $this->trocar($this->pro)->assertOk()->assertJsonPath('scheduled', true)
            ->assertJsonPath('message', 'Troca para o plano Pro agendada para '.$fimDoPago->format('d/m/Y').'.');

        // Asaas já cobra o valor novo, inclusive na mensalidade emitida para o próximo período.
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions/sub_1')
            && abs((float) $r['value'] - 129.90) < 0.001 && $r['updatePendingPayments'] === true);
        $this->assertSame('129.90', $aberta->refresh()->amount);

        // Até o fim do período pago, continua tudo do Premium.
        $sub->refresh();
        $this->assertSame($this->premium->id, $sub->saas_plan_id);
        $this->assertSame($this->pro->id, $sub->pending_saas_plan_id);
        $this->assertTrue($this->tenant->fresh()->hasFeature('custom_whatsapp'));
        $this->getJson('/api/billing')->assertJsonPath('subscription.scheduledChange.planName', 'Pro');

        // Passou a data: vale o Pro, mesmo antes do ciclo de vida gravar; depois ele grava.
        $this->travelTo($fimDoPago->copy()->addMinute());
        $this->assertFalse($this->tenant->fresh()->hasFeature('custom_whatsapp'));
        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();
        $sub->refresh();
        $this->assertSame($this->pro->id, $sub->saas_plan_id);
        $this->assertNull($sub->pending_saas_plan_id);
        $this->assertDatabaseHas('saas_billing_audit_logs', ['event' => 'plan_change_scheduled']);
    }

    public function test_reconciliacao_nao_desfaz_o_valor_da_troca_agendada(): void
    {
        $this->asaas([
            'POST /subscriptions/sub_1' => ['status' => 'ACTIVE', 'value' => 129.90],
            'GET /subscriptions/sub_1' => ['id' => 'sub_1', 'status' => 'ACTIVE', 'value' => 129.90],
        ]);
        $sub = $this->assinatura($this->premium);
        $this->atuarComoDono();
        $this->trocar($this->pro)->assertOk();

        $this->assertFalse(app(SaasBillingManager::class)->reconcilePlan($sub->refresh()));
        $this->assertCount(1, Http::recorded(fn (Request $r) => $r->method() === 'POST'));
    }

    public function test_cancelar_a_troca_agendada_volta_o_valor_e_mantem_o_plano(): void
    {
        $this->asaas(['POST /subscriptions/sub_1' => ['status' => 'ACTIVE']]);
        $sub = $this->assinatura($this->premium);
        $aberta = $this->faturaAberta($sub, '299.90');
        $this->atuarComoDono();
        $this->trocar($this->pro)->assertOk();

        // Com troca agendada, outro plano só depois de cancelar o agendamento.
        $this->trocar($this->start)->assertStatus(422)->assertJsonPath('code', 'scheduled');

        $this->deleteJson('/api/billing/plan/scheduled')->assertOk()
            ->assertJsonPath('message', 'Troca cancelada: você continua no plano Premium.');

        $sub->refresh();
        $this->assertNull($sub->pending_saas_plan_id);
        $this->assertSame($this->premium->id, $sub->saas_plan_id);
        $this->assertSame('299.90', $aberta->refresh()->amount);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && abs((float) $r['value'] - 299.90) < 0.001 && $r['updatePendingPayments'] === true);
        $this->deleteJson('/api/billing/plan/scheduled')->assertStatus(422)->assertJsonPath('code', 'not_scheduled');
    }

    public function test_agendar_o_gratis_encerra_a_recorrencia_e_cancelar_o_agendamento_recria(): void
    {
        $this->perfilCompleto();
        $this->asaas([
            'DELETE /subscriptions/sub_1' => ['deleted' => true, 'id' => 'sub_1'],
            'GET /customers/cus_1' => ['id' => 'cus_1'],
            'GET /subscriptions' => ['data' => []],
            'POST /subscriptions' => ['id' => 'sub_2', 'status' => 'ACTIVE'],
        ]);
        $sub = $this->assinatura($this->pro);
        $fimDoPago = $sub->current_period_end;
        $aberta = $this->faturaAberta($sub, '129.90');
        $this->atuarComoDono();

        $this->trocar($this->start)->assertOk()->assertJsonPath('scheduled', true);

        $sub->refresh();
        $this->assertNull($sub->provider_subscription_id);
        $this->assertSame(SaasInvoiceStatus::Cancelled, $aberta->refresh()->status);
        $this->assertSame($this->pro->id, $sub->saas_plan_id); // pago até o fim do período
        $this->assertTrue($this->tenant->fresh()->hasFeature('online_payments'));

        // Desistiu: a recorrência volta, cobrando a partir do fim do período pago.
        $this->deleteJson('/api/billing/plan/scheduled')->assertOk();
        $sub->refresh();
        $this->assertSame('sub_2', $sub->provider_subscription_id);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions')
            && $r['nextDueDate'] === $fimDoPago->toDateString());
    }

    public function test_troca_agendada_para_o_gratis_vira_gratis_na_data(): void
    {
        $this->asaas(['DELETE /subscriptions/sub_1' => ['deleted' => true]]);
        $sub = $this->assinatura($this->pro);
        $this->atuarComoDono();
        $this->trocar($this->start)->assertOk();

        $this->travelTo($sub->current_period_end->copy()->addHour());
        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();

        $sub->refresh();
        $this->assertSame($this->start->id, $sub->saas_plan_id);
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->status);
        $this->assertFalse($this->tenant->fresh()->hasFeature('online_payments'));
    }

    public function test_com_troca_agendada_novos_cadastros_respeitam_o_limite_do_plano_novo(): void
    {
        $this->asaas(['DELETE /subscriptions/sub_1' => ['deleted' => true]]);
        $this->assinatura($this->pro);
        $this->garantirBarbeiro('b1');
        $this->garantirBarbeiro('b2');
        $this->atuarComoDono();
        $this->trocar($this->start)->assertOk();

        $limites = UsageLimitManager::for($this->tenant->fresh());
        $this->assertFalse($limites->canCreate('barbers')); // Pro deixaria (8), o Start agendado não (2)
        $this->assertStringContainsString('A troca para o plano Start, agendada para', (string) $limites->motivoTrocaAgendada('barbers'));
        $this->assertTrue($limites->canCreate('clients'));
    }

    public function test_uso_acima_do_limite_impede_rebaixar_sem_chamar_o_asaas(): void
    {
        $this->asaas([]);
        $this->assinatura($this->pro);
        foreach (['b1', 'b2', 'b3'] as $id) {
            $this->garantirBarbeiro($id);
        }
        $this->atuarComoDono();

        $start = $this->opcao($this->getJson('/api/billing/plans')->json(), $this->start);
        $this->assertSame('Você tem 3 profissionais ativos; o plano Start permite 2. Desative 1 antes de trocar.', $start['blockers'][0]['message']);

        $this->trocar($this->start)->assertStatus(422)->assertJsonPath('code', 'over_limit');
        Http::assertNothingSent();

        // Desativado o excedente, o rebaixamento passa.
        Barbeiro::find('b3')->update(['ativo' => false]);
        $this->asaas(['DELETE /subscriptions/sub_1' => ['deleted' => true]]);
        $this->assertSame([], $this->opcao($this->getJson('/api/billing/plans')->json(), $this->start)['blockers']);
    }

    public function test_do_gratis_para_o_pago_exige_dados_de_cobranca_e_a_primeira_mensalidade_vence_hoje(): void
    {
        $sub = $this->assinatura($this->start, ['current_period_end' => now()->addDays(20)]);
        $this->asaas([
            'GET /customers/cus_1' => ['id' => 'cus_1'],
            'GET /subscriptions' => ['data' => []],
            'POST /subscriptions' => ['id' => 'sub_novo', 'status' => 'ACTIVE'],
        ]);
        $this->atuarComoDono();

        $this->trocar($this->pro)->assertStatus(422)->assertJsonPath('code', 'missing_billing_data');
        $this->assertSame($this->start->id, $sub->refresh()->saas_plan_id);

        $this->perfilCompleto();
        $this->assertSame(
            'Os recursos mudam na hora e a primeira mensalidade, de R$ 129,90/mês, vence hoje.',
            $this->opcao($this->getJson('/api/billing/plans')->json(), $this->pro)['effect'],
        );
        $this->trocar($this->pro)->assertOk();

        $sub->refresh();
        $this->assertSame($this->pro->id, $sub->saas_plan_id);
        $this->assertSame('sub_novo', $sub->provider_subscription_id);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/subscriptions')
            && $r['nextDueDate'] === now()->toDateString() && abs((float) $r['value'] - 129.90) < 0.001);
    }

    public function test_no_teste_gratis_a_troca_mantem_o_teste_e_nao_cobra(): void
    {
        $this->asaas([]);
        $sub = $this->assinatura($this->pro, [
            'provider_subscription_id' => null, 'status' => SaasSubscriptionStatus::Trialing,
            'trial_ends_at' => now()->addDays(6), 'current_period_end' => now()->addDays(6),
        ]);
        $this->atuarComoDono();

        $this->trocar($this->premium)->assertOk()->assertJsonPath('effect', fn (string $e) => str_contains($e, 'teste grátis continua até'));

        $sub->refresh();
        $this->assertSame($this->premium->id, $sub->saas_plan_id);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
        Http::assertNothingSent();

        // Voltar para o grátis no teste: vira ativa (o fim do teste não a deixa em atraso).
        $this->trocar($this->start)->assertOk();
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
        $this->travelTo(now()->addDays(10));
        $this->artisan('saas:process-subscription-lifecycle')->assertSuccessful();
        $this->assertSame(SaasSubscriptionStatus::Active, $sub->refresh()->status);
    }

    public function test_clientes_acima_do_limite_nao_impedem_rebaixar_so_avisam(): void
    {
        $this->asaas([]);
        $this->start->update(['max_clients' => 2]);
        $this->assinatura($this->pro);
        foreach (['c1', 'c2', 'c3'] as $id) {
            $this->garantirCliente($id);
        }
        $this->atuarComoDono();

        $start = $this->opcao($this->getJson('/api/billing/plans')->json(), $this->start);
        $this->assertSame([], $start['blockers']);
        $this->assertContains('Você tem 3 clientes; o plano Start permite 2. Os atuais continuam, mas novos cadastros ficam bloqueados enquanto passar do limite.', $start['notices']);
        $this->assertContains('A venda de planos de assinatura pelo app é suspensa; quem já assina continua normalmente.', $start['notices']);
    }

    public function test_mensalidade_em_atraso_bloqueia_a_troca(): void
    {
        $this->asaas([]);
        $sub = $this->assinatura($this->pro);
        SaasInvoice::create([
            'tenant_id' => $this->tenant->id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_venc', 'amount' => '129.90', 'status' => 'expired', 'due_at' => now()->subDays(2), 'billing_type' => 'PIX',
        ]);
        $this->atuarComoDono();

        $this->getJson('/api/billing/plans')->assertOk()->assertJsonPath('blocked.reason', 'overdue');
        $this->trocar($this->start)->assertStatus(422)->assertJsonPath('code', 'overdue');

        $sub->update(['status' => SaasSubscriptionStatus::PastDue, 'grace_period_ends_at' => now()->addDays(3)]);
        $this->trocar($this->premium)->assertStatus(422)->assertJsonPath('message', 'Pague a mensalidade em aberto para poder trocar de plano.');
        Http::assertNothingSent();
    }

    public function test_falha_no_asaas_nao_muda_nada_e_nao_mostra_erro_tecnico(): void
    {
        $this->asaas(['POST /subscriptions/sub_1' => [['errors' => [['code' => 'invalid_value', 'description' => 'erro interno x']]], 400]]);
        $sub = $this->assinatura($this->pro);
        $this->atuarComoDono();

        $resp = $this->trocar($this->premium)->assertStatus(503)->assertJsonPath('code', 'provider_error');
        $this->assertStringNotContainsString('erro interno', $resp->getContent());
        $this->assertSame($this->pro->id, $sub->refresh()->saas_plan_id);
    }

    public function test_mesmo_plano_ou_sob_consulta_sao_recusados(): void
    {
        $this->asaas([]);
        $this->assinatura($this->pro);
        $this->atuarComoDono();

        $this->trocar($this->pro)->assertStatus(422)->assertJsonPath('code', 'same_plan');
        $this->trocar(SaasPlan::where('nome', 'Rede')->first())->assertStatus(422)->assertJsonPath('code', 'price_on_request');
        Http::assertNothingSent();
    }
}

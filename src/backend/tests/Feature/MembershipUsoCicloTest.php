<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\Plano;
use App\Models\Servico;
use App\Support\Memberships\MembershipEntitlementService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Controle de usos do plano: no-show CONTA como uso (só cancelamento devolve),
 * o ciclo conta a partir do PAGAMENTO confirmado, o uso mostrado nas telas é o
 * real, a comanda de um agendamento pelo plano entra coberta e a quantidade de
 * usos do plano é validada.
 */
class MembershipUsoCicloTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Servico $corte;

    private Servico $sobrancelha;

    private Assinatura $assinatura;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-09-20 12:00:00', config('tenant.timezone')));

        $this->garantirBarbeiro();
        $this->cliente = Cliente::factory()->create();
        $this->corte = $this->servico('Corte', 45);
        $this->sobrancelha = $this->servico('Sobrancelha', 18);

        $plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        $plano->itens()->create(['servico_id' => $this->corte->id, 'servico_nome' => 'Corte', 'quantidade' => 2]);
        $plano->itens()->create(['servico_id' => $this->sobrancelha->id, 'servico_nome' => 'Sobrancelha', 'quantidade' => null]);

        $this->assinatura = Assinatura::create([
            'cliente_id' => $this->cliente->id, 'cliente_nome' => $this->cliente->nome,
            'plano_id' => $plano->id, 'plano_nome' => 'Plano Clube', 'status' => 'ativo',
            'billing_cycle' => 'mensal', 'uso_ciclo_label' => '0/1 serviços', 'proxima_cobranca' => '01/10',
            'provider' => 'asaas', 'provider_subscription_id' => 'sub_uso_1',
        ]);
        // Assinou em 01/07 → sem pagamento registrado, os ciclos vão de dia 1 a dia 1.
        DB::table('assinaturas')->where('id', $this->assinatura->id)->update(['created_at' => '2026-07-01 10:00:00']);
        $this->assinatura->refresh();
    }

    private function servico(string $nome, float $preco): Servico
    {
        return Servico::create([
            'id' => (string) Str::ulid(), 'nome' => $nome, 'duracao_min' => 30, 'preco' => $preco,
            'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ]);
    }

    private function agendamentoPeloPlano(string $data, string $status, ?Servico $servico = null): Agendamento
    {
        $servico ??= $this->corte;

        return Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_id' => $this->cliente->id, 'cliente_nome' => $this->cliente->nome,
            'barbeiro_id' => 'b1', 'servico_id' => $servico->id, 'servico_nome' => $servico->nome,
            'data' => $data, 'inicio_min' => 600, 'duracao_min' => 30, 'status' => $status,
            'pago' => false, 'assinante' => true, 'forma_pagamento' => 'plano',
        ]);
    }

    private function beneficioCorte(string $data = '2026-09-20'): array
    {
        return app(MembershipEntitlementService::class)->forService($this->cliente, $this->corte->id, $data);
    }

    // ----- Contagem de usos --------------------------------------------------

    public function test_no_show_conta_como_uso(): void
    {
        $this->agendamentoPeloPlano('2026-09-05', 'concluido');
        $this->agendamentoPeloPlano('2026-09-12', 'noshow');

        $b = $this->beneficioCorte();

        $this->assertSame(2, $b['used']);
        $this->assertFalse($b['canUse']);
        $this->assertSame('Você já utilizou todos os 2 usos deste serviço no ciclo atual.', $b['message']);
    }

    public function test_cancelamento_devolve_o_uso(): void
    {
        $this->agendamentoPeloPlano('2026-09-05', 'concluido');
        $this->agendamentoPeloPlano('2026-09-12', 'cancelado');

        $b = $this->beneficioCorte();

        $this->assertSame(1, $b['used']);
        $this->assertTrue($b['canUse']);
        $this->assertSame(1, $b['remaining']);
    }

    // ----- Ciclo conta a partir do pagamento ---------------------------------

    public function test_ciclo_comeca_na_data_do_pagamento_confirmado(): void
    {
        $this->assinatura->update(['ciclo_pago_em' => '2026-09-15']);
        $this->agendamentoPeloPlano('2026-09-10', 'concluido'); // ciclo anterior (antes do pagamento)
        $this->agendamentoPeloPlano('2026-09-16', 'concluido'); // ciclo atual

        $b = $this->beneficioCorte('2026-09-20');
        $this->assertSame('2026-09-15', $b['cycleStartsAt']);
        $this->assertSame('2026-10-14', $b['cycleEndsAt']);
        $this->assertSame(1, $b['used']);

        // Agendamento depois do fim do ciclo pago cai no ciclo seguinte (projetado).
        $futuro = $this->beneficioCorte('2026-10-20');
        $this->assertSame('2026-10-15', $futuro['cycleStartsAt']);
        $this->assertSame(0, $futuro['used']);
    }

    public function test_webhook_de_pagamento_abre_o_ciclo_sem_reabrir_nem_regredir(): void
    {
        config()->set('payments.asaas.webhook_token', 'webhook-key');
        $h = ['asaas-access-token' => 'webhook-key'];
        $evento = fn (string $id, string $tipo, string $pagamento, array $datas) => $this->postJson('/api/webhooks/payments/asaas', [
            'id' => $id, 'event' => $tipo,
            'payment' => array_merge(['id' => $pagamento, 'status' => 'CONFIRMED', 'subscription' => 'sub_uso_1'], $datas),
        ], $h)->assertOk();

        $evento('evt_1', 'PAYMENT_CONFIRMED', 'pay_1', ['confirmedDate' => '2026-09-15']);
        $this->assertSame('2026-09-15', $this->assinatura->fresh()->ciclo_pago_em->toDateString());

        // Cartão: o RECEIVED da MESMA cobrança chega ~30 dias depois (liquidação) — não reabre o ciclo.
        $evento('evt_2', 'PAYMENT_RECEIVED', 'pay_1', ['paymentDate' => '2026-10-15']);
        $this->assertSame('2026-09-15', $this->assinatura->fresh()->ciclo_pago_em->toDateString());

        // Evento atrasado de uma cobrança anterior não faz o ciclo regredir.
        $evento('evt_3', 'PAYMENT_CONFIRMED', 'pay_0', ['confirmedDate' => '2026-08-15']);
        $this->assertSame('2026-09-15', $this->assinatura->fresh()->ciclo_pago_em->toDateString());

        // Próxima cobrança confirmada abre o novo ciclo.
        $evento('evt_4', 'PAYMENT_CONFIRMED', 'pay_2', ['confirmedDate' => '2026-10-15']);
        $this->assertSame('2026-10-15', $this->assinatura->fresh()->ciclo_pago_em->toDateString());
        $this->assertSame('pay_2', $this->assinatura->fresh()->ciclo_pagamento_id);
    }

    // ----- Uso real nas telas --------------------------------------------------

    public function test_api_mostra_o_uso_real_do_ciclo(): void
    {
        $this->agendamentoPeloPlano('2026-09-05', 'concluido');
        $this->agendamentoPeloPlano('2026-09-08', 'concluido', $this->sobrancelha);
        $this->atuarComoDono();

        $resp = $this->getJson('/api/assinantes')->assertOk();

        $this->assertSame('Corte 1/2 · Sobrancelha 1 (ilimitado)', $resp->json('0.usoCicloLabel'));
        $this->assertSame([
            ['servicoNome' => 'Corte', 'usados' => 1, 'limite' => 2],
            ['servicoNome' => 'Sobrancelha', 'usados' => 1, 'limite' => null],
        ], $resp->json('0.usoCiclo.itens'));
    }

    // ----- Caixa ---------------------------------------------------------------

    public function test_comanda_de_agendamento_pelo_plano_entra_coberta(): void
    {
        $agendamento = $this->agendamentoPeloPlano('2026-09-20', 'concluido');
        $this->atuarComoDono();

        $this->postJson('/api/comandas', ['agendamentoId' => $agendamento->id])
            ->assertCreated()
            ->assertJsonPath('itens.0.coberto', true)
            ->assertJsonPath('itens.0.observacao', 'Incluído no plano');
    }

    public function test_comanda_de_agendamento_comum_continua_cobrada(): void
    {
        $agendamento = Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_id' => $this->cliente->id, 'cliente_nome' => $this->cliente->nome,
            'barbeiro_id' => 'b1', 'servico_id' => $this->corte->id, 'servico_nome' => 'Corte',
            'data' => '2026-09-20', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido',
            'pago' => false, 'assinante' => false, 'forma_pagamento' => 'local',
        ]);
        $this->atuarComoDono();

        $this->postJson('/api/comandas', ['agendamentoId' => $agendamento->id])
            ->assertCreated()
            ->assertJsonPath('itens.0.coberto', false);
    }

    // ----- Quantidade de usos no plano -----------------------------------------

    public function test_quantidade_de_usos_invalida_e_recusada(): void
    {
        $this->atuarComoDono();
        $payload = fn ($qtd) => [
            'nome' => 'Plano Q', 'precoMensal' => 50,
            'servicosIncluidos' => [['servicoId' => $this->corte->id, 'quantidade' => $qtd]],
        ];

        foreach (['abc', '4x', 'Ilimitado', '0', '-2', '2.5', 100] as $invalida) {
            $this->postJson('/api/planos', $payload($invalida))
                ->assertUnprocessable()
                ->assertJsonValidationErrorFor('servicosIncluidos.0.quantidade');
        }

        $this->postJson('/api/planos', $payload(4))->assertCreated()->assertJsonPath('servicosIncluidos.0.quantidade', 4);
        $this->postJson('/api/planos', $payload('ilimitado'))->assertCreated()->assertJsonPath('servicosIncluidos.0.quantidade', 'ilimitado');
    }
}

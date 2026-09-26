<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Plano;
use App\Models\PlanoServico;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MembershipBookingFlowTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(Carbon::parse('2026-09-19 10:00', config('tenant.timezone')));

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Caio', 'iniciais' => 'CM',
            'cor' => '#C9A227', 'especialidades' => 'Cortes', 'nota_media' => 5, 'avaliacoes' => 1,
            'horario' => 'Todos os dias', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);

        Servico::create([
            'id' => 's1', 'tenant_id' => 'x', 'nome' => 'Corte Clássico', 'duracao_min' => 45,
            'preco' => 55, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true,
            'cobre_por_assinatura' => true,
        ]);

        $this->cliente = Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Cliente Teste', 'telefone' => '(31) 99999-9999',
            'email' => 'cliente@example.com', 'cliente_desde' => '2026-09-19', 'visitas' => 0,
            'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);

        Sanctum::actingAs($this->cliente, ['*']);
    }

    public function test_cliente_nao_pode_se_declarar_assinante(): void
    {
        $this->postJson('/api/agendamentos', $this->payload([
            'formaPagamento' => 'plano',
            'assinante' => true,
            'pago' => true,
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('formaPagamento');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_assinante_consulta_e_usa_beneficio_real(): void
    {
        $this->assinar(4);

        $this->getJson('/api/assinatura/beneficio?servicoId=s1&data=2026-09-24')
            ->assertOk()
            ->assertJsonPath('isSubscriber', true)
            ->assertJsonPath('planName', 'Plano Clube')
            ->assertJsonPath('serviceCovered', true)
            ->assertJsonPath('canUse', true)
            ->assertJsonPath('remaining', 4);

        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'plano']))
            ->assertCreated()
            ->assertJsonPath('status', 'confirmado')
            ->assertJsonPath('assinante', true)
            ->assertJsonPath('pago', false)
            ->assertJsonPath('formaPagamento', 'plano');

        $this->getJson('/api/assinatura/beneficio?servicoId=s1&data=2026-09-24')
            ->assertOk()
            ->assertJsonPath('used', 1)
            ->assertJsonPath('remaining', 3);
    }

    public function test_limite_do_plano_e_aplicado_no_backend(): void
    {
        $this->assinar(1);

        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'plano']))
            ->assertCreated();

        $this->postJson('/api/agendamentos', $this->payload([
            'formaPagamento' => 'plano',
            'inicioMin' => 720,
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('formaPagamento');

        $this->assertDatabaseCount('agendamentos', 1);
    }

    public function test_nao_assinante_segue_fluxo_avulso_e_backend_ignora_flags_financeiras(): void
    {
        $this->postJson('/api/agendamentos', $this->payload([
            'formaPagamento' => 'local',
            'assinante' => true,
            'pago' => true,
        ]))
            ->assertCreated()
            ->assertJsonPath('status', 'agendado')
            ->assertJsonPath('assinante', false)
            ->assertJsonPath('pago', false)
            ->assertJsonPath('formaPagamento', 'local');
    }

    public function test_plano_legado_que_agrupa_variantes_de_corte_cobre_o_servico(): void
    {
        // Item legado apontando para outro serviço (s2), agrupando as variantes.
        Servico::create([
            'id' => 's2', 'nome' => 'Corte (Clássico ou Degradê)', 'duracao_min' => 45,
            'preco' => 55, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true,
        ]);
        $this->assinar(4, 's2', 'Corte (Clássico ou Degradê)');

        $this->getJson('/api/assinatura/beneficio?servicoId=s1&data=2026-09-24')
            ->assertOk()
            ->assertJsonPath('serviceCovered', true)
            ->assertJsonPath('canUse', true);
    }

    private function assinar(?int $quantidade, string $servicoId = 's1', string $servicoNome = 'Corte Clássico'): void
    {
        $plano = Plano::create([
            'id' => 'p1', 'tenant_id' => 'x', 'nome' => 'Plano Clube', 'preco_mensal' => 129,
            'ciclo' => 'mensal',
        ]);
        PlanoServico::create([
            'plano_id' => $plano->id,
            'servico_id' => $servicoId,
            'servico_nome' => $servicoNome,
            'quantidade' => $quantidade,
        ]);
        Assinatura::create([
            'id' => 'as1', 'tenant_id' => 'x', 'cliente_id' => $this->cliente->id,
            'cliente_nome' => $this->cliente->nome, 'plano_id' => $plano->id,
            'plano_nome' => $plano->nome, 'status' => 'ativo', 'uso_ciclo_label' => '0 usos',
            'proxima_cobranca' => '19/10', 'contracted_price' => 129, 'billing_cycle' => 'mensal',
        ]);
        $this->cliente->update(['plano_id' => $plano->id]);
    }

    /** @param array<string, mixed> $overrides */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'clienteId' => $this->cliente->id,
            'clienteNome' => $this->cliente->nome,
            'servicoId' => 's1',
            'servicoNome' => 'Corte Clássico',
            'barbeiroId' => 'b1',
            'data' => '2026-09-24',
            'inicioMin' => 630,
            'duracaoMin' => 45,
            'status' => 'agendado',
            'pago' => false,
            'assinante' => false,
        ], $overrides);
    }
}

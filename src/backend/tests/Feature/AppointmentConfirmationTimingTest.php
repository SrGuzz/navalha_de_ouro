<?php

namespace Tests\Feature;

use App\Events\AppointmentConfirmed;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\PaymentAccount;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A confirmação ("agendamento confirmado") só pode sair quando o agendamento
 * está DE FATO confirmado. Com pagamento ONLINE (PIX / link antecipado) o
 * horário ainda AGUARDA pagamento no momento da criação — disparar a
 * confirmação aí faz o cliente receber "confirmado" no WhatsApp sem ter pago.
 * A confirmação deve sair só depois, quando o pagamento confirma
 * (PaymentPaid → ConfirmAppointment → AppointmentConfirmed).
 *
 * Formas sem cobrança online (local, plano) reservam o horário na hora, então
 * a confirmação sai na criação normalmente.
 */
class AppointmentConfirmationTimingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Quarta-feira (dia aberto no padrão), às 9h — a data do payload (08/07)
        // fica no futuro em relação ao "agora" dos testes.
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));

        // PIX e link antecipado só são aceitos com a barbearia recebendo online.
        $this->planoSaas();
        $this->tenant->update(['online_payment_enabled' => true]);
        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active', 'pix_enabled' => true, 'credit_card_enabled' => true]);
    }

    private function cenario(): void
    {
        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 0, 'avaliacoes' => 0,
            'horario' => 'Todos', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);
        Servico::create([
            'id' => 's1', 'tenant_id' => 'x', 'nome' => 'Corte', 'duracao_min' => 30,
            'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => false,
        ]);
        $cliente = Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago Don', 'telefone' => '(11) 98888-7777',
            'cpf' => '11144477735', 'telefone_verificado_em' => now(), 'cliente_desde' => '2024-01-01',
        ]);
        Sanctum::actingAs($cliente);
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'clienteId' => 'c1', 'servicoNome' => 'Corte', 'servicoId' => 's1', 'barbeiroId' => 'b1',
            'data' => '2026-07-08', 'inicioMin' => 600, 'duracaoMin' => 30, 'status' => 'agendado', 'pago' => false,
        ], $overrides);
    }

    public function test_pix_nao_confirma_na_criacao(): void
    {
        $this->cenario();
        Event::fake([AppointmentConfirmed::class]);

        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'pix']))
            ->assertCreated();

        Event::assertNotDispatched(AppointmentConfirmed::class);
    }

    public function test_pix_sem_cpf_nao_cria_reserva_que_bloqueia_horario(): void
    {
        $this->cenario();
        Cliente::find('c1')->update(['cpf' => null]);

        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'pix']))
            ->assertUnprocessable()
            ->assertJsonValidationErrors('cpf');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_link_antecipado_nao_confirma_na_criacao(): void
    {
        $this->cenario();
        Event::fake([AppointmentConfirmed::class]);

        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'antecipado']))
            ->assertCreated();

        Event::assertNotDispatched(AppointmentConfirmed::class);
    }

    public function test_pagamento_local_confirma_na_criacao(): void
    {
        $this->cenario();
        Event::fake([AppointmentConfirmed::class]);

        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'local']))
            ->assertCreated();

        Event::assertDispatched(AppointmentConfirmed::class);
    }
}

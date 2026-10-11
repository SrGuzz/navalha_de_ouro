<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Mail\TeamInviteMail;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\SendQueuedMailable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/**
 * Bloco 2 do levantamento de usabilidade: reserva com PIX só quando a
 * barbearia recebe online, PIX pendente reaproveitado ao voltar à tela e
 * convite por e-mail pela fila (falha de e-mail não desfaz o cadastro).
 * 07/07/2026 é terça (barbearia abre Ter–Sáb).
 */
class FluxosPagamentoAgendaTest extends TestCase
{
    use RefreshDatabase;

    private const TERCA = '2026-07-07';

    private Cliente $cliente;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));
        $t = config('tenant.default_id');

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => $t, 'nome' => 'Rafael', 'iniciais' => 'RT', 'cor' => '#000', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        Servico::create(['id' => 's1', 'tenant_id' => $t, 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->cliente = Cliente::create([
            'id' => 'c1', 'tenant_id' => $t, 'nome' => 'Ana', 'telefone' => '(11) 91111-1111', 'telefone_verificado_em' => now(),
            'cpf' => '52998224725', 'cliente_desde' => '2025-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    private function reservar(string $forma, int $inicio = 600)
    {
        return $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'servicoId' => 's1', 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => self::TERCA, 'inicioMin' => $inicio, 'duracaoMin' => 30, 'formaPagamento' => $forma,
        ]);
    }

    private function ligarPagamentoOnline(bool $pix = true, bool $cartao = true): void
    {
        $this->planoSaas();
        $this->tenant->update(['online_payment_enabled' => true]);
        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active', 'pix_enabled' => $pix, 'credit_card_enabled' => $cartao]);
    }

    public function test_sem_pagamento_online_nao_reserva_com_pix_cartao_nem_link(): void
    {
        Sanctum::actingAs($this->cliente, ['*']);
        $this->reservar('pix')->assertStatus(422)
            ->assertJsonValidationErrors(['formaPagamento' => 'Esta barbearia não recebe PIX pelo site. Escolha pagar na barbearia.']);
        $this->reservar('cartao')->assertStatus(422)->assertJsonValidationErrorFor('formaPagamento');

        $this->atuarComoDono();
        $this->reservar('antecipado')->assertStatus(422)->assertJsonValidationErrorFor('formaPagamento');

        // Nenhum horário ficou preso; pagar na barbearia continua valendo.
        $this->assertSame(0, Agendamento::count());
        $this->reservar('local')->assertCreated();
    }

    public function test_conta_sem_cartao_aceita_pix_e_recusa_cartao(): void
    {
        $this->ligarPagamentoOnline(pix: true, cartao: false);
        Sanctum::actingAs($this->cliente, ['*']);

        $this->reservar('cartao')->assertStatus(422)->assertJsonValidationErrors([
            'formaPagamento' => 'Esta barbearia não recebe pagamento com cartão pelo site. Escolha outra forma de pagamento.',
        ]);
        $this->reservar('pix')->assertCreated();
        $this->getJson('/api/pagamentos/metodos')->assertJsonPath('pix', true)->assertJsonPath('cartao', false);
    }

    public function test_voltar_a_tela_do_pix_reaproveita_a_cobranca_pendente(): void
    {
        $this->ligarPagamentoOnline();
        Http::fake();
        $id = Agendamento::create([
            'tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c1', 'cliente_nome' => 'Ana', 'servico_id' => 's1',
            'servico_nome' => 'Corte', 'barbeiro_id' => 'b1', 'data' => self::TERCA, 'inicio_min' => 600, 'duracao_min' => 30,
            'status' => 'aguardando_pagamento', 'forma_pagamento' => 'pix',
        ])->id;
        $pendente = Payment::create([
            'agendamento_id' => $id, 'cliente_id' => 'c1', 'payment_account_id' => PaymentAccount::first()->id, 'provider' => 'asaas',
            'amount' => '50.00', 'platform_fee' => '0.00', 'net_amount' => '50.00', 'method' => PaymentMethod::Pix,
            'status' => PaymentStatus::Pending, 'expires_at' => now()->addMinutes(20), 'pix_payload' => '000201PIX', 'pix_qr_code' => 'QR',
        ]);

        Sanctum::actingAs($this->cliente, ['*']);
        $this->postJson("/api/agendamentos/{$id}/pagamentos")->assertOk()
            ->assertJsonPath('id', $pendente->id)
            ->assertJsonPath('pixPayload', '000201PIX');

        Http::assertNothingSent(); // nenhuma cobrança nova no Asaas
        $this->assertSame(1, Payment::count());
    }

    public function test_horario_liberado_por_prazo_vencido_nao_gera_pix_novo(): void
    {
        // Pagar esse PIX não traria o horário de volta: o cliente pagaria sem horário.
        $this->ligarPagamentoOnline();
        Http::fake();
        $id = Agendamento::create([
            'tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c1', 'cliente_nome' => 'Ana', 'servico_id' => 's1',
            'servico_nome' => 'Corte', 'barbeiro_id' => 'b1', 'data' => self::TERCA, 'inicio_min' => 600, 'duracao_min' => 30,
            'status' => 'cancelado', 'forma_pagamento' => 'pix',
        ])->id;
        Sanctum::actingAs($this->cliente, ['*']);

        $this->postJson("/api/agendamentos/{$id}/pagamentos")->assertStatus(422)
            ->assertJsonValidationErrors(['pagamento' => 'O tempo para pagar terminou e o horário foi liberado. Escolha o horário de novo.']);
        Http::assertNothingSent();
        $this->assertSame(0, Payment::count());
    }

    public function test_convite_do_profissional_vai_pela_fila_e_nao_trava_o_cadastro(): void
    {
        foreach (['dono', 'barbeiro'] as $role) {
            Role::findOrCreate($role, 'web');
        }
        $this->atuarComoDono();
        Queue::fake();

        $this->postJson('/api/barbeiros', [
            'nome' => 'Caio Martins', 'cor' => '#3FA96F', 'especialidades' => 'Corte', 'diasTrabalho' => [2, 3],
            'inicioMin' => 600, 'fimMin' => 1200, 'criarAcesso' => true, 'email' => 'caio@example.com',
        ])->assertCreated();

        $this->assertDatabaseHas('users', ['email' => 'caio@example.com']);
        Queue::assertPushed(SendQueuedMailable::class, fn ($job) => $job->mailable instanceof TeamInviteMail);
    }
}

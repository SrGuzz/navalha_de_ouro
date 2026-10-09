<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\PaymentAccount;
use App\Models\Servico;
use App\Models\TenantAuditLog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Proteção contra faltas: contagem de faltas, bloqueio (manual e automático),
 * sinal online obrigatório e retenção do sinal no cancelamento em cima da hora.
 * 07/07/2026 é terça (barbearia abre Ter–Sáb).
 */
class ProtecaoFaltasTest extends TestCase
{
    use RefreshDatabase;

    private const TERCA = '2026-07-07';

    private Cliente $ana;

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
        $this->ana = Cliente::create([
            'id' => 'c1', 'tenant_id' => $t, 'nome' => 'Ana', 'telefone' => '(11) 91111-1111', 'telefone_verificado_em' => now(),
            'email' => 'ana@example.com', 'cliente_desde' => '2025-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    private function ligarPagamentoOnline(): void
    {
        $this->planoSaas();
        $this->tenant->update(['online_payment_enabled' => true]);
        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active', 'pix_enabled' => true, 'credit_card_enabled' => true]);
    }

    private function agendamento(string $id, string $status = 'confirmado', array $extra = []): Agendamento
    {
        return Agendamento::create([
            'id' => $id, 'tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c1', 'cliente_nome' => 'Ana',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1', 'data' => self::TERCA,
            'inicio_min' => 600, 'duracao_min' => 30, 'status' => $status, ...$extra,
        ]);
    }

    private function clienteAgenda(string $forma = 'local')
    {
        Sanctum::actingAs($this->ana->fresh(), ['*']);

        return $this->postJson('/api/agendamentos', [
            'servicoId' => 's1', 'servicoNome' => 'Corte', 'barbeiroId' => 'b1', 'data' => self::TERCA,
            'inicioMin' => 660, 'duracaoMin' => 30, 'formaPagamento' => $forma,
        ]);
    }

    public function test_nao_compareceu_conta_falta_e_corrigir_desfaz(): void
    {
        $this->agendamento('a1');
        $this->atuarComoDono();

        $this->patchJson('/api/agendamentos/a1', ['status' => 'noshow'])->assertOk();
        $this->patchJson('/api/agendamentos/a1', ['status' => 'noshow'])->assertOk(); // repetir não conta 2x
        $this->assertSame(1, $this->ana->fresh()->faltas);

        $this->patchJson('/api/agendamentos/a1', ['status' => 'concluido'])->assertOk();
        $this->assertSame(0, $this->ana->fresh()->faltas);
    }

    public function test_bloqueio_automatico_ao_atingir_o_limite_de_faltas(): void
    {
        $this->tenant->update(['faltas_para_bloqueio' => 2]);
        $this->ana->update(['faltas' => 1]);
        $this->agendamento('a1');
        $this->atuarComoDono();

        $this->patchJson('/api/agendamentos/a1', ['status' => 'noshow'])->assertOk();

        $ana = $this->ana->fresh();
        $this->assertTrue($ana->estaBloqueado());
        $this->assertSame('Bloqueio automático: 2 faltas.', $ana->bloqueio_motivo);
        $this->assertTrue(TenantAuditLog::where('action', 'client_blocked')->exists());
    }

    public function test_bloqueado_nao_agenda_nem_entra_na_lista_mas_a_equipe_encaixa(): void
    {
        $this->atuarComo('recepcao');
        $this->patchJson('/api/clientes/c1/bloqueio', ['bloqueado' => true, 'motivo' => 'Três faltas seguidas'])->assertOk()
            ->assertJsonPath('bloqueado', true)
            ->assertJsonPath('bloqueioMotivo', 'Três faltas seguidas');

        $this->clienteAgenda()->assertStatus(422)->assertJsonValidationErrorFor('cliente');
        $this->postJson('/api/lista-espera', ['data' => self::TERCA])->assertStatus(422)->assertJsonValidationErrorFor('data');
        // O próprio cliente sabe que está bloqueado, mas não vê o motivo.
        $this->getJson('/api/clientes/c1')->assertJsonPath('bloqueado', true)->assertJsonMissingPath('bloqueioMotivo');

        $this->atuarComoDono();
        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'servicoId' => 's1', 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => self::TERCA, 'inicioMin' => 720, 'duracaoMin' => 30, 'formaPagamento' => 'local',
        ])->assertCreated();

        $this->patchJson('/api/clientes/c1/bloqueio', ['bloqueado' => false])->assertOk()->assertJsonPath('bloqueado', false);
        $this->clienteAgenda()->assertCreated();
    }

    public function test_barbeiro_nao_bloqueia_cliente(): void
    {
        $this->atuarComo('barbeiro');
        $this->patchJson('/api/clientes/c1/bloqueio', ['bloqueado' => true])->assertForbidden();
    }

    public function test_sinal_para_todos_tira_o_pagar_na_barbearia(): void
    {
        $this->ligarPagamentoOnline();
        $this->tenant->update(['sinal_obrigatorio' => 'todos']);

        $this->clienteAgenda('local')->assertStatus(422)->assertJsonValidationErrorFor('formaPagamento');
        $this->getJson('/api/pagamentos/metodos')->assertJsonPath('local', false)->assertJsonPath('sinalObrigatorio', true);
        $this->clienteAgenda('cartao')->assertCreated();
    }

    public function test_sinal_so_para_quem_ja_faltou(): void
    {
        $this->ligarPagamentoOnline();
        $this->tenant->update(['sinal_obrigatorio' => 'faltosos', 'faltas_para_sinal' => 1]);

        $this->getJson('/api/pagamentos/metodos')->assertJsonPath('local', true); // sem login
        $this->clienteAgenda('local')->assertCreated();

        Agendamento::query()->delete();
        $this->ana->update(['faltas' => 1]);
        $this->clienteAgenda('local')->assertStatus(422)->assertJsonValidationErrorFor('formaPagamento');
        $this->getJson('/api/pagamentos/metodos')->assertJsonPath('local', false);
    }

    public function test_sem_pagamento_online_o_sinal_fica_inerte_e_nao_pode_ser_ligado(): void
    {
        $this->tenant->update(['sinal_obrigatorio' => 'todos']);
        $this->clienteAgenda('local')->assertCreated();

        $this->atuarComoDono();
        $this->patchJson('/api/configuracoes/protecao', ['sinalObrigatorio' => 'todos'])
            ->assertStatus(422)->assertJsonValidationErrorFor('sinalObrigatorio');
    }

    public function test_dono_configura_a_protecao(): void
    {
        $this->ligarPagamentoOnline();
        $this->atuarComoDono();

        $this->patchJson('/api/configuracoes/protecao', [
            'sinalObrigatorio' => 'faltosos', 'faltasParaSinal' => 2, 'faltasParaBloqueio' => 4, 'cancelamentoTardio' => 'reter_sinal',
        ])->assertOk()
            ->assertJsonPath('sinalObrigatorio', 'faltosos')
            ->assertJsonPath('faltasParaSinal', 2)
            ->assertJsonPath('faltasParaBloqueio', 4)
            ->assertJsonPath('cancelamentoTardio', 'reter_sinal');

        $this->patchJson('/api/configuracoes/protecao', ['faltasParaBloqueio' => null])->assertOk()->assertJsonPath('faltasParaBloqueio', null);
        $this->patchJson('/api/configuracoes/protecao', ['faltasParaSinal' => 0])->assertStatus(422);

        $this->atuarComo('gerente');
        $this->getJson('/api/configuracoes/protecao')->assertForbidden();
    }

    public function test_cancelamento_tardio_bloqueado_ou_com_sinal_retido(): void
    {
        $this->tenant->update(['cancellation_limit_hours' => 24, 'allow_cancellation' => true]);
        $this->travelTo(Carbon::parse(self::TERCA.' 08:00', config('tenant.timezone'))); // 2h antes das 10h
        $this->agendamento('a1', 'confirmado', ['pago' => true]); // pago no balcão

        Sanctum::actingAs($this->ana->fresh(), ['*']);
        $this->patchJson('/api/agendamentos/a1', ['status' => 'cancelado'])->assertStatus(422)->assertJsonValidationErrorFor('status');

        $this->tenant->update(['cancelamento_tardio' => 'reter_sinal']);
        $this->patchJson('/api/agendamentos/a1', ['status' => 'cancelado'])->assertOk()->assertJsonPath('status', 'cancelado');

        $this->assertEqualsWithDelta(0.0, (float) $this->ana->fresh()->creditos, 0.001); // sem crédito de volta
        $this->assertTrue(TenantAuditLog::where('action', 'late_cancellation_fee_retained')->exists());
    }

    public function test_cancelamento_no_prazo_devolve_normalmente(): void
    {
        $this->tenant->update(['cancellation_limit_hours' => 24, 'allow_cancellation' => true, 'cancelamento_tardio' => 'reter_sinal']);
        $this->agendamento('a1', 'confirmado', ['pago' => true]);

        Sanctum::actingAs($this->ana->fresh(), ['*']);
        $this->patchJson('/api/agendamentos/a1', ['status' => 'cancelado'])->assertOk();

        $this->assertEqualsWithDelta(50.0, (float) $this->ana->fresh()->creditos, 0.001);
    }
}

<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\PaymentAccount;
use App\Models\SaasPlan;
use App\Models\ScheduleException;
use App\Models\Servico;
use App\Models\User;
use App\Models\WhatsAppAccount;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/**
 * Fase I — Configuração inicial e gestão do tenant: prontidão derivada dos
 * dados, disponibilidade calculada no backend, exceções de agenda, regras de
 * agendamento/pagamento/WhatsApp e auditoria de mudanças sensíveis.
 */
class TenantSetupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Painel exige funcionário autenticado; casos "cliente" sobrescrevem com
        // Sanctum::actingAs($cliente) no próprio teste.
        $this->atuarComoDono();
        // Quarta-feira (dia aberto no padrão), às 9h — evita cortes por "hoje".
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));
    }

    private function criarBarbeiro(array $overrides = []): Barbeiro
    {
        return Barbeiro::create(array_merge([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 0, 'avaliacoes' => 0,
            'horario' => 'Todos', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ], $overrides));
    }

    private function criarServico(array $overrides = []): Servico
    {
        return Servico::create(array_merge([
            'id' => 's1', 'tenant_id' => 'x', 'nome' => 'Corte', 'duracao_min' => 30,
            'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => false,
        ], $overrides));
    }

    // -- Readiness -----------------------------------------------------------

    public function test_readiness_reflete_dados_reais(): void
    {
        // Sem serviço nem barbeiro → não está pronto para agendar.
        $this->getJson('/api/tenant/readiness')
            ->assertOk()
            ->assertJsonPath('bookingReady', false)
            ->assertJsonPath('checks.has_active_service', false)
            ->assertJsonPath('checks.has_active_barber', false)
            ->assertJsonPath('checks.schedule_configured', true);

        $this->criarServico();
        $this->criarBarbeiro();

        $this->getJson('/api/tenant/readiness')
            ->assertOk()
            ->assertJsonPath('bookingReady', true)
            ->assertJsonPath('checks.has_active_service', true)
            ->assertJsonPath('checks.has_active_barber', true);
    }

    public function test_readiness_profile_exige_nome_e_whatsapp(): void
    {
        $this->tenant->update(['whatsapp' => null]);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.profile_configured', false);

        $this->tenant->update(['whatsapp' => '(11) 90000-0000']);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.profile_configured', true);
    }

    public function test_readiness_whatsapp_pronto_conforme_modo(): void
    {
        // Modo plataforma (central) está sempre pronto.
        $this->tenant->update(['whatsapp_mode' => 'platform']);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.whatsapp_ready', true);

        // Modo próprio sem conta ativa → não pronto.
        $this->tenant->update(['whatsapp_mode' => 'tenant']);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.whatsapp_ready', false);

        WhatsAppAccount::create(['provider' => 'meta', 'phone_number_id' => 'PN', 'access_token' => 'SECRET', 'status' => 'active']);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.whatsapp_ready', true);
    }

    public function test_readiness_pagamento_pronto_conforme_conta(): void
    {
        $this->planoSaas();
        // Sem pagamento online exigido → pronto.
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.payment_ready', true);

        $this->tenant->update(['online_payment_enabled' => true]);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.payment_ready', false);

        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'KEY', 'status' => 'active']);
        $this->getJson('/api/tenant/readiness')->assertJsonPath('checks.payment_ready', true);
    }

    // -- Disponibilidade -----------------------------------------------------

    public function test_disponibilidade_retorna_slots_da_janela(): void
    {
        $this->tenant->update(['slot_minutes' => 30, 'horarios' => $this->horariosJanela(480, 600)]);
        $this->criarBarbeiro(['inicio_min' => 480, 'fim_min' => 600]);

        $this->getJson('/api/agendamentos/disponibilidade?barbeiroId=b1&data=2026-07-08&duracaoMin=30')
            ->assertOk()
            ->assertJsonCount(4, 'slots') // 480, 510, 540, 570
            ->assertJsonFragment(['inicioMin' => 480, 'hora' => '08:00'])
            ->assertJsonFragment(['inicioMin' => 570, 'hora' => '09:30']);
    }

    public function test_disponibilidade_exclui_horario_ocupado(): void
    {
        $this->tenant->update(['slot_minutes' => 30, 'horarios' => $this->horariosJanela(480, 600)]);
        $this->criarBarbeiro(['inicio_min' => 480, 'fim_min' => 600]);

        Agendamento::create([
            'id' => 'a1', 'tenant_id' => 'x', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-08', 'inicio_min' => 510, 'duracao_min' => 30, 'status' => 'agendado',
        ]);

        $resp = $this->getJson('/api/agendamentos/disponibilidade?barbeiroId=b1&data=2026-07-08&duracaoMin=30')->assertOk();
        $slots = collect($resp->json('slots'))->pluck('inicioMin');
        $this->assertEqualsCanonicalizing([480, 540, 570], $slots->all());
    }

    public function test_disponibilidade_vazia_quando_barbearia_fechada(): void
    {
        // 2026-07-05 é domingo (fechado no padrão).
        $this->criarBarbeiro();

        $this->getJson('/api/agendamentos/disponibilidade?barbeiroId=b1&data=2026-07-05&duracaoMin=30')
            ->assertOk()
            ->assertJsonCount(0, 'slots');
    }

    public function test_disponibilidade_respeita_excecao(): void
    {
        $this->tenant->update(['slot_minutes' => 30, 'horarios' => $this->horariosJanela(480, 600)]);
        $this->criarBarbeiro(['inicio_min' => 480, 'fim_min' => 600]);

        ScheduleException::create([
            'id' => 'e1', 'tenant_id' => 'x', 'barbeiro_id' => null, 'data' => '2026-07-08',
            'dia_inteiro' => true, 'tipo' => 'feriado',
        ]);

        $this->getJson('/api/agendamentos/disponibilidade?barbeiroId=b1&data=2026-07-08&duracaoMin=30')
            ->assertOk()
            ->assertJsonCount(0, 'slots');
    }

    // -- Configurações de agendamento ---------------------------------------

    public function test_config_agendamento_atualiza_e_audita(): void
    {
        $this->patchJson('/api/configuracoes/agendamento', [
            'minAdvanceMinutes' => 60,
            'maxAdvanceDays' => 30,
            'slotMinutes' => 20,
            'requireVerifiedPhone' => true,
        ])
            ->assertOk()
            ->assertJsonPath('minAdvanceMinutes', 60)
            ->assertJsonPath('slotMinutes', 20)
            ->assertJsonPath('requireVerifiedPhone', true);

        $this->assertDatabaseHas('tenants', ['id' => $this->tenant->id, 'min_advance_minutes' => 60, 'slot_minutes' => 20]);
        $this->assertDatabaseHas('tenant_audit_logs', ['tenant_id' => $this->tenant->id, 'action' => 'appointment_settings_changed']);
    }

    // -- Configurações de pagamento -----------------------------------------

    public function test_pagamento_online_exige_conta_ativa(): void
    {
        $this->planoSaas();
        $this->patchJson('/api/configuracoes/pagamento', ['onlinePaymentEnabled' => true])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('onlinePaymentEnabled');

        $this->assertDatabaseHas('tenants', ['id' => $this->tenant->id, 'online_payment_enabled' => false]);
    }

    public function test_pagamento_online_habilita_com_conta_ativa(): void
    {
        $this->planoSaas();
        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'KEY', 'status' => 'active']);

        $this->patchJson('/api/configuracoes/pagamento', ['onlinePaymentEnabled' => true])
            ->assertOk()
            ->assertJsonPath('onlinePaymentEnabled', true)
            ->assertJsonPath('hasActiveAccount', true);

        $this->assertDatabaseHas('tenant_audit_logs', ['tenant_id' => $this->tenant->id, 'action' => 'payment_settings_changed']);
    }

    // -- Configurações de WhatsApp ------------------------------------------

    public function test_whatsapp_modo_tenant_exige_feature(): void
    {
        $this->patchJson('/api/configuracoes/whatsapp', ['mode' => 'tenant'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('mode');
    }

    public function test_whatsapp_modo_tenant_exige_conta_ativa(): void
    {
        $this->darPlanoComWhatsApp();

        $this->patchJson('/api/configuracoes/whatsapp', ['mode' => 'tenant'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('mode');
    }

    public function test_whatsapp_modo_tenant_ok_com_feature_e_conta_e_audita(): void
    {
        $this->darPlanoComWhatsApp();
        WhatsAppAccount::create(['provider' => 'meta', 'phone_number_id' => 'PN', 'access_token' => 'SECRET', 'status' => 'active']);

        $resp = $this->patchJson('/api/configuracoes/whatsapp', ['mode' => 'tenant'])
            ->assertOk()
            ->assertJsonPath('mode', 'tenant');

        // Nenhum segredo vaza no payload.
        $this->assertStringNotContainsString('SECRET', $resp->getContent());

        $this->assertDatabaseHas('tenant_audit_logs', ['tenant_id' => $this->tenant->id, 'action' => 'whatsapp_mode_changed']);

        // Voltar para plataforma é sempre permitido.
        $this->patchJson('/api/configuracoes/whatsapp', ['mode' => 'platform'])
            ->assertOk()
            ->assertJsonPath('mode', 'platform');
    }

    // -- Exceções de agenda --------------------------------------------------

    public function test_schedule_exception_crud(): void
    {
        $this->criarBarbeiro();

        $criado = $this->postJson('/api/schedule-exceptions', [
            'barbeiroId' => 'b1', 'data' => '2026-07-10', 'diaInteiro' => false,
            'inicioMin' => 600, 'fimMin' => 720, 'tipo' => 'bloqueio', 'motivo' => 'Almoço estendido',
        ])->assertCreated()->json();

        $this->getJson('/api/schedule-exceptions?barbeiroId=b1&de=2026-07-01&ate=2026-07-31')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonFragment(['tipo' => 'bloqueio', 'inicioMin' => 600]);

        $this->deleteJson("/api/schedule-exceptions/{$criado['id']}")->assertNoContent();
        $this->assertDatabaseMissing('schedule_exceptions', ['id' => $criado['id']]);
    }

    public function test_agendamento_bloqueado_por_excecao_dia_inteiro(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        ScheduleException::create([
            'id' => 'e1', 'tenant_id' => 'x', 'barbeiro_id' => null, 'data' => '2026-07-08',
            'dia_inteiro' => true, 'tipo' => 'feriado',
        ]);

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_agendamento_bloqueado_por_excecao_do_barbeiro(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        ScheduleException::create([
            'id' => 'e2', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'data' => '2026-07-08',
            'dia_inteiro' => false, 'inicio_min' => 540, 'fim_min' => 660, 'tipo' => 'folga',
        ]);

        // 10h (600) cai dentro da folga 9h–11h.
        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'inicioMin' => 600]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_agendamento_respeita_max_antecedencia(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        $this->tenant->update(['max_advance_days' => 30]);

        $muitoLonge = Carbon::now(config('tenant.timezone'))->addDays(90)->toDateString();

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => $muitoLonge]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_agendamento_exige_telefone_verificado_quando_configurado(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        $this->tenant->update(['require_verified_phone' => true]);

        $cliente = Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago', 'telefone' => '(11) 90000-0000',
            'telefone_verificado_em' => null, 'cliente_desde' => '2024-01-01',
        ]);
        Sanctum::actingAs($cliente);

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'clienteId' => 'c1']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('telefone');

        $cliente->update(['telefone_verificado_em' => now()]);
        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'clienteId' => 'c1']))
            ->assertCreated();
    }

    public function test_cliente_nao_cancela_com_allow_cancellation_desligado(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        $this->tenant->update(['allow_cancellation' => false]);

        $cliente = Cliente::create(['id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago', 'telefone' => '(11) 90000-0000', 'cliente_desde' => '2024-01-01']);
        $ag = Agendamento::create([
            'id' => 'a1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-20', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]);
        Sanctum::actingAs($cliente);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('status');
    }

    public function test_admin_cancela_mesmo_com_allow_cancellation_desligado(): void
    {
        // Sem token de cliente (fluxo admin/recepção) a política não se aplica.
        $this->criarBarbeiro();
        $this->criarServico();
        $this->tenant->update(['allow_cancellation' => false]);

        $ag = Agendamento::create([
            'id' => 'a1', 'tenant_id' => 'x', 'cliente_id' => null, 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-20', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();
    }

    public function test_cliente_nao_cancela_dentro_do_limite_de_horas(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        $this->tenant->update(['allow_cancellation' => true, 'cancellation_limit_hours' => 2]);

        $cliente = Cliente::create(['id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago', 'telefone' => '(11) 90000-0000', 'cliente_desde' => '2024-01-01']);
        // Hoje 09:00; agendamento às 10:00 (600) → só 1h de antecedência (< 2h).
        $ag = Agendamento::create([
            'id' => 'a1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-01', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]);
        Sanctum::actingAs($cliente);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('status');
    }

    public function test_cliente_nao_reagenda_com_allow_reschedule_desligado(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();
        $this->tenant->update(['allow_reschedule' => false]);

        $cliente = Cliente::create(['id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago', 'telefone' => '(11) 90000-0000', 'cliente_desde' => '2024-01-01']);
        $ag = Agendamento::create([
            'id' => 'a1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-20', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]);
        Sanctum::actingAs($cliente);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['inicioMin' => 660])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_agendamento_concorrente_no_mesmo_horario_e_rejeitado(): void
    {
        $this->criarBarbeiro();
        $this->criarServico();

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'inicioMin' => 600]))
            ->assertCreated();

        // Segunda reserva do mesmo horário revalida sob a transação e é barrada.
        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'inicioMin' => 600]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('inicioMin');

        $this->assertSame(1, Agendamento::where('barbeiro_id', 'b1')->where('inicio_min', 600)->count());
    }

    // -- Sem preferência (barbeiro escolhido pelo backend) ------------------

    public function test_sem_preferencia_escolhe_barbeiro_livre(): void
    {
        $this->criarServico();
        $this->criarBarbeiro(['id' => 'b1', 'nome' => 'Rafael Torres', 'iniciais' => 'RT']);
        $this->criarBarbeiro(['id' => 'b2', 'nome' => 'Bruno Alves', 'iniciais' => 'BA']);

        // b1 ocupado às 10h; b2 livre. "any" deve cair no b2, nunca falhar.
        Agendamento::create([
            'id' => 'a0', 'tenant_id' => 'x', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-08', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]);

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'inicioMin' => 600, 'barbeiroId' => 'any']))
            ->assertCreated()
            ->assertJsonPath('barbeiroId', 'b2');
    }

    public function test_sem_preferencia_falha_quando_ninguem_disponivel(): void
    {
        $this->criarServico();
        $this->criarBarbeiro(['id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RT']);
        $this->criarBarbeiro(['id' => 'b2', 'nome' => 'Bruno', 'iniciais' => 'BA']);

        foreach (['b1', 'b2'] as $i => $bid) {
            Agendamento::create([
                'id' => "a{$i}", 'tenant_id' => 'x', 'servico_nome' => 'Corte', 'barbeiro_id' => $bid,
                'data' => '2026-07-08', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
            ]);
        }

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'inicioMin' => 600, 'barbeiroId' => 'any']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('inicioMin');
    }

    public function test_sem_preferencia_respeita_allow_no_preference_off(): void
    {
        $this->criarServico();
        $this->criarBarbeiro();
        $this->tenant->update(['allow_no_preference' => false]);

        $this->postJson('/api/agendamentos', $this->payloadAgendamento(['data' => '2026-07-08', 'inicioMin' => 600, 'barbeiroId' => 'any']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('barbeiroId');
    }

    public function test_disponibilidade_any_une_barbeiros(): void
    {
        $this->tenant->update(['slot_minutes' => 30, 'horarios' => $this->horariosJanela(480, 600)]);
        $this->criarBarbeiro(['id' => 'b1', 'inicio_min' => 480, 'fim_min' => 600]);
        $this->criarBarbeiro(['id' => 'b2', 'nome' => 'Bruno', 'iniciais' => 'BA', 'inicio_min' => 480, 'fim_min' => 600]);

        // b1 ocupado às 510; para "any" o 510 continua disponível (b2 livre).
        Agendamento::create([
            'id' => 'a1', 'tenant_id' => 'x', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => '2026-07-08', 'inicio_min' => 510, 'duracao_min' => 30, 'status' => 'agendado',
        ]);

        $bespecifico = $this->getJson('/api/agendamentos/disponibilidade?barbeiroId=b1&data=2026-07-08&duracaoMin=30')->assertOk();
        $this->assertNotContains(510, collect($bespecifico->json('slots'))->pluck('inicioMin')->all());

        $qualquer = $this->getJson('/api/agendamentos/disponibilidade?barbeiroId=any&data=2026-07-08&duracaoMin=30')->assertOk();
        $this->assertContains(510, collect($qualquer->json('slots'))->pluck('inicioMin')->all());
    }

    // -- Auditoria de mudanças sensíveis ------------------------------------

    public function test_desativar_barbeiro_gera_auditoria(): void
    {
        $this->criarBarbeiro();

        $this->patchJson('/api/barbeiros/b1', [
            'nome' => 'Rafael Torres', 'cor' => '#C9A227', 'especialidades' => 'Degradê',
            'diasTrabalho' => [2, 3, 4, 5, 6], 'inicioMin' => 480, 'fimMin' => 1200, 'ativo' => false,
        ])->assertOk();

        $this->assertDatabaseHas('tenant_audit_logs', [
            'tenant_id' => $this->tenant->id, 'action' => 'barber_disabled', 'target_id' => 'b1',
        ]);
    }

    public function test_troca_de_papel_gera_auditoria(): void
    {
        foreach (['dono', 'gerente', 'barbeiro', 'recepcao'] as $papel) {
            Role::findOrCreate($papel, 'web');
        }

        $user = app(CurrentTenant::class)->run($this->tenant, function () {
            $u = User::create(['name' => 'Ana', 'email' => 'ana@x.com', 'password' => 'segredo123']);
            $u->syncRoles(['recepcao']);

            return $u;
        });

        $this->patchJson("/api/usuarios/{$user->id}", [
            'nome' => 'Ana', 'email' => 'ana@x.com', 'perfil' => 'gerente',
        ])->assertOk();

        $this->assertDatabaseHas('tenant_audit_logs', [
            'tenant_id' => $this->tenant->id, 'action' => 'user_role_changed', 'target_id' => $user->id,
        ]);
    }

    // -- Helpers -------------------------------------------------------------

    private function horariosJanela(int $inicio, int $fim): array
    {
        return array_map(fn () => ['aberto' => true, 'inicioMin' => $inicio, 'fimMin' => $fim], range(0, 6));
    }

    private function payloadAgendamento(array $overrides = []): array
    {
        return array_merge([
            'servicoNome' => 'Corte', 'servicoId' => 's1', 'barbeiroId' => 'b1',
            'data' => '2026-07-08', 'inicioMin' => 600, 'duracaoMin' => 30,
        ], $overrides);
    }

    private function darPlanoComWhatsApp(): void
    {
        $plano = SaasPlan::create([
            'id' => 'plano-pro', 'nome' => 'Pro', 'slug' => 'pro', 'preco' => 99,
            'billing_interval' => 'monthly', 'trial_days' => 0,
            'allow_custom_whatsapp' => true, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
        $this->tenant->update(['saas_plan_id' => $plano->id]);
    }
}

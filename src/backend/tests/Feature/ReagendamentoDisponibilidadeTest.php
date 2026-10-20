<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReagendamentoDisponibilidadeTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Agendamento $reserva;

    private Servico $servico;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-10-19 08:00', 'America/Sao_Paulo'));
        $this->tenant->update(['horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200]), 'slot_minutes' => 30, 'cancellation_limit_hours' => 0]);
        $this->garantirBarbeiro('b1');
        $this->cliente = Cliente::factory()->create();
        $this->servico = Servico::create(['nome' => 'Corte QA', 'duracao_min' => 45, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->reserva = $this->appointment($this->cliente, 'b1', '2026-10-22', 720);
    }

    private function appointment(Cliente $cliente, string $barber, string $date, int $start): Agendamento
    {
        return Agendamento::create(['cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome, 'servico_id' => $this->servico->id, 'servico_nome' => $this->servico->nome, 'barbeiro_id' => $barber, 'data' => $date, 'inicio_min' => $start, 'duracao_min' => 45, 'status' => 'confirmado', 'pago' => false, 'assinante' => false, 'forma_pagamento' => 'local']);
    }

    private function url(?string $ignore = null, string $barber = 'b1', string $date = '2026-10-22'): string
    {
        return '/api/agendamentos/disponibilidade?'.http_build_query(array_filter(['barbeiroId' => $barber, 'data' => $date, 'duracaoMin' => 45, 'agendamentoId' => $ignore], fn ($value) => $value !== null));
    }

    public function test_own_overlap_is_available_but_third_party_conflicts_remain_and_patch_persists(): void
    {
        $this->appointment(Cliente::factory()->create(), 'b1', '2026-10-22', 840);
        Sanctum::actingAs($this->cliente);
        $normal = $this->getJson($this->url())->assertOk()->json('slots');
        $this->assertNotContains(750, array_column($normal, 'inicioMin'));
        $slots = $this->getJson($this->url($this->reserva->id))->assertOk()->json('slots');
        $this->assertContains(720, array_column($slots, 'inicioMin'));
        $this->assertContains(750, array_column($slots, 'inicioMin'));
        $this->assertNotContains(810, array_column($slots, 'inicioMin'));
        $this->assertSame(720, $this->reserva->fresh()->inicio_min);
        $this->patchJson('/api/agendamentos/'.$this->reserva->id, ['inicioMin' => 750])->assertOk()->assertJsonPath('inicioMin', 750);
        $this->patchJson('/api/agendamentos/'.$this->reserva->id, ['inicioMin' => 810])->assertUnprocessable();
        $this->assertSame(750, $this->reserva->fresh()->inicio_min);
    }

    public function test_anonymous_cannot_exclude_a_reservation_but_normal_availability_stays_public(): void
    {
        $this->getJson($this->url())->assertOk();
        $this->getJson($this->url($this->reserva->id))->assertUnauthorized();
    }

    public function test_other_customer_cannot_exclude_a_reservation(): void
    {
        Sanctum::actingAs(Cliente::factory()->create());
        $this->getJson($this->url($this->reserva->id))->assertForbidden();
    }

    public function test_foreign_tenant_reservation_is_not_found(): void
    {
        $foreign = $this->criarTenant('outra-unidade-qa', 'outra-unidade-qa');
        $this->comoTenant($foreign);
        $foreignClient = Cliente::factory()->create();
        $this->garantirBarbeiro('foreign-barber');
        $foreignAppointment = Agendamento::create(['cliente_id' => $foreignClient->id, 'cliente_nome' => 'QA', 'servico_nome' => 'Outro corte', 'barbeiro_id' => 'foreign-barber', 'data' => '2026-10-22', 'inicio_min' => 720, 'duracao_min' => 45, 'status' => 'confirmado']);
        $this->comoTenant($this->tenant);
        Sanctum::actingAs($this->cliente);
        $this->getJson($this->url($foreignAppointment->id))->assertNotFound();
    }

    public function test_only_authorized_staff_can_exclude_appointment(): void
    {
        foreach (['dono', 'gerente', 'recepcao'] as $role) {
            $this->atuarComo($role);
            $this->assertContains(750, array_column($this->getJson($this->url($this->reserva->id))->assertOk()->json('slots'), 'inicioMin'));
        }
        $barber = $this->atuarComo('barbeiro');
        $barber->update(['barbeiro_id' => 'b1']);
        $this->getJson($this->url($this->reserva->id))->assertOk();
        $this->garantirBarbeiro('b2');
        $barber->update(['barbeiro_id' => 'b2']);
        $this->getJson($this->url($this->reserva->id))->assertForbidden();
    }

    public function test_other_day_and_professional_still_use_their_own_conflicts(): void
    {
        $this->garantirBarbeiro('b2');
        $third = Cliente::factory()->create();
        $this->appointment($third, 'b2', '2026-10-22', 720);
        $this->appointment($third, 'b1', '2026-10-23', 720);
        Sanctum::actingAs($this->cliente);
        foreach ([['b2', '2026-10-22'], ['b1', '2026-10-23']] as [$barber, $date]) {
            $slots = $this->getJson($this->url($this->reserva->id, $barber, $date))->assertOk()->json('slots');
            $this->assertNotContains(750, array_column($slots, 'inicioMin'));
            $this->assertContains(780, array_column($slots, 'inicioMin'));
        }
        $this->patchJson('/api/agendamentos/'.$this->reserva->id, ['barbeiroId' => 'b2', 'data' => '2026-10-23', 'inicioMin' => 750])->assertOk();
        $this->assertDatabaseHas('agendamentos', ['id' => $this->reserva->id, 'barbeiro_id' => 'b2', 'data' => '2026-10-23', 'inicio_min' => 750]);
    }

    public function test_no_preference_excludes_only_the_authorized_reservation(): void
    {
        Sanctum::actingAs($this->cliente);
        $slots = $this->getJson($this->url($this->reserva->id, 'any'))->assertOk()->json('slots');
        $this->assertContains(750, array_column($slots, 'inicioMin'));
    }

    public function test_exclusion_id_must_be_a_string(): void
    {
        Sanctum::actingAs($this->cliente);
        $this->getJson($this->url().'&agendamentoId[]=invalid')->assertUnprocessable()->assertJsonValidationErrorFor('agendamentoId');
    }
}

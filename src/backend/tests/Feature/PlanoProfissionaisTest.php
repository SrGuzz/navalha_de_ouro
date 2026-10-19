<?php

namespace Tests\Feature;

use App\Events\AppointmentRescheduled;
use App\Jobs\EnviarNotificacaoPush;
use App\Jobs\SendMembershipEmail;
use App\Mail\MembershipPlanChangedMail;
use App\Mail\MembershipWelcomeMail;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\Plano;
use App\Models\PlanoBenefitVersion;
use App\Models\PushInscricao;
use App\Models\Servico;
use App\Models\TenantAuditLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PlanoProfissionaisTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Servico $servico;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-10-19 08:00', 'America/Sao_Paulo'));
        $this->tenant->update(['horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200])]);
        foreach (['joao', 'pedro', 'carlos'] as $id) {
            $this->garantirBarbeiro($id);
        }
        $this->cliente = Cliente::factory()->create();
        $this->servico = Servico::create(['nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true]);
        $this->atuarComoDono();
    }

    private function criarPlano(array $rule): Plano
    {
        $id = $this->postJson('/api/planos', ['nome' => 'Clube', 'precoMensal' => 99, 'servicosIncluidos' => [$this->item($rule)]])->assertCreated()->json('id');
        $plano = Plano::findOrFail($id);
        Assinatura::create(['cliente_id' => $this->cliente->id, 'plano_id' => $id, 'status' => 'ativo', 'billing_cycle' => 'mensal', 'benefit_version_id' => $plano->benefit_version_id]);
        Sanctum::actingAs($this->cliente);

        return $plano;
    }

    private function item(array $rule): array
    {
        return ['servicoId' => $this->servico->id, 'quantidade' => 4, 'professionalRule' => $rule];
    }

    private function reserva(string $barbeiro, int $inicio = 600): array
    {
        return ['servicoId' => $this->servico->id, 'servicoNome' => 'Corte', 'barbeiroId' => $barbeiro, 'data' => '2026-10-22', 'inicioMin' => $inicio, 'duracaoMin' => 30, 'formaPagamento' => 'plano'];
    }

    private function flexible(): array
    {
        return ['mode' => 'flexible', 'groups' => [['id' => 'joao', 'barberIds' => ['joao'], 'limit' => 2]]];
    }

    public function test_selected_rejects_other_professional_in_preview_and_booking(): void
    {
        $this->criarPlano(['mode' => 'selected', 'barberIds' => ['joao']]);
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->servico->id.'&barbeiroId=pedro&data=2026-10-22')->assertOk()->assertJsonPath('canUse', false)->assertJsonPath('eligibleBarberIds', ['joao']);
        $this->postJson('/api/agendamentos', $this->reserva('pedro'))->assertUnprocessable()->assertJsonValidationErrorFor('formaPagamento');
        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_flexible_allows_four_other_uses_but_only_two_joao(): void
    {
        $this->criarPlano($this->flexible());
        foreach ([600, 660] as $inicio) {
            $this->postJson('/api/agendamentos', $this->reserva('joao', $inicio))->assertCreated();
        }
        $this->postJson('/api/agendamentos', $this->reserva('joao', 720))->assertUnprocessable();
        $this->postJson('/api/agendamentos', $this->reserva('pedro', 720))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('carlos', 780))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('pedro', 840))->assertUnprocessable();
        $this->assertDatabaseCount('agendamentos', 4);
    }

    public function test_separate_group_cannot_borrow_reserved_uses(): void
    {
        $this->criarPlano(['mode' => 'separate', 'groups' => [['id' => 'joao', 'barberIds' => ['joao'], 'limit' => 2], ['id' => 'outros', 'barberIds' => ['pedro', 'carlos'], 'limit' => 2]]]);
        $this->postJson('/api/agendamentos', $this->reserva('pedro', 600))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('carlos', 660))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('pedro', 720))->assertUnprocessable();
        $this->postJson('/api/agendamentos', $this->reserva('joao', 720))->assertCreated();
    }

    public function test_plan_edit_keeps_existing_contract_and_usage(): void
    {
        $plano = $this->criarPlano($this->flexible());
        $this->postJson('/api/agendamentos', $this->reserva('joao', 600))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('joao', 660))->assertCreated();
        $this->atuarComoDono();
        $this->patchJson('/api/planos/'.$plano->id, ['servicosIncluidos' => [$this->item(['mode' => 'any'])]])->assertOk();
        Sanctum::actingAs($this->cliente);
        $this->postJson('/api/agendamentos', $this->reserva('joao', 720))->assertUnprocessable();
        $this->postJson('/api/agendamentos', $this->reserva('pedro', 720))->assertCreated();
    }

    public function test_transfer_revalidates_group_and_excludes_own_usage(): void
    {
        $this->criarPlano($this->flexible());
        $this->postJson('/api/agendamentos', $this->reserva('joao', 600))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('joao', 660))->assertCreated();
        $id = $this->postJson('/api/agendamentos', $this->reserva('pedro', 720))->assertCreated()->json('id');
        $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'joao'])->assertUnprocessable();
        $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'carlos'])->assertOk()->assertJsonPath('barbeiroId', 'carlos');
        $this->assertSame(3, Agendamento::where('forma_pagamento', 'plano')->count());
    }

    public function test_overlapping_groups_and_foreign_or_inactive_barber_are_rejected(): void
    {
        $this->garantirBarbeiro('inativo', ['ativo' => false]);
        $foreign = $this->criarTenant('foreign-professionals', 'foreign-professionals');
        $this->comoTenant($foreign);
        $this->garantirBarbeiro('foreign-barber');
        $this->comoTenant($this->tenant);
        foreach ([['mode' => 'selected', 'barberIds' => ['missing']], ['mode' => 'selected', 'barberIds' => ['foreign-barber']], ['mode' => 'selected', 'barberIds' => ['inativo']], ['mode' => 'separate', 'groups' => [['barberIds' => ['joao'], 'limit' => 2]]], ['mode' => 'flexible', 'groups' => [['barberIds' => ['joao'], 'limit' => 2], ['barberIds' => ['joao'], 'limit' => 2]]]] as $rule) {
            $this->postJson('/api/planos', ['nome' => 'Invalido', 'precoMensal' => 99, 'servicosIncluidos' => [$this->item($rule)]])->assertUnprocessable();
        }
        $this->assertDatabaseCount('planos', 0);
    }

    public function test_flexible_remainder_can_use_all_four_without_using_joao(): void
    {
        $this->criarPlano($this->flexible());
        foreach ([600, 660, 720, 780] as $start) {
            $this->postJson('/api/agendamentos', $this->reserva('pedro', $start))->assertCreated();
        }
        $this->postJson('/api/agendamentos', $this->reserva('joao', 840))->assertUnprocessable();
    }

    public function test_any_selects_only_available_professional_with_remaining_quota(): void
    {
        $this->criarPlano(['mode' => 'selected', 'barberIds' => ['joao']]);
        $id = $this->postJson('/api/agendamentos', $this->reserva('any'))->assertCreated()->assertJsonPath('barbeiroId', 'joao')->json('id');
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->servico->id.'&data=2026-10-22&inicioMin=600')
            ->assertOk()->assertJsonPath('canUse', false);
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->servico->id.'&data=2026-10-22&inicioMin=600&barbeiroId=joao&agendamentoId='.$id)
            ->assertOk()->assertJsonPath('canUse', true)->assertJsonPath('used', 0);
        $this->postJson('/api/agendamentos', $this->reserva('any'))->assertUnprocessable();
    }

    public function test_preview_cannot_ignore_another_customers_reservation(): void
    {
        $this->criarPlano($this->flexible());
        $id = $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated()->json('id');
        $other = Cliente::factory()->create();
        Sanctum::actingAs($other);
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->servico->id.'&agendamentoId='.$id)->assertForbidden();
    }

    public function test_legacy_version_zero_survives_item_removal_and_renewal(): void
    {
        $plan = Plano::create(['nome' => 'Legado', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        $plan->itens()->create(['servico_id' => $this->servico->id, 'servico_nome' => 'Corte', 'quantidade' => 4]);
        $subscription = Assinatura::create(['cliente_id' => $this->cliente->id, 'plano_id' => $plan->id, 'status' => 'ativo', 'provider_subscription_id' => 'sub_professional', 'billing_cycle' => 'mensal']);
        $this->patchJson('/api/planos/'.$plan->id, ['servicosIncluidos' => []])->assertOk();
        $this->assertDatabaseHas('plano_benefit_versions', ['plano_id' => $plan->id, 'number' => 0]);
        config()->set('payments.asaas.webhook_token', 'professional-key');
        $this->postJson('/api/webhooks/payments/asaas', ['id' => 'evt_professional_renewal', 'event' => 'PAYMENT_CONFIRMED', 'payment' => ['id' => 'pay_professional', 'subscription' => 'sub_professional', 'status' => 'CONFIRMED', 'confirmedDate' => '2026-10-20']], ['asaas-access-token' => 'professional-key'])->assertOk();
        $this->assertNull($subscription->fresh()->benefit_version_id);
        Sanctum::actingAs($this->cliente);
        $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated();
        $this->assertDatabaseHas('agendamentos', ['benefit_version_id' => PlanoBenefitVersion::where('plano_id', $plan->id)->where('number', 0)->value('id')]);
    }

    public function test_cancel_refunds_group_noshow_consumes_and_reopen_rechecks(): void
    {
        $this->criarPlano($this->flexible());
        $first = $this->postJson('/api/agendamentos', $this->reserva('joao', 600))->assertCreated()->json('id');
        $second = $this->postJson('/api/agendamentos', $this->reserva('joao', 660))->assertCreated()->json('id');
        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/'.$first, ['status' => 'noshow'])->assertOk();
        $this->patchJson('/api/agendamentos/'.$second, ['status' => 'cancelado'])->assertOk();
        Sanctum::actingAs($this->cliente);
        $this->postJson('/api/agendamentos', $this->reserva('joao', 720))->assertCreated();
        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/'.$second, ['status' => 'confirmado'])->assertUnprocessable();
        $this->patchJson('/api/agendamentos/'.$second, ['status' => 'confirmado', 'barbeiroId' => 'pedro'])->assertOk();
    }

    public function test_existing_comanda_keeps_coverage_and_never_consumes_second_use(): void
    {
        $plan = $this->criarPlano($this->flexible());
        $id = $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated()->json('id');
        $this->atuarComoDono();
        $this->patchJson('/api/planos/'.$plan->id, ['servicosIncluidos' => []])->assertOk();
        $command = $this->postJson('/api/comandas', ['agendamentoId' => $id])->assertCreated()->assertJsonPath('itens.0.coberto', true)->json('id');
        $this->postJson('/api/comandas', ['agendamentoId' => $id])->assertOk()->assertJsonPath('id', $command);
        $this->postJson('/api/comandas/'.$command.'/itens', ['tipo' => 'servico', 'servicoId' => $this->servico->id, 'coberto' => true])->assertCreated()->assertJsonPath('itens.1.coberto', false);
        Sanctum::actingAs($this->cliente);
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->servico->id.'&data=2026-10-22')->assertOk()->assertJsonPath('used', 1)->assertJsonPath('remaining', 3);
    }

    public function test_patch_cannot_convert_cash_reservation_into_unchecked_benefit(): void
    {
        $this->criarPlano(['mode' => 'selected', 'barberIds' => ['joao']]);
        $payload = $this->reserva('pedro');
        $payload['formaPagamento'] = 'local';
        $id = $this->postJson('/api/agendamentos', $payload)->assertCreated()->json('id');
        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/'.$id, ['formaPagamento' => 'plano'])->assertUnprocessable()->assertJsonValidationErrorFor('formaPagamento');
        $this->assertDatabaseHas('agendamentos', ['id' => $id, 'forma_pagamento' => 'local', 'assinante' => false]);
    }

    public function test_barber_cannot_transfer_own_reservation_to_another_barber(): void
    {
        $this->criarPlano(['mode' => 'any']);
        $id = $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated()->json('id');
        $staff = $this->atuarComo('barbeiro');
        $staff->forceFill(['barbeiro_id' => 'joao'])->save();
        $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'pedro'])->assertForbidden();
        $this->assertDatabaseHas('agendamentos', ['id' => $id, 'barbeiro_id' => 'joao']);
    }

    public function test_service_quantities_and_professional_rules_are_independent(): void
    {
        $beard = Servico::create(['nome' => 'Barba', 'duracao_min' => 30, 'preco' => 40, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true]);
        $id = $this->postJson('/api/planos', ['nome' => 'Clube misto', 'precoMensal' => 99, 'servicosIncluidos' => [
            $this->item($this->flexible()),
            ['servicoId' => $beard->id, 'quantidade' => 1, 'professionalRule' => ['mode' => 'selected', 'barberIds' => ['pedro']]],
        ]])->assertCreated()->json('id');
        Assinatura::create(['cliente_id' => $this->cliente->id, 'plano_id' => $id, 'status' => 'ativo', 'billing_cycle' => 'mensal', 'benefit_version_id' => Plano::findOrFail($id)->benefit_version_id]);
        Sanctum::actingAs($this->cliente);
        $this->postJson('/api/agendamentos', $this->reserva('joao', 600))->assertCreated();
        $payload = array_merge($this->reserva('joao', 660), ['servicoId' => $beard->id, 'servicoNome' => 'Barba']);
        $this->postJson('/api/agendamentos', $payload)->assertUnprocessable();
        $payload['barbeiroId'] = 'pedro';
        $this->postJson('/api/agendamentos', $payload)->assertCreated();
        $payload['inicioMin'] = 720;
        $this->postJson('/api/agendamentos', $payload)->assertUnprocessable();
        $this->postJson('/api/agendamentos', $this->reserva('joao', 720))->assertCreated();
        $this->postJson('/api/agendamentos', $this->reserva('joao', 780))->assertUnprocessable();
        $this->postJson('/api/agendamentos', $this->reserva('carlos', 780))->assertCreated();
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->servico->id.'&data=2026-10-22')->assertOk()->assertJsonPath('used', 3)->assertJsonPath('remaining', 1);
        $this->getJson('/api/assinatura/beneficio?servicoId='.$beard->id.'&data=2026-10-22')->assertOk()->assertJsonPath('used', 1)->assertJsonPath('remaining', 0);
    }

    public function test_transfer_records_old_and_new_professional_and_notifies_once(): void
    {
        $this->criarPlano($this->flexible());
        $id = $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated()->json('id');
        $staff = User::factory()->create(['barbeiro_id' => 'pedro']);
        PushInscricao::create(['dono_tipo' => PushInscricao::DONO_USER, 'dono_id' => (string) $staff->id, 'endpoint' => 'https://push.invalid/transfer', 'endpoint_hash' => hash('sha256', 'https://push.invalid/transfer'), 'chave_p256dh' => 'key', 'chave_auth' => 'auth']);
        config()->set('webpush.vapid.public_key', 'test-public');
        config()->set('webpush.vapid.private_key', 'test-private');
        Bus::fake([EnviarNotificacaoPush::class]);
        Event::fake([AppointmentRescheduled::class]);
        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'pedro'])->assertOk();
        $log = TenantAuditLog::where('action', 'appointment_rescheduled')->where('target_id', $id)->sole();
        $this->assertSame('joao', $log->metadata['from']['barbeiroId']);
        $this->assertSame('pedro', $log->metadata['to']['barbeiroId']);
        Event::assertDispatched(AppointmentRescheduled::class, fn ($event) => $event->agendamentoId === $id);
        Bus::assertDispatched(EnviarNotificacaoPush::class, fn ($job) => $job->donoIds === [(string) $staff->id]);
        $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'pedro'])->assertOk();
        $this->assertSame(1, TenantAuditLog::where('action', 'appointment_rescheduled')->where('target_id', $id)->count());
        Event::assertDispatchedTimes(AppointmentRescheduled::class, 1);
        Bus::assertDispatchedTimes(EnviarNotificacaoPush::class, 1);
    }

    public function test_transfer_is_blocked_for_open_or_closed_comanda_and_keeps_snapshots(): void
    {
        $this->criarPlano($this->flexible());
        foreach (['aberta', 'fechada'] as $i => $state) {
            Sanctum::actingAs($this->cliente);
            $id = $this->postJson('/api/agendamentos', $this->reserva('joao', 600 + $i * 60))->assertCreated()->json('id');
            $this->atuarComoDono();
            $command = $this->postJson('/api/comandas', ['agendamentoId' => $id])->assertCreated()->json('id');
            Comanda::whereKey($command)->update(['status' => $state]);
            $before = Agendamento::findOrFail($id)->getAttributes();
            $commandBefore = Comanda::with('itens')->findOrFail($command)->toArray();
            $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'pedro'])->assertUnprocessable()->assertJsonValidationErrorFor('barbeiroId');
            $this->assertSame($before, Agendamento::findOrFail($id)->getAttributes());
            $this->assertSame($commandBefore, Comanda::with('itens')->findOrFail($command)->toArray());
            $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'joao'])->assertOk();
        }
    }

    public function test_transfer_does_not_rewrite_started_completed_or_noshow_history(): void
    {
        $this->criarPlano(['mode' => 'any']);
        foreach (['andamento', 'concluido', 'noshow'] as $i => $state) {
            Sanctum::actingAs($this->cliente);
            $id = $this->postJson('/api/agendamentos', $this->reserva('joao', 600 + $i * 60))->assertCreated()->json('id');
            Agendamento::whereKey($id)->update(['status' => $state]);
            $this->atuarComoDono();
            $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'pedro'])->assertUnprocessable()->assertJsonValidationErrorFor('barbeiroId');
            $this->assertDatabaseHas('agendamentos', ['id' => $id, 'barbeiro_id' => 'joao', 'status' => $state]);
        }
    }

    public function test_associative_rule_arrays_are_rejected_without_creating_plan(): void
    {
        foreach ([
            ['mode' => 'selected', 'barberIds' => ['custom' => 'joao']],
            ['mode' => 'flexible', 'groups' => ['custom' => ['barberIds' => ['joao'], 'limit' => 2]]],
            ['mode' => 'flexible', 'groups' => [['barberIds' => ['custom' => 'joao'], 'limit' => 2]]],
        ] as $rule) {
            $this->postJson('/api/planos', ['nome' => 'Invalid shape', 'precoMensal' => 99, 'servicosIncluidos' => [$this->item($rule)]])->assertUnprocessable();
        }
        $this->assertDatabaseCount('planos', 0);
    }

    public function test_delayed_membership_emails_keep_contracted_items_after_catalog_edit(): void
    {
        $this->cliente->update(['email' => 'assinante-qa@example.test']);
        $plan = $this->criarPlano($this->flexible());
        $subscription = Assinatura::where('cliente_id', $this->cliente->id)->sole();
        $subscription->update(['next_due_date' => '2026-11-19']);
        $job = new SendMembershipEmail($this->tenant->id, $subscription->id, SendMembershipEmail::BOAS_VINDAS);
        $this->atuarComoDono();
        $this->patchJson('/api/planos/'.$plan->id, ['servicosIncluidos' => []])->assertOk();
        Mail::fake();
        $job->handle();
        (new SendMembershipEmail($this->tenant->id, $subscription->id, SendMembershipEmail::TROCA_PLANO, 'Anterior'))->handle();
        foreach ([MembershipWelcomeMail::class, MembershipPlanChangedMail::class] as $type) {
            Mail::assertSent($type, fn ($mail) => $mail->dados['itens'] === ['4'.mb_chr(215).' Corte']);
        }
    }

    public function test_comanda_uses_professional_reread_under_appointment_lock(): void
    {
        Sanctum::actingAs($this->cliente);
        $payload = $this->reserva('joao');
        $payload['formaPagamento'] = 'local';
        $id = $this->postJson('/api/agendamentos', $payload)->assertCreated()->json('id');
        $this->atuarComoDono();
        $interleaved = false;
        DB::listen(function ($query) use ($id, &$interleaved) {
            // The first SELECT already has its old result; simulate a transfer
            // committing before store locks and rereads the appointment.
            if (! $interleaved && str_starts_with($query->sql, 'select') && str_contains($query->sql, '"agendamentos"') && in_array($id, $query->bindings, true)) {
                $interleaved = true;
                DB::table('agendamentos')->where('id', $id)->update(['barbeiro_id' => 'pedro']);
            }
        });
        $this->postJson('/api/comandas', ['agendamentoId' => $id])->assertCreated()->assertJsonPath('barbeiroId', 'pedro')->assertJsonPath('barbeiroNome', 'Barbeiro pedro');
        $this->assertTrue($interleaved);
        $this->assertDatabaseHas('agendamentos', ['id' => $id, 'barbeiro_id' => 'pedro']);
    }

    public function test_cancelled_plan_reservation_cannot_open_a_covered_bill_without_reconsuming(): void
    {
        $this->criarPlano($this->flexible());
        $id = $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated()->json('id');
        $this->patchJson('/api/agendamentos/'.$id, ['status' => 'cancelado'])->assertOk();
        $this->atuarComoDono();
        $this->postJson('/api/comandas', ['agendamentoId' => $id])->assertUnprocessable()->assertJsonValidationErrorFor('agendamentoId');
        $this->assertDatabaseCount('comandas', 0);
        $this->assertDatabaseHas('agendamentos', ['id' => $id, 'status' => 'cancelado']);
    }

    public function test_client_reschedule_policy_cannot_be_bypassed_by_stale_same_barber_binding(): void
    {
        $this->criarPlano($this->flexible());
        $id = $this->postJson('/api/agendamentos', $this->reserva('joao'))->assertCreated()->json('id');
        $this->tenant->update(['allow_reschedule' => false]);
        $interleaved = false;
        DB::listen(function ($query) use ($id, &$interleaved) {
            // Route binding keeps Joao while a staff transfer commits Pedro
            // before applyUpdate rereads and locks the appointment.
            if (! $interleaved && str_starts_with($query->sql, 'select') && str_contains($query->sql, '"agendamentos"') && in_array($id, $query->bindings, true)) {
                $interleaved = true;
                DB::table('agendamentos')->where('id', $id)->update(['barbeiro_id' => 'pedro', 'benefit_group_id' => null]);
            }
        });
        $this->patchJson('/api/agendamentos/'.$id, ['barbeiroId' => 'joao'])->assertUnprocessable();
        $this->assertTrue($interleaved);
        $this->assertDatabaseHas('agendamentos', ['id' => $id, 'barbeiro_id' => 'pedro', 'benefit_group_id' => null]);
        $this->assertDatabaseMissing('tenant_audit_logs', ['target_id' => $id, 'action' => 'appointment_rescheduled']);
    }
}

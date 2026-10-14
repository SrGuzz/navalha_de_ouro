<?php

namespace Tests\Feature;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Events\AppointmentRescheduled;
use App\Jobs\ProcessAppointmentReminder;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\ReminderSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Fase D — última correção: reagendamento invalida lembretes antigos (sem apagar
 * o histórico) e cria os do novo horário; e o Job revalida antes de enviar.
 */
class AppointmentRescheduleTest extends TestCase
{
    use RefreshDatabase;

    private const TZ = 'America/Sao_Paulo';

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
        $this->tenant->update(['timezone' => self::TZ]);
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
    }

    private function agendamento(Tenant $tenant, string $data, int $inicioMin): Agendamento
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($data, $inicioMin) {
            $cliente = Cliente::factory()->create(['telefone' => '11999990000']);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id, 'data' => $data, 'inicio_min' => $inicioMin, 'status' => 'agendado',
            ]);
        });
    }

    private function reminder(Tenant $tenant, Agendamento $ag, Carbon $scheduledFor, ReminderStatus $status): AppointmentReminder
    {
        return app(CurrentTenant::class)->run($tenant, fn () => AppointmentReminder::create([
            'agendamento_id' => $ag->id, 'type' => ReminderType::Reminder24h->value,
            'scheduled_for' => $scheduledFor, 'status' => $status->value, 'attempts' => 0,
            'sent_at' => $status === ReminderStatus::Sent ? now() : null,
        ]));
    }

    private function schedFor(Tenant $tenant, string $agId): Carbon
    {
        return app(CurrentTenant::class)->run($tenant, fn () => ReminderSchedule::scheduledFor(Agendamento::find($agId), 24 * 60, self::TZ));
    }

    private function fresh(Tenant $tenant, string $id): AppointmentReminder
    {
        return app(CurrentTenant::class)->run($tenant, fn () => AppointmentReminder::find($id));
    }

    private function remarcar(Tenant $tenant, string $agId, int $inicioMin): void
    {
        app(CurrentTenant::class)->run($tenant, fn () => Agendamento::find($agId)->update(['inicio_min' => $inicioMin]));
        AppointmentRescheduled::dispatch($tenant->id, $agId);
    }

    public function test_reagendar_cancela_reminders_scheduled_antigos(): void
    {
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $antigo = $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Scheduled);

        $this->remarcar($this->tenant, $ag->id, 17 * 60);

        $fresco = $this->fresh($this->tenant, $antigo->id);
        $this->assertSame(ReminderStatus::Cancelled, $fresco->status);
        $this->assertNotNull($fresco->cancelled_at);
    }

    public function test_reagendar_invalida_reminder_dispatched_nao_processado(): void
    {
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $antigo = $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Dispatched);

        $this->remarcar($this->tenant, $ag->id, 17 * 60);

        $this->assertSame(ReminderStatus::Cancelled, $this->fresh($this->tenant, $antigo->id)->status);
    }

    public function test_novos_reminders_criados_para_o_novo_horario(): void
    {
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Scheduled);

        $this->remarcar($this->tenant, $ag->id, 17 * 60);

        $novoSched = $this->schedFor($this->tenant, $ag->id); // agora reflete 17:00
        $novo = app(CurrentTenant::class)->run($this->tenant, fn () => AppointmentReminder::where('agendamento_id', $ag->id)
            ->where('status', ReminderStatus::Scheduled->value)->get());

        $this->assertCount(1, $novo);
        $this->assertTrue($novo->first()->scheduled_for->equalTo($novoSched));
    }

    public function test_reminder_cancelled_nao_envia_whatsapp(): void
    {
        Http::fake();
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $r = $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Cancelled);

        (new ProcessAppointmentReminder($this->tenant->id, $r->id))->handle();

        Http::assertNothingSent();
        $this->assertSame(ReminderStatus::Cancelled, $this->fresh($this->tenant, $r->id)->status);
    }

    public function test_job_antigo_na_fila_nao_envia_apos_reagendamento(): void
    {
        Http::fake();
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        // Lembrete já "despachado" para o horário ANTIGO (14:00).
        $r = $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Dispatched);

        // Agendamento remarcado (17:00) SEM cancelar o lembrete: simula a corrida
        // em que o Job antigo já estava na fila.
        app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::find($ag->id)->update(['inicio_min' => 17 * 60]));

        (new ProcessAppointmentReminder($this->tenant->id, $r->id))->handle();

        // O Job revalida scheduled_for e recusa: não envia e marca cancelled.
        Http::assertNothingSent();
        $this->assertSame(ReminderStatus::Cancelled, $this->fresh($this->tenant, $r->id)->status);
    }

    public function test_reminders_ja_sent_permanecem_no_historico(): void
    {
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $enviado = $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Sent);

        $this->remarcar($this->tenant, $ag->id, 17 * 60);

        $fresco = $this->fresh($this->tenant, $enviado->id);
        $this->assertSame(ReminderStatus::Sent, $fresco->status);
        $this->assertNotNull($fresco->sent_at);
        $this->assertNull($fresco->cancelled_at);
    }

    public function test_atualizar_campo_nao_horario_nao_recria_reminders(): void
    {
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);

        // PATCH só de observações — não deve mexer em lembretes.
        $this->patchJson("/api/agendamentos/{$ag->id}", ['observacoes' => 'Cliente vai atrasar 5min'])->assertOk();

        $total = app(CurrentTenant::class)->run($this->tenant, fn () => AppointmentReminder::count());
        $this->assertSame(0, $total);
    }

    public function test_reagendar_duas_vezes_nao_duplica(): void
    {
        $ag = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $this->reminder($this->tenant, $ag, $this->schedFor($this->tenant, $ag->id), ReminderStatus::Scheduled);

        // Remarca para 17:00 duas vezes.
        $this->remarcar($this->tenant, $ag->id, 17 * 60);
        AppointmentRescheduled::dispatch($this->tenant->id, $ag->id);

        $ativos = app(CurrentTenant::class)->run($this->tenant, fn () => AppointmentReminder::where('agendamento_id', $ag->id)
            ->where('status', ReminderStatus::Scheduled->value)->count());
        $this->assertSame(1, $ativos);
    }

    public function test_tenant_a_nunca_altera_reminder_de_b(): void
    {
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b', ['timezone' => self::TZ]);
        $agB = $this->agendamento($tenantB, '2030-03-10', 14 * 60);
        $rB = $this->reminder($tenantB, $agB, $this->schedFor($tenantB, $agB->id), ReminderStatus::Scheduled);

        // Reagenda um agendamento de A.
        $agA = $this->agendamento($this->tenant, '2030-03-10', 14 * 60);
        $this->reminder($this->tenant, $agA, $this->schedFor($this->tenant, $agA->id), ReminderStatus::Scheduled);
        $this->remarcar($this->tenant, $agA->id, 17 * 60);

        // O lembrete de B fica intacto.
        $this->assertSame(ReminderStatus::Scheduled, $this->fresh($tenantB, $rB->id)->status);
    }
}

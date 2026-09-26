<?php

namespace Tests\Feature;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Jobs\ProcessAppointmentReminder;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Fase D.2 — Scheduler de lembretes. Materializa appointment_reminders (idempotente
 * via UNIQUE), reivindica atomicamente e despacha um Job por lembrete. Não envia.
 */
class AppointmentReminderSchedulerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-08-16 12:00:00', 'UTC'));
        Queue::fake();
    }

    private function agendamento(Tenant $tenant, string $data, int $inicioMin, array $overrides = []): Agendamento
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($data, $inicioMin, $overrides) {
            $cliente = Cliente::factory()->create();

            return Agendamento::factory()->create(array_merge([
                'cliente_id' => $cliente->id,
                'data' => $data,
                'inicio_min' => $inicioMin,
                'status' => 'agendado',
            ], $overrides));
        });
    }

    private function reminders(Tenant $tenant): \Illuminate\Support\Collection
    {
        return app(CurrentTenant::class)->run($tenant, fn () => AppointmentReminder::all());
    }

    public function test_lembrete_devido_materializa_e_despacha(): void
    {
        $this->tenant->update(['timezone' => 'America/Sao_Paulo']);
        $ag = $this->agendamento($this->tenant, '2026-08-16', 14 * 60); // hoje 14:00 SP (now 09:00)

        $this->artisan('whatsapp:send-reminders')->assertSuccessful();

        $reminder = $this->reminders($this->tenant)->firstWhere('agendamento_id', $ag->id);
        $this->assertNotNull($reminder);
        $this->assertSame(ReminderStatus::Dispatched, $reminder->status);
        $this->assertSame(ReminderType::Reminder24h, $reminder->type);

        Queue::assertPushed(ProcessAppointmentReminder::class, fn ($job) => $job->tenantId === $this->tenant->id
            && $job->reminderId === $reminder->id);
    }

    public function test_lembrete_futuro_nao_materializa(): void
    {
        $this->tenant->update(['timezone' => 'America/Sao_Paulo']);
        $this->agendamento($this->tenant, '2026-08-19', 10 * 60); // daqui a 3 dias

        $this->artisan('whatsapp:send-reminders')->assertSuccessful();

        $this->assertCount(0, $this->reminders($this->tenant));
        Queue::assertNotPushed(ProcessAppointmentReminder::class);
    }

    public function test_scheduler_duas_vezes_nao_duplica(): void
    {
        $this->tenant->update(['timezone' => 'America/Sao_Paulo']);
        $ag = $this->agendamento($this->tenant, '2026-08-16', 14 * 60);

        $this->artisan('whatsapp:send-reminders')->assertSuccessful();
        $this->artisan('whatsapp:send-reminders')->assertSuccessful();

        $this->assertCount(1, $this->reminders($this->tenant)->where('agendamento_id', $ag->id));
        Queue::assertPushed(ProcessAppointmentReminder::class, 1);
    }

    public function test_dois_schedulers_concorrentes_nao_duplicam(): void
    {
        // O claim() atômico garante que só um "processo" reivindica a mesma linha.
        $ag = $this->agendamento($this->tenant, '2030-01-01', 600);
        $reminder = app(CurrentTenant::class)->run($this->tenant, fn () => AppointmentReminder::create([
            'agendamento_id' => $ag->id, 'type' => ReminderType::Reminder24h->value,
            'scheduled_for' => now()->subHour(), 'status' => ReminderStatus::Scheduled->value,
        ]));

        [$primeiro, $segundo] = app(CurrentTenant::class)->run($this->tenant, function () use ($reminder) {
            $a = AppointmentReminder::find($reminder->id)->claim();
            $b = AppointmentReminder::find($reminder->id)->claim();

            return [$a, $b];
        });

        $this->assertTrue($primeiro);
        $this->assertFalse($segundo);
    }

    public function test_tenant_a_nao_dispara_de_b(): void
    {
        $this->tenant->update(['timezone' => 'America/Sao_Paulo']);
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b', ['timezone' => 'America/Sao_Paulo']);

        $agA = $this->agendamento($this->tenant, '2026-08-16', 14 * 60);
        $agB = $this->agendamento($tenantB, '2026-08-16', 15 * 60);

        $this->artisan('whatsapp:send-reminders')->assertSuccessful();

        $rA = $this->reminders($this->tenant)->firstWhere('agendamento_id', $agA->id);
        $rB = $this->reminders($tenantB)->firstWhere('agendamento_id', $agB->id);

        Queue::assertPushed(ProcessAppointmentReminder::class, fn ($job) => $job->tenantId === $this->tenant->id && $job->reminderId === $rA->id);
        Queue::assertPushed(ProcessAppointmentReminder::class, fn ($job) => $job->tenantId === $tenantB->id && $job->reminderId === $rB->id);
        Queue::assertNotPushed(ProcessAppointmentReminder::class, fn ($job) => $job->tenantId === $this->tenant->id && $job->reminderId === $rB->id);
    }

    public function test_timezone_do_tenant_e_respeitado(): void
    {
        $tenantDue = $this->criarTenant('t-due', 't-due', ['timezone' => 'Asia/Tokyo']);
        $tenantNot = $this->criarTenant('t-not', 't-not', ['timezone' => 'America/Sao_Paulo']);

        $agDue = $this->agendamento($tenantDue, '2026-08-17', 10 * 60); // dentro de 24h em UTC
        $agNot = $this->agendamento($tenantNot, '2026-08-17', 10 * 60); // fora de 24h em UTC

        $this->artisan('whatsapp:send-reminders')->assertSuccessful();

        $this->assertCount(1, $this->reminders($tenantDue));
        $this->assertCount(0, $this->reminders($tenantNot));
        Queue::assertPushed(ProcessAppointmentReminder::class, 1);
    }
}

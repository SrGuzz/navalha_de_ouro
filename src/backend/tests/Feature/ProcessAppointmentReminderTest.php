<?php

namespace Tests\Feature;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Enums\WhatsAppMessageStatus;
use App\Jobs\ProcessAppointmentReminder;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\ReminderSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Fase D.2 — ciclo de vida do lembrete no Worker. Só marca `sent` quando o
 * provider aceita; falha transitória é retentável; definitiva não; já enviado
 * nunca reenvia; e um tenant nunca processa lembrete de outro.
 */
class ProcessAppointmentReminderTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
    }

    private function reminder(Tenant $tenant, ReminderStatus $status = ReminderStatus::Dispatched): AppointmentReminder
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($status) {
            $cliente = Cliente::factory()->create(['telefone' => '11999990000']);
            $ag = Agendamento::factory()->create(['cliente_id' => $cliente->id, 'data' => '2030-01-02', 'inicio_min' => 600]);

            return AppointmentReminder::create([
                'agendamento_id' => $ag->id,
                'type' => ReminderType::Reminder24h->value,
                // scheduled_for coerente com o agendamento (o Job revalida isso).
                'scheduled_for' => ReminderSchedule::scheduledFor($ag, 24 * 60, app(CurrentTenant::class)->timezone()),
                'status' => $status->value,
                'attempts' => 0,
            ]);
        });
    }

    private function estado(Tenant $tenant, string $reminderId): AppointmentReminder
    {
        return app(CurrentTenant::class)->run($tenant, fn () => AppointmentReminder::find($reminderId));
    }

    public function test_sucesso_marca_sent(): void
    {
        Http::fake(['*' => Http::response(['messages' => [['id' => 'wamid.1']]], 200)]);
        $reminder = $this->reminder($this->tenant);

        (new ProcessAppointmentReminder($this->tenant->id, $reminder->id))->handle();

        $fresco = $this->estado($this->tenant, $reminder->id);
        $this->assertSame(ReminderStatus::Sent, $fresco->status);
        $this->assertNotNull($fresco->sent_at);
    }

    public function test_falha_definitiva_nao_marca_sent(): void
    {
        Http::fake(['*' => Http::response(['error' => ['code' => 132001, 'message' => 'template não existe']], 400)]);
        $reminder = $this->reminder($this->tenant);

        (new ProcessAppointmentReminder($this->tenant->id, $reminder->id))->handle();

        $fresco = $this->estado($this->tenant, $reminder->id);
        $this->assertSame(ReminderStatus::Failed, $fresco->status);
        $this->assertNull($fresco->sent_at);
    }

    public function test_falha_transitoria_pode_ser_retentada(): void
    {
        Http::fake(['*' => Http::response(['error' => ['code' => 131056, 'message' => 'rate limit']], 429)]);
        $reminder = $this->reminder($this->tenant);

        try {
            (new ProcessAppointmentReminder($this->tenant->id, $reminder->id))->handle();
            $this->fail('Esperava exceção para acionar o retry da fila.');
        } catch (\RuntimeException) {
            // Esperado: a fila reprocessa.
        }

        $this->assertSame(ReminderStatus::Retryable, $this->estado($this->tenant, $reminder->id)->status);
    }

    public function test_retry_bem_sucedido_nao_duplica_mensagem(): void
    {
        $n = 0;
        Http::fake(function () use (&$n) {
            $n++;

            return $n === 1
                ? Http::response(['error' => ['code' => 131056, 'message' => 'rate']], 429)
                : Http::response(['messages' => [['id' => 'wamid.ok']]], 200);
        });
        $reminder = $this->reminder($this->tenant);
        $job = new ProcessAppointmentReminder($this->tenant->id, $reminder->id);

        try {
            $job->handle();
        } catch (\RuntimeException) {
            // 1ª tentativa transitória.
        }
        $job->handle(); // retry bem-sucedido

        $this->assertSame(ReminderStatus::Sent, $this->estado($this->tenant, $reminder->id)->status);

        $enviadas = app(CurrentTenant::class)->run($this->tenant, fn () => WhatsAppMessage::where('status', WhatsAppMessageStatus::Sent)->count());
        $this->assertSame(1, $enviadas);
    }

    public function test_reminder_sent_nunca_reenvia(): void
    {
        Http::fake();
        $reminder = $this->reminder($this->tenant, ReminderStatus::Sent);

        (new ProcessAppointmentReminder($this->tenant->id, $reminder->id))->handle();

        Http::assertNothingSent();
        $this->assertSame(ReminderStatus::Sent, $this->estado($this->tenant, $reminder->id)->status);
        $criadas = app(CurrentTenant::class)->run($this->tenant, fn () => WhatsAppMessage::count());
        $this->assertSame(0, $criadas);
    }

    public function test_tenant_a_nunca_processa_reminder_de_b(): void
    {
        Http::fake();
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $reminderB = $this->reminder($tenantB);

        // Job com tenant A, mas id do lembrete de B: não pode alcançá-lo.
        (new ProcessAppointmentReminder($this->tenant->id, $reminderB->id))->handle();

        Http::assertNothingSent();
        $this->assertSame(ReminderStatus::Dispatched, $this->estado($tenantB, $reminderB->id)->status);
    }
}

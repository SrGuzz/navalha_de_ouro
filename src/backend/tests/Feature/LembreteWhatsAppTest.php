<?php

namespace Tests\Feature;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Enums\WhatsAppTemplate;
use App\Events\AppointmentCancelled;
use App\Events\AppointmentRescheduled;
use App\Events\PaymentCreated;
use App\Events\TenantProvisioned;
use App\Jobs\ProcessAppointmentReminder;
use App\Jobs\SendAppointmentWhatsApp;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Servico;
use App\Support\WhatsApp\ReminderSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * WhatsApp do cliente: uma mensagem por horário (o lembrete, na antecedência
 * escolhida pela barbearia) e o aviso de cancelamento só quando a barbearia
 * cancela. Não há mais mensagem de confirmação ao marcar.
 */
class LembreteWhatsAppTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant->update(['timezone' => 'America/Sao_Paulo']);
        $this->travelTo(Carbon::parse('2026-08-16 09:00', 'America/Sao_Paulo'));
        Barbeiro::create([
            'id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#C9A227', 'especialidades' => 'Corte',
            'horario' => 'Seg–Sáb', 'ativo' => true, 'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);
        Servico::create(['id' => 's1', 'nome' => 'Corte', 'duracao_min' => 45, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        Cliente::create([
            'id' => 'c1', 'nome' => 'Thiago Prado', 'telefone' => '(11) 90000-0000',
            'cliente_desde' => '2023-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    private function agendamento(string $data, int $inicioMin, string $status = 'agendado'): Agendamento
    {
        return Agendamento::create([
            'cliente_id' => 'c1', 'cliente_nome' => 'Thiago Prado', 'barbeiro_id' => 'b1', 'servico_id' => 's1',
            'servico_nome' => 'Corte', 'data' => $data, 'inicio_min' => $inicioMin, 'duracao_min' => 45, 'status' => $status,
        ]);
    }

    public function test_a_barbearia_escolhe_a_antecedencia_do_lembrete(): void
    {
        $this->atuarComoDono();
        $this->getJson('/api/configuracoes/agendamento')->assertOk()->assertJsonPath('reminderLeadMinutes', 1440);

        $this->patchJson('/api/configuracoes/agendamento', ['reminderLeadMinutes' => 120])
            ->assertOk()->assertJsonPath('reminderLeadMinutes', 120);
        $this->patchJson('/api/configuracoes/agendamento', ['reminderLeadMinutes' => 7])
            ->assertUnprocessable()->assertJsonValidationErrorFor('reminderLeadMinutes');

        $this->assertSame(120, ReminderSchedule::antecedenciaMin($this->tenant->fresh()));
    }

    public function test_lembrete_sai_na_antecedencia_da_barbearia(): void
    {
        Queue::fake();
        $this->tenant->update(['lembrete_antecedencia_min' => 120]);
        $longe = $this->agendamento('2026-08-16', 14 * 60); // 14h: 5h de distância, fora das 2h
        $perto = $this->agendamento('2026-08-16', 10 * 60 + 30); // 10h30: dentro das 2h

        $this->artisan('whatsapp:send-reminders')->assertSuccessful();

        $lembretes = AppointmentReminder::all()->keyBy('agendamento_id');
        $this->assertArrayNotHasKey($longe->id, $lembretes->all());
        $this->assertTrue($lembretes[$perto->id]->scheduled_for->equalTo(Carbon::parse('2026-08-16 08:30', 'America/Sao_Paulo')));
        Queue::assertPushed(ProcessAppointmentReminder::class, 1);
    }

    public function test_horario_cancelado_nao_recebe_o_lembrete(): void
    {
        $ag = $this->agendamento('2026-08-16', 14 * 60, 'cancelado');
        $lembrete = AppointmentReminder::create([
            'agendamento_id' => $ag->id, 'type' => ReminderType::Reminder24h->value,
            'scheduled_for' => ReminderSchedule::scheduledFor($ag, 1440, 'America/Sao_Paulo'),
            'status' => ReminderStatus::Dispatched->value, 'attempts' => 0,
        ]);

        (new ProcessAppointmentReminder($this->tenant->id, $lembrete->id))->handle();

        $this->assertSame(ReminderStatus::Cancelled, $lembrete->fresh()->status);
    }

    public function test_marcar_horario_nao_manda_confirmacao_no_whatsapp(): void
    {
        Queue::fake();
        $this->atuarComo('recepcao');

        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Thiago Prado', 'servicoId' => 's1', 'servicoNome' => 'Corte',
            'barbeiroId' => 'b1', 'data' => '2026-08-18', 'inicioMin' => 600, 'duracaoMin' => 45, 'status' => 'agendado',
        ])->assertCreated();

        Queue::assertNotPushed(SendAppointmentWhatsApp::class);
    }

    public function test_aviso_de_cancelamento_so_quando_a_barbearia_cancela(): void
    {
        Queue::fake();
        $peloCliente = $this->agendamento('2026-08-18', 600);
        $pelaBarbearia = $this->agendamento('2026-08-19', 600);

        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->patchJson("/api/agendamentos/{$peloCliente->id}", ['status' => 'cancelado'])->assertOk();
        Queue::assertNotPushed(SendAppointmentWhatsApp::class);

        $this->atuarComo('recepcao');
        $this->patchJson("/api/agendamentos/{$pelaBarbearia->id}", ['status' => 'cancelado'])->assertOk();
        Queue::assertPushed(SendAppointmentWhatsApp::class, fn ($job) => $job->template === WhatsAppTemplate::AppointmentCancelled
            && $job->agendamentoId === $pelaBarbearia->id);
        Queue::assertPushed(SendAppointmentWhatsApp::class, 1);
    }

    public function test_cada_listener_de_mensagem_roda_uma_vez_so(): void
    {
        // Registrar à mão uma classe de app/Listeners (que já entra pela
        // descoberta automática) fazia a mensagem sair duas vezes.
        foreach ([AppointmentCancelled::class, PaymentCreated::class, AppointmentRescheduled::class, TenantProvisioned::class] as $evento) {
            $this->assertCount(1, Event::getListeners($evento), $evento);
        }
    }

    public function test_aviso_de_cancelamento_sai_uma_vez_so(): void
    {
        $this->atuarComo('recepcao');
        $ag = $this->agendamento('2026-08-19', 600);
        $enviados = 0;
        Http::fake(function () use (&$enviados) {
            $enviados++;

            return Http::response(['messages' => [['id' => 'wamid.'.$enviados]]]);
        });
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PN');
        config()->set('whatsapp.platform.access_token', 'TOKEN');

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();
        (new SendAppointmentWhatsApp($this->tenant->id, $ag->id, WhatsAppTemplate::AppointmentCancelled))->handle();

        $this->assertSame(1, $enviados);
    }
}

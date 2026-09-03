<?php

namespace Tests\Feature;

use App\Enums\WhatsAppTemplate;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A confirmação de agendamento pode ser disparada em dois momentos (criação do
 * agendamento e confirmação do pagamento PIX). O cliente NÃO pode receber a
 * mesma confirmação duas vezes: o envio é idempotente por agendamento.
 */
class WhatsAppConfirmationDedupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        // id único por envio (como a Meta faz) — senão a UNIQUE de
        // provider_message_id mascara o bug em vez de deixar o 2º envio acontecer.
        Http::fake(fn () => Http::response(['messages' => [['id' => 'wamid.'.uniqid('', true)]]], 200));
    }

    private function agendamento(): Agendamento
    {
        return app(CurrentTenant::class)->run($this->tenant, function () {
            $cliente = Cliente::factory()->create(['telefone' => '11988887777']);

            return Agendamento::factory()->create(['cliente_id' => $cliente->id]);
        });
    }

    public function test_confirmacao_nao_e_enviada_em_duplicidade(): void
    {
        $ag = $this->agendamento();

        // Criação + confirmação de pagamento disparam a confirmação duas vezes.
        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $ag);
        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $ag);

        // Só UMA mensagem sai para o provider e só UMA fica registrada.
        Http::assertSentCount(1);
        app(CurrentTenant::class)->run($this->tenant, function () use ($ag) {
            $this->assertSame(
                1,
                WhatsAppMessage::where('agendamento_id', $ag->id)
                    ->where('template_name', WhatsAppTemplate::AppointmentConfirmation->value)
                    ->count(),
            );
        });
    }

    public function test_cancelamento_nao_e_enviado_em_duplicidade(): void
    {
        $ag = $this->agendamento();

        // PATCHs concorrentes de cancelamento poderiam disparar o evento duas
        // vezes — a mensagem de cancelamento, ainda assim, sai só uma vez.
        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentCancelled, $ag);
        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentCancelled, $ag);

        Http::assertSentCount(1);
        app(CurrentTenant::class)->run($this->tenant, function () use ($ag) {
            $this->assertSame(
                1,
                WhatsAppMessage::where('agendamento_id', $ag->id)
                    ->where('template_name', WhatsAppTemplate::AppointmentCancelled->value)
                    ->count(),
            );
        });
    }

    public function test_dedup_nao_bloqueia_lembrete_do_mesmo_agendamento(): void
    {
        $ag = $this->agendamento();

        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $ag);
        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentReminder, $ag);

        // Confirmação + lembrete são templates distintos: ambos saem.
        Http::assertSentCount(2);
    }
}

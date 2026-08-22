<?php

namespace Tests\Feature;

use App\Enums\WhatsAppMessageStatus;
use App\Enums\WhatsAppTemplate;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use App\Support\WhatsApp\WhatsAppNotConfiguredException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Fase D.1 — configuração de produção: sem credenciais obrigatórias, produção
 * falha explicitamente (erro operacional); fora dela vira no-op registrado.
 * Nenhum valor fictício, nenhum fallback silencioso.
 */
class WhatsAppConfigurationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Conta central AUSENTE de propósito.
        config()->set('whatsapp.platform.phone_number_id', null);
        config()->set('whatsapp.platform.access_token', null);
    }

    private function agendamentoComCliente(): Agendamento
    {
        return app(CurrentTenant::class)->run($this->tenant, function () {
            $cliente = Cliente::factory()->create(['telefone' => '11999998888']);

            return Agendamento::factory()->create(['cliente_id' => $cliente->id]);
        });
    }

    public function test_producao_sem_credenciais_falha_explicitamente(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        $ag = $this->agendamentoComCliente();

        $this->expectException(WhatsAppNotConfiguredException::class);

        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $ag);
    }

    public function test_fora_de_producao_e_noop_registrado(): void
    {
        $ag = $this->agendamentoComCliente();

        $msg = WhatsAppManager::for($this->tenant)
            ->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $ag);

        $this->assertSame(WhatsAppMessageStatus::Failed, $msg->status);
        $this->assertSame('not_configured', $msg->error_code);
    }

    public function test_webhook_sem_app_secret_e_rejeitado(): void
    {
        config()->set('whatsapp.app_secret', null);

        $payload = ['entry' => []];
        $this->postJson('/api/webhooks/whatsapp', $payload, [
            'X-Hub-Signature-256' => 'sha256=qualquercoisa',
        ])->assertForbidden();
    }
}

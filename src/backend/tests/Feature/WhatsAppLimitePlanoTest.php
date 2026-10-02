<?php

namespace Tests\Feature;

use App\Enums\WhatsAppMessageStatus;
use App\Enums\WhatsAppMode;
use App\Enums\WhatsAppTemplate;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Limite mensal de WhatsApp do plano SaaS (conta central da plataforma). */
class WhatsAppLimitePlanoTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        Http::fake(fn () => Http::response(['messages' => [['id' => 'wamid.'.uniqid('', true)]]], 200));
    }

    private int $seq = 0;

    private function agendamento(): Agendamento
    {
        $telefone = '119888'.str_pad((string) ++$this->seq, 5, '0', STR_PAD_LEFT);

        return app(CurrentTenant::class)->run($this->tenant, function () use ($telefone) {
            $cliente = Cliente::factory()->create(['telefone' => $telefone]);

            return Agendamento::factory()->create(['cliente_id' => $cliente->id]);
        });
    }

    private function confirmar(): ?WhatsAppMessage
    {
        return WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $this->agendamento());
    }

    public function test_bloqueia_ao_atingir_o_limite_do_plano(): void
    {
        $this->planoSaas(['max_whatsapp_messages' => 2]);

        $this->assertSame(WhatsAppMessageStatus::Sent, $this->confirmar()->status);
        $this->assertSame(WhatsAppMessageStatus::Sent, $this->confirmar()->status);
        $terceira = $this->confirmar();

        $this->assertSame(WhatsAppMessageStatus::Failed, $terceira->status);
        $this->assertSame(WhatsAppManager::ERRO_LIMITE, $terceira->error_code);
        Http::assertSentCount(2); // a 3ª nem chega à Meta
    }

    public function test_falhas_e_bloqueios_nao_consomem_a_cota(): void
    {
        $this->planoSaas(['max_whatsapp_messages' => 1]);
        app(CurrentTenant::class)->run($this->tenant, fn () => WhatsAppMessage::create([
            'provider' => 'meta', 'account_type' => 'platform', 'direction' => 'outbound',
            'template_name' => 'appointment_confirmation', 'message_type' => 'template',
            'recipient' => '5511988887777', 'status' => WhatsAppMessageStatus::Failed, 'error_code' => '500',
        ]));

        $this->assertSame(WhatsAppMessageStatus::Sent, $this->confirmar()->status);
    }

    public function test_codigo_de_verificacao_nunca_e_bloqueado(): void
    {
        $this->planoSaas(['max_whatsapp_messages' => 0]);

        $otp = WhatsAppManager::for($this->tenant)->sendPhoneVerification('11988887777', '123456');

        $this->assertSame(WhatsAppMessageStatus::Sent, $otp->status);
        $this->assertSame(WhatsAppManager::ERRO_LIMITE, $this->confirmar()->error_code);
    }

    public function test_numero_proprio_da_barbearia_nao_e_limitado(): void
    {
        $this->planoSaas(['max_whatsapp_messages' => 0, 'allow_custom_whatsapp' => true]);
        $this->tenant->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        app(CurrentTenant::class)->run($this->tenant, fn () => WhatsAppAccount::create([
            'provider' => 'meta', 'phone_number_id' => 'PN_PROPRIO', 'access_token' => 'TOKEN_PROPRIO', 'status' => 'active',
        ]));

        $this->assertSame(WhatsAppMessageStatus::Sent, $this->confirmar()->status);
    }

    public function test_plano_ilimitado_ou_sem_plano_nao_bloqueia(): void
    {
        $this->assertSame(WhatsAppMessageStatus::Sent, $this->confirmar()->status); // sem plano
        $this->planoSaas(['max_whatsapp_messages' => null]);
        $this->assertSame(WhatsAppMessageStatus::Sent, $this->confirmar()->status);
    }

    public function test_dono_e_avisado_no_painel_quando_atinge(): void
    {
        $this->planoSaas(['max_whatsapp_messages' => 1]);
        $this->atuarComoDono();
        $this->getJson('/api/notificacoes')->assertOk()->assertJsonMissing(['tipo' => 'whatsapp']);

        $this->confirmar();

        $this->getJson('/api/notificacoes')->assertOk()
            ->assertJsonFragment(['tipo' => 'whatsapp', 'nivel' => 'perigo', 'link' => '/admin/configuracoes']);
        $this->getJson('/api/configuracoes/whatsapp')->assertOk()
            ->assertJsonPath('usage.used', 1)->assertJsonPath('usage.limit', 1);
    }
}

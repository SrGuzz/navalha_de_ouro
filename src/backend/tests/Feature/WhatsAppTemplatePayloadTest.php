<?php

namespace Tests\Feature;

use App\Enums\WhatsAppTemplate;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Fase D.1 — os payloads enviados ao provider são montados por uma camada
 * central, com nome de template do enum, idioma configurável e ordem de
 * parâmetros DETERMINÍSTICA.
 */
class WhatsAppTemplatePayloadTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        Http::fake(['*' => Http::response(['messages' => [['id' => 'wamid.X']]], 200)]);

        $this->tenant->update(['nome' => 'Barbearia Teste']);
    }

    public function test_payload_de_agendamento_tem_ordem_deterministica(): void
    {
        $ag = app(CurrentTenant::class)->run($this->tenant, function () {
            $cliente = Cliente::factory()->create(['nome' => 'João Silva', 'telefone' => '11988887777']);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id,
                'servico_nome' => 'Barba',
                'data' => '2030-03-04',
                'inicio_min' => 540, // 09:00
            ]);
        });

        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $ag);

        Http::assertSent(function ($req) {
            $body = $req->data();
            $params = array_map(fn ($p) => $p['text'], data_get($body, 'template.components.0.parameters'));

            return data_get($body, 'template.name') === 'appointment_confirmation'
                && data_get($body, 'template.language.code') === config('whatsapp.language')
                && data_get($body, 'to') === '5511988887777'
                && $params === ['Barbearia Teste', 'João', 'Barba', '04/03', '9h'];
        });
    }

    public function test_payload_de_verificacao_tem_um_parametro(): void
    {
        WhatsAppManager::for($this->tenant)->sendPhoneVerification('11988887777', '123456');

        Http::assertSent(function ($req) {
            $body = $req->data();
            $params = array_map(fn ($p) => $p['text'], data_get($body, 'template.components.0.parameters'));

            return data_get($body, 'template.name') === 'phone_verification'
                && data_get($body, 'template.language.code') === config('whatsapp.language')
                && $params === ['123456'];
        });
    }
}

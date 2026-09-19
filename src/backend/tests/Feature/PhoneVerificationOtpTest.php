<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\PhoneVerification;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase D.1 — fluxo real de OTP (verificação de telefone) via conta central.
 * Código nunca em texto puro (só hash); validade curta; limites de tentativas e
 * reenvios; invalidação após uso; respostas genéricas (anti-enumeração).
 */
class PhoneVerificationOtpTest extends TestCase
{
    use RefreshDatabase;

    private const PHONE = '11999998888';

    protected function setUp(): void
    {
        parent::setUp();
        // Estes testes exercitam o fluxo de OTP por WhatsApp — fixam esse provider
        // (o padrão da app é 'firebase').
        config()->set('phone_verification.provider', 'whatsapp');
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        $this->fakeMetaSuccess();
    }

    private function fakeMetaSuccess(): void
    {
        $i = 0;
        Http::fake(function () use (&$i) {
            return Http::response(['messages' => [['id' => 'wamid.'.(++$i)]]], 200);
        });
    }

    /** Extrai o código do último template enviado ao provider (não é exposto na API). */
    private function codigoEnviado(): string
    {
        $ultima = collect(Http::recorded())->last();

        return (string) data_get($ultima[0]->data(), 'template.components.0.parameters.0.text');
    }

    public function test_config_expoe_provider_e_canal_ativos(): void
    {
        $this->getJson('/api/phone-verification/config')
            ->assertOk()
            ->assertExactJson(['provider' => 'whatsapp', 'channel' => 'whatsapp']);
    }

    public function test_sucesso_marca_telefone_verificado(): void
    {
        $cliente = app(CurrentTenant::class)->run($this->tenant, fn () => Cliente::factory()->create(['telefone' => self::PHONE]));
        Sanctum::actingAs($cliente, [], 'sanctum');

        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();
        $codigo = $this->codigoEnviado();

        $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => $codigo])
            ->assertOk()->assertJson(['verified' => true]);

        $this->assertNotNull($cliente->refresh()->telefone_verificado_em);
    }

    public function test_nao_marca_cliente_autenticado_ao_confirmar_outro_numero(): void
    {
        $cliente = app(CurrentTenant::class)->run(
            $this->tenant,
            fn () => Cliente::factory()->create(['telefone' => self::PHONE]),
        );
        Sanctum::actingAs($cliente, [], 'sanctum');
        $outroTelefone = '11988887777';

        $this->postJson('/api/phone-verification/send', ['phone' => $outroTelefone])->assertOk();
        $codigo = $this->codigoEnviado();

        $this->postJson('/api/phone-verification/verify', ['phone' => $outroTelefone, 'code' => $codigo])
            ->assertOk()
            ->assertJson(['verified' => true]);

        $this->assertNull($cliente->refresh()->telefone_verificado_em);
    }

    public function test_codigo_incorreto_e_rejeitado(): void
    {
        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();

        $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => '000000'])
            ->assertStatus(422);

        $otp = app(CurrentTenant::class)->run($this->tenant, fn () => PhoneVerification::where('phone', '55'.self::PHONE)->first());
        $this->assertNull($otp->verified_at);
    }

    public function test_codigo_expirado_e_rejeitado(): void
    {
        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();
        $codigo = $this->codigoEnviado();

        // Passa da validade (ttl 10min).
        $this->travel(11)->minutes();

        $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => $codigo])
            ->assertStatus(422);
    }

    public function test_codigo_nao_pode_ser_reutilizado(): void
    {
        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();
        $codigo = $this->codigoEnviado();

        $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => $codigo])->assertOk();
        // Segundo uso do mesmo código deve falhar (invalidado após uso).
        $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => $codigo])
            ->assertStatus(422);
    }

    public function test_excesso_de_tentativas_bloqueia(): void
    {
        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();
        $codigo = $this->codigoEnviado();

        // 5 tentativas erradas esgotam o limite.
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => '000000'])
                ->assertStatus(422);
        }

        // Mesmo com o código correto, agora está bloqueado.
        $this->postJson('/api/phone-verification/verify', ['phone' => self::PHONE, 'code' => $codigo])
            ->assertStatus(422);
    }

    public function test_excesso_de_reenvios_bloqueia(): void
    {
        // 1º envio + 3 reenvios (com cooldown vencido entre eles) → OK.
        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();
        for ($i = 0; $i < 3; $i++) {
            $this->travel(61)->seconds();
            $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertOk();
        }

        // 4º reenvio ultrapassa max_resends → 429.
        $this->travel(61)->seconds();
        $this->postJson('/api/phone-verification/send', ['phone' => self::PHONE])->assertStatus(429);
    }
}

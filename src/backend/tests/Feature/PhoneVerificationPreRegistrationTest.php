<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\PhoneVerification;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\OtpService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\Feature\Concerns\ConfirmaEmailCliente;
use Tests\TestCase;

/**
 * Fase D.2 — OTP no PRÉ-CADASTRO: verificar o telefone antes de existir o
 * Customer, carregando a verificação para dentro do cadastro por um token de uso
 * único, vinculado ao telefone (não se confia em "verified=true" do frontend).
 */
class PhoneVerificationPreRegistrationTest extends TestCase
{
    use ConfirmaEmailCliente;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Fluxo de pré-cadastro via OTP por WhatsApp — fixa esse provider
        // (o padrão da app é 'firebase').
        config()->set('phone_verification.provider', 'whatsapp');
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        $i = 0;
        Http::fake(function () use (&$i) {
            return Http::response(['messages' => [['id' => 'wamid.'.(++$i)]]], 200);
        });
    }

    private function codigoEnviado(): string
    {
        $ultima = collect(Http::recorded())->last();

        return (string) data_get($ultima[0]->data(), 'template.components.0.parameters.0.text');
    }

    /** send + verify pelos endpoints; devolve o token de verificação. */
    private function verificar(string $phone): string
    {
        $this->postJson('/api/phone-verification/send', ['phone' => $phone])->assertOk();
        $codigo = $this->codigoEnviado();

        return $this->postJson('/api/phone-verification/verify', ['phone' => $phone, 'code' => $codigo])
            ->assertOk()->json('verificationToken');
    }

    private function payloadCadastro(array $overrides = []): array
    {
        $payload = array_merge([
            'nome' => 'Novo Cliente',
            'email' => 'novo@exemplo.com',
            'telefone' => '(11) 98888-7777',
            'cpf' => '111.444.777-35', // CPF válido
            'password' => 'segredo123',
        ], $overrides);
        $payload['emailVerificationToken'] ??= $this->tokenEmailCliente($payload['email']);

        return $payload;
    }

    public function test_pre_cadastro_verifica_e_conclui(): void
    {
        $token = $this->verificar('11988887777');

        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'verificationToken' => $token,
        ]))->assertCreated();

        $this->assertDatabaseHas('clientes', ['email' => 'novo@exemplo.com']);
        $cliente = Cliente::withoutGlobalScopes()->where('email', 'novo@exemplo.com')->first();
        $this->assertNotNull($cliente->telefone_verificado_em);

        $v = app(CurrentTenant::class)->run($this->tenant, fn () => PhoneVerification::where('phone', '5511988887777')->first());
        $this->assertNotNull($v->consumed_at);
    }

    public function test_nao_permite_trocar_telefone_apos_verificar(): void
    {
        // Verifica ...7777, mas tenta cadastrar ...2222 com o mesmo token.
        $token = $this->verificar('11988887777');

        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'telefone' => '(11) 90000-2222',
            'verificationToken' => $token,
        ]))->assertStatus(422)->assertJsonValidationErrorFor('verificationToken');

        $this->assertDatabaseMissing('clientes', ['email' => 'novo@exemplo.com']);
    }

    public function test_token_de_uso_unico_sem_replay(): void
    {
        app(OtpService::class)->request($this->tenant, '11955554444');
        $codigo = $this->codigoEnviado();
        $resultado = app(OtpService::class)->verify($this->tenant, '11955554444', $codigo);

        $this->assertTrue($resultado->ok);
        $this->assertTrue(app(OtpService::class)->consume($this->tenant, '11955554444', $resultado->token));
        // Segundo consumo do mesmo token deve falhar (uso único / anti-replay).
        $this->assertFalse(app(OtpService::class)->consume($this->tenant, '11955554444', $resultado->token));
    }

    public function test_registrar_sem_token_e_rejeitado(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro())
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('verificationToken');

        $this->assertDatabaseMissing('clientes', ['email' => 'novo@exemplo.com']);
    }

    public function test_registrar_com_token_invalido_falha(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'verificationToken' => 'token-que-nao-existe',
        ]))->assertStatus(422)->assertJsonValidationErrorFor('verificationToken');

        $this->assertDatabaseMissing('clientes', ['email' => 'novo@exemplo.com']);
    }
}

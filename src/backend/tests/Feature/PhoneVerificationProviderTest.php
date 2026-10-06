<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Support\PhoneVerification\FirebasePhoneVerification;
use App\Support\PhoneVerification\PhoneVerificationManager;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use App\Support\PhoneVerification\WhatsAppPhoneVerification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use OpenSSLAsymmetricKey;
use Tests\Feature\Concerns\ConfirmaEmailCliente;
use Tests\TestCase;

/**
 * Abstração de verificação de telefone (Strategy/Provider):
 *  - o provider é escolhido em UM lugar, por config('phone_verification.provider');
 *  - o Firebase valida o ID token no BACKEND (assinatura, aud, iss, validade,
 *    provedor e telefone) — nunca confia no frontend — e emite o mesmo token de
 *    uso único que o cadastro consome, sem qualquer if de provider fora daqui.
 *
 * O fluxo específico do WhatsApp (código expirado/incorreto, limite de tentativas
 * e reenvios) é coberto por PhoneVerificationOtpTest, com o provider fixado.
 */
class PhoneVerificationProviderTest extends TestCase
{
    use ConfirmaEmailCliente;
    use RefreshDatabase;

    private const KID = 'test-key-1';

    private const PROJECT = 'demo-proj';

    private const CERTS_URL = 'https://certs.test/securetoken';

    // ----- Seleção do provider -----------------------------------------------

    public function test_firebase_e_o_provider_padrao(): void
    {
        $this->assertSame('firebase', config('phone_verification.provider'));
        $provider = app(PhoneVerificationProvider::class);
        $this->assertInstanceOf(FirebasePhoneVerification::class, $provider);
        $this->assertSame('sms', $provider->canal());
    }

    public function test_whatsapp_selecionavel_apenas_pela_config(): void
    {
        config()->set('phone_verification.provider', 'whatsapp');
        $provider = app(PhoneVerificationProvider::class);
        $this->assertInstanceOf(WhatsAppPhoneVerification::class, $provider);
        $this->assertSame('whatsapp', $provider->canal());
    }

    public function test_provider_desconhecido_e_rejeitado(): void
    {
        config()->set('phone_verification.provider', 'telepatia');
        $this->expectException(\InvalidArgumentException::class);
        app(PhoneVerificationManager::class)->provider();
    }

    // ----- Firebase: caminho feliz e validação no backend --------------------

    public function test_firebase_verifica_e_conclui_cadastro(): void
    {
        $chaves = $this->configurarFirebase();

        $token = $this->postJson('/api/phone-verification/verify', [
            'phone' => '11988887777',
            'idToken' => $this->idToken($chaves['private'], ['phone_number' => '+5511988887777']),
        ])->assertOk()->assertJson(['verified' => true])->json('verificationToken');

        $this->assertNotEmpty($token);

        // O mesmo token de uso único conclui o cadastro (regra inalterada).
        $this->postJson('/api/auth/cliente/registrar', [
            'nome' => 'Novo Cliente',
            'email' => 'novo@exemplo.com',
            'telefone' => '(11) 98888-7777',
            'cpf' => '111.444.777-35',
            'password' => 'segredo123',
            'verificationToken' => $token,
            'emailVerificationToken' => $this->tokenEmailCliente('novo@exemplo.com'),
        ])->assertCreated();

        $cliente = Cliente::withoutGlobalScopes()->where('email', 'novo@exemplo.com')->first();
        $this->assertNotNull($cliente->telefone_verificado_em);
    }

    public function test_firebase_rejeita_id_token_de_telefone_diferente(): void
    {
        $chaves = $this->configurarFirebase();

        // Token válido para ...7777, mas o usuário afirma ...1234 → rejeitado.
        $this->postJson('/api/phone-verification/verify', [
            'phone' => '11912341234',
            'idToken' => $this->idToken($chaves['private'], ['phone_number' => '+5511988887777']),
        ])->assertStatus(422);
    }

    public function test_firebase_rejeita_assinatura_invalida(): void
    {
        $chaves = $this->configurarFirebase();
        $idToken = $this->idToken($chaves['private'], ['phone_number' => '+5511988887777']);

        // Adultera a assinatura (último segmento).
        $adulterado = substr($idToken, 0, -4).'AAAA';

        $this->postJson('/api/phone-verification/verify', [
            'phone' => '11988887777',
            'idToken' => $adulterado,
        ])->assertStatus(422);
    }

    public function test_firebase_rejeita_audiencia_de_outro_projeto(): void
    {
        $chaves = $this->configurarFirebase();

        $this->postJson('/api/phone-verification/verify', [
            'phone' => '11988887777',
            'idToken' => $this->idToken($chaves['private'], [
                'aud' => 'outro-projeto',
                'phone_number' => '+5511988887777',
            ]),
        ])->assertStatus(422);
    }

    public function test_firebase_rejeita_id_token_expirado(): void
    {
        $chaves = $this->configurarFirebase();

        $this->postJson('/api/phone-verification/verify', [
            'phone' => '11988887777',
            'idToken' => $this->idToken($chaves['private'], [
                'iat' => time() - 7200,
                'exp' => time() - 3600,
                'phone_number' => '+5511988887777',
            ]),
        ])->assertStatus(422);
    }

    public function test_firebase_rejeita_auth_time_ausente_ou_no_futuro(): void
    {
        $chaves = $this->configurarFirebase();

        $this->postJson('/api/phone-verification/verify', [
            'phone' => '11988887777',
            'idToken' => $this->idToken($chaves['private'], [
                'auth_time' => time() + 3600,
                'phone_number' => '+5511988887777',
            ]),
        ])->assertStatus(422);
    }

    public function test_firebase_rejeita_provedor_que_nao_e_phone(): void
    {
        $chaves = $this->configurarFirebase();

        $this->postJson('/api/phone-verification/verify', [
            'phone' => '11988887777',
            'idToken' => $this->idToken($chaves['private'], [
                'firebase' => ['sign_in_provider' => 'password'],
                'phone_number' => '+5511988887777',
            ]),
        ])->assertStatus(422);
    }

    public function test_firebase_verificacao_nao_pode_ser_reutilizada(): void
    {
        $chaves = $this->configurarFirebase();
        $provider = app(PhoneVerificationProvider::class);

        $resultado = $provider->confirmar($this->tenant, '11988887777', [
            'idToken' => $this->idToken($chaves['private'], ['phone_number' => '+5511988887777']),
        ]);
        $this->assertTrue($resultado->ok);

        $this->assertTrue($provider->consumir($this->tenant, '11988887777', $resultado->token));
        // Segundo consumo do mesmo token deve falhar (uso único / anti-replay).
        $this->assertFalse($provider->consumir($this->tenant, '11988887777', $resultado->token));
    }

    // ----- Telefone válido/inválido e rótulo dinâmico do canal ---------------

    public function test_send_do_firebase_anuncia_o_canal_sms(): void
    {
        $this->configurarFirebase();

        // Telefone válido: no Firebase o /send é no-op no backend (o SMS sai pelo
        // SDK), mas a resposta genérica anuncia o canal correto (SMS).
        $this->postJson('/api/phone-verification/send', ['phone' => '11988887777'])
            ->assertOk()
            ->assertJson(['message' => 'Se o número for válido, enviaremos um código por SMS.']);
    }

    public function test_telefone_invalido_nao_vaza_e_nao_verifica(): void
    {
        $this->configurarFirebase();

        // Número mal-formado é barrado já na validação (BrazilianPhone), sem
        // chegar ao provider nem revelar qualquer estado.
        $this->postJson('/api/phone-verification/send', ['phone' => '11000000000'])
            ->assertStatus(422);

        // /verify com telefone inválido → 422 genérico (não verifica nada).
        $this->postJson('/api/phone-verification/verify', ['phone' => '11000000000', 'idToken' => 'x.y.z'])
            ->assertStatus(422);
    }

    // ----- Helpers -----------------------------------------------------------

    /**
     * Configura o provider Firebase e um par de chaves de teste, publicando a
     * chave pública no endpoint (mockado) de certificados do Google.
     *
     * @return array{private: OpenSSLAsymmetricKey, public: string}
     */
    private function configurarFirebase(): array
    {
        config()->set('phone_verification.provider', 'firebase');
        config()->set('phone_verification.firebase.project_id', self::PROJECT);
        config()->set('phone_verification.firebase.certs_url', self::CERTS_URL);

        $chaves = $this->gerarParDeChaves();
        Http::fake([self::CERTS_URL => Http::response([self::KID => $chaves['public']])]);

        return $chaves;
    }

    /**
     * Monta um ID token (JWT RS256) com claims padrão do Firebase, sobrepondo o
     * que for passado. Assina com a chave privada de teste.
     *
     * @param  array<string, mixed>  $overrides
     */
    private function idToken(OpenSSLAsymmetricKey $private, array $overrides = []): string
    {
        $payload = array_merge([
            'aud' => self::PROJECT,
            'iss' => 'https://securetoken.google.com/'.self::PROJECT,
            'sub' => 'firebase-uid-123',
            'iat' => time() - 5,
            'auth_time' => time() - 5,
            'exp' => time() + 3600,
            'firebase' => ['sign_in_provider' => 'phone'],
        ], $overrides);

        $b64 = fn (string $d): string => rtrim(strtr(base64_encode($d), '+/', '-_'), '=');
        $cabecalho = $b64((string) json_encode(['alg' => 'RS256', 'typ' => 'JWT', 'kid' => self::KID]));
        $corpo = $b64((string) json_encode($payload));

        openssl_sign($cabecalho.'.'.$corpo, $assinatura, $private, OPENSSL_ALGO_SHA256);

        return $cabecalho.'.'.$corpo.'.'.$b64($assinatura);
    }

    /**
     * Gera um par RSA efêmero. Tenta sem config (Linux/CI) e, se falhar, usa o
     * openssl.cnf mínimo do fixture (necessário em alguns ambientes Windows).
     *
     * @return array{private: OpenSSLAsymmetricKey, public: string}
     */
    private function gerarParDeChaves(): array
    {
        foreach ([null, __DIR__.'/../Fixtures/openssl.cnf'] as $cnf) {
            $opcoes = ['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA];
            if ($cnf !== null) {
                $opcoes['config'] = $cnf;
            }

            $recurso = @openssl_pkey_new($opcoes);
            if ($recurso instanceof OpenSSLAsymmetricKey) {
                $detalhes = openssl_pkey_get_details($recurso);

                return ['private' => $recurso, 'public' => (string) $detalhes['key']];
            }
        }

        $this->markTestSkipped('OpenSSL não pôde gerar um par de chaves neste ambiente.');
    }
}

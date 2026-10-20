<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Concerns\ConfirmaEmailCliente;
use Tests\TestCase;

class ClienteAuthTest extends TestCase
{
    use ConfirmaEmailCliente;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->mock(PhoneVerificationProvider::class)
            ->shouldReceive('consumir')
            ->andReturnUsing(fn ($tenant, $phone, $token) => $token === 'verification-token');
    }

    private function criarCliente(): Cliente
    {
        return Cliente::create([
            'id' => 'c1', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Thiago Prado',
            'telefone' => '(11) 98712-4432', 'email' => 'thiago.prado@gmail.com',
            'password' => 'senha1234', // cast 'hashed' cuida do hash
            'cliente_desde' => '2023-03-12', 'visitas' => 5, 'faltas' => 0,
            'fidelidade_selos' => 7, 'creditos' => 55,
        ]);
    }

    public function test_login_por_email(): void
    {
        $this->criarCliente();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'thiago.prado@gmail.com', 'password' => 'senha1234',
        ])
            ->assertOk()
            ->assertJsonStructure(['token', 'cliente' => ['id', 'nome']])
            ->assertJsonPath('cliente.id', 'c1');
    }

    public function test_login_por_email_ignora_maiusculas(): void
    {
        $this->criarCliente();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'Thiago.Prado@GMAIL.com', 'password' => 'senha1234',
        ])->assertOk()->assertJsonPath('cliente.id', 'c1');
    }

    public function test_login_por_telefone_formatado(): void
    {
        $this->criarCliente();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => '(11) 98712-4432', 'password' => 'senha1234',
        ])->assertOk()->assertJsonPath('cliente.id', 'c1');
    }

    public function test_login_por_telefone_somente_digitos(): void
    {
        $this->criarCliente();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => '11987124432', 'password' => 'senha1234',
        ])->assertOk()->assertJsonPath('cliente.id', 'c1');
    }

    public function test_recusa_senha_errada(): void
    {
        $this->criarCliente();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'thiago.prado@gmail.com', 'password' => 'errada',
        ])->assertStatus(422)->assertJsonValidationErrorFor('identificador');
    }

    public function test_recusa_identificador_inexistente(): void
    {
        $this->criarCliente();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'ninguem@exemplo.com', 'password' => 'senha1234',
        ])->assertStatus(422)->assertJsonValidationErrorFor('identificador');
    }

    public function test_me_retorna_o_cliente_autenticado(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->getJson('/api/auth/cliente/me')
            ->assertOk()
            ->assertJsonPath('id', 'c1')
            ->assertJsonMissing(['password']);
    }

    public function test_login_emite_token_utilizavel_no_me(): void
    {
        $this->criarCliente();

        $token = $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'thiago.prado@gmail.com', 'password' => 'senha1234',
        ])->json('token');

        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/auth/cliente/me')
            ->assertOk()
            ->assertJsonPath('id', 'c1');
    }

    private function payloadCadastro(array $overrides = []): array
    {
        $payload = array_merge([
            'nome' => 'Novo Cliente',
            'email' => 'novo@exemplo.com',
            'telefone' => '(11) 90000-1234',
            'cpf' => '111.444.777-35', // CPF válido
            'password' => 'segredo123',
            'verificationToken' => 'verification-token',
        ], $overrides);
        $payload['emailVerificationToken'] ??= $this->tokenEmailCliente($payload['email']);

        return $payload;
    }

    #[DataProvider('valoresTelefoneNaoStrings')]
    public function test_registrar_rejeita_telefone_que_nao_pode_ser_normalizado(mixed $telefone): void
    {
        $payload = $this->payloadCadastro(['telefone' => $telefone]);
        $response = $this->postJson('/api/auth/cliente/registrar', $payload);

        $this->assertDatabaseCount('clientes', 0);
        $response->assertStatus(422)->assertJsonValidationErrorFor('telefone');
    }

    public static function valoresTelefoneNaoStrings(): array
    {
        return [
            'array' => [['valor' => '(11) 90000-0000']],
            'objeto' => [(object) ['valor' => '(11) 90000-0000']],
            'null' => [null],
            'string invalida' => ['(10) 1234-5678'],
        ];
    }

    public function test_registrar_cria_conta_e_ja_loga(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro())
            ->assertCreated()
            ->assertJsonStructure(['token', 'cliente' => ['id', 'nome']])
            ->assertJsonPath('cliente.nome', 'Novo Cliente');

        // CPF é guardado só com os dígitos (sem máscara).
        $this->assertDatabaseHas('clientes', ['email' => 'novo@exemplo.com', 'cpf' => '11144477735']);
        $this->assertNotNull(Cliente::withoutGlobalScopes()->where('email', 'novo@exemplo.com')->first()->telefone_verificado_em);
    }

    public function test_registrar_exige_cpf(): void
    {
        $payload = $this->payloadCadastro();
        unset($payload['cpf']);

        $this->postJson('/api/auth/cliente/registrar', $payload)
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('cpf');
    }

    public function test_registrar_recusa_cpf_invalido(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro(['cpf' => '111.111.111-11']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('cpf');
    }

    public function test_cliente_cadastrado_consegue_logar_depois(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro())->assertCreated();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'novo@exemplo.com', 'password' => 'segredo123',
        ])->assertOk();
    }

    public function test_registrar_recusa_email_duplicado(): void
    {
        $this->criarCliente(); // já usa thiago.prado@gmail.com

        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'email' => 'thiago.prado@gmail.com', 'telefone' => '(11) 90000-9999',
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('email');
    }

    public function test_registrar_recusa_telefone_duplicado(): void
    {
        $this->criarCliente(); // telefone (11) 98712-4432

        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'email' => 'outro@exemplo.com', 'telefone' => '(11) 98712-4432',
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('telefone');
    }

    public function test_registrar_recusa_telefone_brasileiro_invalido(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'telefone' => '(10) 1234-5678',
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('telefone');

        $this->assertDatabaseMissing('clientes', ['email' => 'novo@exemplo.com']);
    }

    public function test_registrar_normaliza_telefone_antes_de_salvar(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro([
            'telefone' => '+55 31 98324-5405',
        ]))->assertCreated();

        $this->assertDatabaseHas('clientes', [
            'email' => 'novo@exemplo.com',
            'telefone' => '(31) 98324-5405',
        ]);
    }

    public function test_registrar_exige_senha_de_ao_menos_8_caracteres(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->payloadCadastro(['password' => 'curta']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('password');
    }

    public function test_atualizar_perfil_do_proprio_cliente(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Thiago Prado Silva',
            'email' => 'thiago.prado@gmail.com',
            'telefone' => '(11) 90000-7777',
            'verificationToken' => 'verification-token',
        ])
            ->assertOk()
            ->assertJsonPath('nome', 'Thiago Prado Silva')
            ->assertJsonPath('telefone', '(11) 90000-7777');

        $this->assertDatabaseHas('clientes', ['id' => 'c1', 'nome' => 'Thiago Prado Silva']);
    }

    public function test_atualizar_perfil_exige_autenticacao(): void
    {
        $this->patchJson('/api/auth/cliente/me', ['nome' => 'Sem Login', 'email' => 'x@y.com'])
            ->assertUnauthorized();
    }

    public function test_atualizar_perfil_exige_verificacao_ao_trocar_telefone(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Thiago Prado',
            'email' => 'thiago.prado@gmail.com',
            'telefone' => '(11) 90000-7777',
        ])->assertStatus(422)->assertJsonValidationErrorFor('verificationToken');

        $this->assertDatabaseHas('clientes', ['id' => 'c1', 'telefone' => '(11) 98712-4432']);
    }

    public function test_cliente_nao_burla_verificacao_pela_rota_generica(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->patchJson('/api/clientes/c1', ['telefone' => '(11) 90000-7777'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('telefone');

        $this->assertDatabaseHas('clientes', ['id' => 'c1', 'telefone' => '(11) 98712-4432']);
    }

    public function test_atualizar_perfil_recusa_telefone_invalido(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Thiago Prado',
            'email' => 'thiago.prado@gmail.com',
            'telefone' => '12345',
        ])->assertStatus(422)->assertJsonValidationErrorFor('telefone');
    }

    public function test_definir_senha_pelo_perfil_permite_login(): void
    {
        // Conta sem senha (como as criadas via Google).
        $cliente = Cliente::create([
            'id' => 'cg', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Google User',
            'email' => 'google.user@gmail.com', 'cliente_desde' => '2026-08-15',
            'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
        Sanctum::actingAs($cliente, ['*']);

        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Google User', 'email' => 'google.user@gmail.com', 'password' => 'novasenha123',
        ])->assertOk();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'google.user@gmail.com', 'password' => 'novasenha123',
        ])->assertOk();
    }

    public function test_trocar_senha_exige_a_senha_atual_correta(): void
    {
        $cliente = $this->criarCliente(); // já tem senha 'senha1234'
        Sanctum::actingAs($cliente, ['*']);

        // Sem a senha atual (ou errada) → recusa.
        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Thiago Prado', 'email' => 'thiago.prado@gmail.com',
            'password' => 'novasenha123', 'senhaAtual' => 'errada',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('senhaAtual');

        // A senha não mudou.
        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'thiago.prado@gmail.com', 'password' => 'senha1234',
        ])->assertOk();
    }

    public function test_trocar_senha_com_a_senha_atual_correta(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Thiago Prado', 'email' => 'thiago.prado@gmail.com',
            'password' => 'novasenha123', 'senhaAtual' => 'senha1234',
        ])->assertOk();

        $this->postJson('/api/auth/cliente/login', [
            'identificador' => 'thiago.prado@gmail.com', 'password' => 'novasenha123',
        ])->assertOk();
    }

    public function test_perfil_expoe_se_ja_tem_senha(): void
    {
        $cliente = $this->criarCliente();
        Sanctum::actingAs($cliente, ['*']);

        $this->getJson('/api/auth/cliente/me')
            ->assertOk()
            ->assertJsonPath('temSenha', true)
            ->assertJsonPath('telefoneVerificado', false);
    }

    public function test_atualizar_perfil_recusa_email_de_outro_cliente(): void
    {
        $this->criarCliente(); // c1 usa thiago.prado@gmail.com
        $outro = Cliente::create([
            'id' => 'c2', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Outro Cliente',
            'email' => 'outro@gmail.com', 'telefone' => '(11) 91111-2222', 'password' => 'senha1234',
            'cliente_desde' => '2024-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
        Sanctum::actingAs($outro, ['*']);

        $this->patchJson('/api/auth/cliente/me', [
            'nome' => 'Outro Cliente', 'email' => 'thiago.prado@gmail.com',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('email');
    }
}

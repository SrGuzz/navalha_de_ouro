<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class LoginIdentifierTiposTest extends TestCase
{
    use RefreshDatabase;

    public function test_tipos_nao_string_nas_rotas_de_autenticacao_nao_geram_500_com_throttle_ativo(): void
    {
        $identificadores = [
            'array' => ['nested' => 'value'],
            'objeto' => (object) ['nested' => 'value'],
            'lista aninhada' => [['nested', ['value']]],
        ];

        $ultimaResposta = null;

        foreach ($identificadores as $tipo => $identificador) {
            $requisicoes = [
                '/api/auth/cliente/login' => [
                    'identificador' => $identificador,
                    'password' => 'senha-invalida',
                ],
                '/api/auth/cliente/registrar' => [
                    'nome' => 'Cliente Teste',
                    'email' => $identificador,
                    'telefone' => '11988887777',
                    'cpf' => '11144477735',
                    'password' => 'SenhaSegura123!',
                    'verificationToken' => 'token-invalido',
                    'emailVerificationToken' => 'token-invalido',
                ],
                '/api/auth/cliente/password/forgot' => [
                    'email' => $identificador,
                ],
            ];

            foreach ($requisicoes as $rota => $payload) {
                $ultimaResposta = $this->postJson($rota, $payload);

                $this->assertContains(
                    $ultimaResposta->status(),
                    [422, 429],
                    "O tipo {$tipo} em {$rota} deve resultar em 422 ou 429."
                );
            }
        }

        $this->assertSame(429, $ultimaResposta?->status(), 'O throttle real deve limitar os identificadores inválidos repetidos.');
    }
}

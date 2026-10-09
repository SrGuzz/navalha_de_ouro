<?php

namespace Tests\Feature;

use App\Models\Cliente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Sanctum;
use RuntimeException;
use Tests\TestCase;

/**
 * Erros da API chegam em português, sem texto padrão do framework e sem nomes
 * internos (classe/model). Mensagens próprias continuam passando.
 */
class MensagensErroApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_validacao_padrao_em_portugues_com_resumo_traduzido(): void
    {
        $this->atuarComoDono();

        $r = $this->patchJson('/api/configuracoes/agendamento', ['slotMinutes' => 'abc', 'maxAdvanceDays' => 0])->assertStatus(422);

        $this->assertSame('O campo antecedência máxima precisa ser pelo menos 1. (e mais 2 erros)', $r->json('message'));
        $this->assertContains('O campo intervalo entre horários precisa ser um número inteiro.', $r->json('errors.slotMinutes'));
    }

    public function test_registro_inexistente_nao_expoe_o_model(): void
    {
        $this->atuarComoDono();

        $r = $this->getJson('/api/clientes/nao-existe')->assertNotFound();

        $this->assertSame('Não encontramos o que você procurou. Ele pode ter sido removido.', $r->json('message'));
        $this->assertStringNotContainsString('App\\Models', $r->getContent());
    }

    public function test_sessao_expirada_e_sem_permissao(): void
    {
        $this->getJson('/api/clientes')->assertUnauthorized()
            ->assertJsonPath('message', 'Sua sessão expirou. Entre novamente.');

        Sanctum::actingAs(Cliente::factory()->create(['creditos' => 0]), ['*']);
        // Mensagem própria do middleware continua.
        $this->getJson('/api/clientes')->assertForbidden()
            ->assertJsonPath('message', 'Acesso restrito à equipe da barbearia.');
    }

    public function test_erro_inesperado_sem_detalhe_tecnico(): void
    {
        config()->set('app.debug', false);
        Route::middleware('api')->get('/api/teste-erro-inesperado', fn () => throw new RuntimeException('SQLSTATE senha=segredo'));

        $r = $this->getJson('/api/teste-erro-inesperado')->assertStatus(500);

        $this->assertSame('Algo deu errado do nosso lado. Tente de novo em instantes.', $r->json('message'));
        $this->assertStringNotContainsString('segredo', $r->getContent());
    }

    public function test_excesso_de_tentativas_diz_quanto_esperar(): void
    {
        Route::middleware(['api', 'throttle:1,1'])->get('/api/teste-limite', fn () => ['ok' => true]);

        $this->getJson('/api/teste-limite')->assertOk();
        $r = $this->getJson('/api/teste-limite')->assertStatus(429);

        $this->assertMatchesRegularExpression('/^Muitas tentativas em pouco tempo\. Aguarde \d+ segundos e tente de novo\.$/u', $r->json('message'));
    }
}

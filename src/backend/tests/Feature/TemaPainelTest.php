<?php

namespace Tests\Feature;

use App\Models\Cliente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Modo do painel (escuro, claro ou automático): preferência de cada pessoa da
 * equipe, guardada no servidor para valer em qualquer aparelho. Não depende do
 * tema do site nem do plano.
 */
class TemaPainelTest extends TestCase
{
    use RefreshDatabase;

    public function test_cada_pessoa_escolhe_o_modo_do_proprio_painel(): void
    {
        $gerente = $this->atuarComo('gerente');
        $this->getJson('/api/auth/me')->assertOk()->assertJsonPath('temaPainel', 'escuro');

        $this->patchJson('/api/auth/me/preferencias', ['temaPainel' => 'claro'])->assertOk()
            ->assertJsonPath('temaPainel', 'claro')->assertJsonPath('id', $gerente->id);
        $this->getJson('/api/auth/me')->assertJsonPath('temaPainel', 'claro');

        // Outra pessoa da equipe continua no padrão.
        $this->atuarComoDono();
        $this->getJson('/api/auth/me')->assertJsonPath('temaPainel', 'escuro');
        $this->patchJson('/api/auth/me/preferencias', ['temaPainel' => 'automatico'])->assertOk()->assertJsonPath('temaPainel', 'automatico');
        $this->assertSame('claro', $gerente->fresh()->tema_painel);
    }

    public function test_valida_o_modo_e_so_vale_para_a_equipe(): void
    {
        $this->atuarComoDono();
        $this->patchJson('/api/auth/me/preferencias', ['temaPainel' => 'neon'])->assertStatus(422)
            ->assertJsonPath('errors.temaPainel.0', 'Escolha entre escuro, claro ou automático.');

        Sanctum::actingAs(Cliente::factory()->create(), ['*']);
        $this->patchJson('/api/auth/me/preferencias', ['temaPainel' => 'claro'])->assertForbidden();
    }

    public function test_sem_login_nao_salva(): void
    {
        $this->patchJson('/api/auth/me/preferencias', ['temaPainel' => 'claro'])->assertUnauthorized();
    }
}

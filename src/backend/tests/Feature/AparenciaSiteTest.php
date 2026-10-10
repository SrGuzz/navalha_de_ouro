<?php

namespace Tests\Feature;

use App\Models\Cliente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Tema e cor de destaque do site: recurso do plano Pro; sem ele, o site usa o
 * visual padrão e a escolha fica guardada.
 */
class AparenciaSiteTest extends TestCase
{
    use RefreshDatabase;

    public function test_dono_com_o_recurso_escolhe_tema_e_cor_e_o_site_usa(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();

        $this->getJson('/api/configuracoes/aparencia')->assertOk()
            ->assertJson(['tema' => 'escuro', 'corDestaque' => null, 'permitido' => true]);

        $this->patchJson('/api/configuracoes/aparencia', ['tema' => 'claro', 'corDestaque' => '#1E6FD9'])->assertOk()
            ->assertJson(['tema' => 'claro', 'corDestaque' => '#1e6fd9']);
        $this->assertDatabaseHas('tenant_audit_logs', ['action' => 'site_appearance_changed']);

        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('aparencia', ['tema' => 'claro', 'corDestaque' => '#1e6fd9']);

        // Voltar ao dourado padrão.
        $this->patchJson('/api/configuracoes/aparencia', ['corDestaque' => null])->assertOk()->assertJsonPath('corDestaque', null);
    }

    public function test_valida_tema_e_formato_da_cor(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();

        $this->patchJson('/api/configuracoes/aparencia', ['tema' => 'neon'])->assertStatus(422)->assertJsonValidationErrorFor('tema');
        $this->patchJson('/api/configuracoes/aparencia', ['corDestaque' => 'azul'])->assertStatus(422)
            ->assertJsonPath('errors.corDestaque.0', 'Informe a cor no formato #RRGGBB.');
    }

    public function test_sem_o_recurso_no_plano_nao_salva_e_o_site_fica_no_padrao(): void
    {
        $plano = $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $this->patchJson('/api/configuracoes/aparencia', ['tema' => 'automatico', 'corDestaque' => '#7a2bd6'])->assertOk();

        // Rebaixou: o site volta ao padrão, mas a escolha continua guardada.
        $plano->update(['features' => []]);
        $this->getJson('/api/barbearia')->assertJsonPath('aparencia', ['tema' => 'escuro', 'corDestaque' => null]);
        $this->getJson('/api/configuracoes/aparencia')->assertJson(['tema' => 'automatico', 'corDestaque' => '#7a2bd6', 'permitido' => false]);
        $this->patchJson('/api/configuracoes/aparencia', ['tema' => 'claro'])->assertStatus(422)->assertJsonValidationErrorFor('tema');
    }

    public function test_so_o_dono_configura(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComo('gerente');
        $this->patchJson('/api/configuracoes/aparencia', ['tema' => 'claro'])->assertForbidden();

        Sanctum::actingAs(Cliente::factory()->create(), ['*']);
        $this->getJson('/api/configuracoes/aparencia')->assertForbidden();
    }
}

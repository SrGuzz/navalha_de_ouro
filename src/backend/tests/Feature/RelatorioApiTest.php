<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * `/api/relatorios` só diz o que o plano libera. Os números de cada aba têm a
 * própria rota (RelatoriosPainelTest e RelatoriosClientesTest).
 */
class RelatorioApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    public function test_exige_periodo(): void
    {
        $this->getJson('/api/relatorios')
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('de');
    }

    public function test_com_relatorios_avancados_nada_fica_bloqueado(): void
    {
        $this->planoSaas(['features' => ['advanced_reports']]);

        $this->getJson('/api/relatorios?de=2026-09-01&ate=2026-09-30')->assertOk()
            ->assertExactJson(['periodo' => ['de' => '2026-09-01', 'ate' => '2026-09-30'], 'avancado' => true, 'bloqueados' => []]);
    }

    public function test_so_dono_e_gerente_veem_relatorios(): void
    {
        $this->atuarComo('barbeiro');

        $this->getJson('/api/relatorios?de=2026-09-01&ate=2026-09-30')->assertForbidden();
        $this->getJson('/api/relatorios/faturamento/resumo?de=2026-09-01&ate=2026-09-30')->assertForbidden();
    }
}

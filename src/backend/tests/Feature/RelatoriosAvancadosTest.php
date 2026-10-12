<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Relatórios avançados: Clientes, Assinaturas e Produtos dependem do plano. */
class RelatoriosAvancadosTest extends TestCase
{
    use RefreshDatabase;

    private const PERIODO = '?de=2026-09-01&ate=2026-09-30';

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    public function test_sem_o_recurso_so_os_basicos_abrem(): void
    {
        $this->planoSaas(['features' => []]);

        $this->getJson('/api/relatorios'.self::PERIODO)->assertOk()
            ->assertJsonPath('avancado', false)
            ->assertJsonPath('bloqueados', ['clientes', 'assinaturas', 'produtos']);

        foreach (['faturamento/resumo', 'ocupacao/taxa', 'comissoes/profissional'] as $basico) {
            $this->getJson("/api/relatorios/{$basico}".self::PERIODO)->assertOk();
        }
        foreach (['clientes/panorama', 'assinaturas/recorrente', 'produtos/vendas'] as $avancado) {
            $this->getJson("/api/relatorios/{$avancado}".self::PERIODO)->assertForbidden();
        }
    }

    public function test_barbearia_sem_plano_nao_tem_relatorios_avancados(): void
    {
        $this->getJson('/api/relatorios'.self::PERIODO)->assertOk()->assertJsonPath('avancado', false);
        $this->getJson('/api/relatorios/produtos/estoque'.self::PERIODO)->assertForbidden();
    }
}

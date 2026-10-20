<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\TenantAuditLog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Créditos do cliente: só dono e gerente ajustam (adicionar/remover), com
 * motivo, sem saldo negativo e com registro na auditoria. A edição solta pela
 * rota genérica da ficha não muda mais o saldo.
 */
class CreditosClienteTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    protected function setUp(): void
    {
        parent::setUp();
        $this->cliente = $this->garantirCliente('c1', ['creditos' => 20]);
    }

    private function ajustar(string $operacao, float|string $valor, string $motivo = 'Cortesia pelo atraso')
    {
        return $this->postJson("/api/clientes/{$this->cliente->id}/creditos", compact('operacao', 'valor', 'motivo'));
    }

    public function test_dono_e_gerente_adicionam_e_removem_com_auditoria(): void
    {
        $dono = $this->atuarComoDono();
        $this->ajustar('adicionar', 30)->assertOk()->assertJsonPath('creditos', 50);

        $this->travel(1)->minutes();
        $this->atuarComo('gerente');
        $this->ajustar('remover', '12.5', 'Lançado por engano')->assertOk()->assertJsonPath('creditos', 37.5);

        $this->assertSame(37.5, (float) $this->cliente->fresh()->creditos);
        $logs = TenantAuditLog::where('action', 'client_credit_adjusted')->orderBy('created_at')->get();
        $this->assertCount(2, $logs);
        $this->assertSame(['operacao' => 'adicionar', 'valor' => 30, 'antes' => 20, 'depois' => 50, 'motivo' => 'Cortesia pelo atraso'], $logs[0]->metadata);
        $this->assertSame((string) $dono->id, (string) $logs[0]->actor_user_id);

        $this->getJson("/api/clientes/{$this->cliente->id}/creditos")->assertOk()
            ->assertJsonCount(2)
            ->assertJsonPath('0.motivo', 'Lançado por engano')
            ->assertJsonPath('0.saldo', 37.5);
    }

    public function test_saldo_nunca_fica_negativo(): void
    {
        $this->atuarComoDono();

        $this->ajustar('remover', 20.01)->assertUnprocessable()->assertJsonValidationErrorFor('valor');
        $this->ajustar('remover', 20)->assertOk()->assertJsonPath('creditos', 0);
        $this->assertSame(1, TenantAuditLog::where('action', 'client_credit_adjusted')->count());
    }

    public function test_valida_operacao_valor_e_motivo(): void
    {
        $this->atuarComoDono();

        $this->ajustar('dobrar', 10)->assertUnprocessable()->assertJsonValidationErrorFor('operacao');
        $this->ajustar('adicionar', 0)->assertUnprocessable()->assertJsonValidationErrorFor('valor');
        $this->ajustar('adicionar', 10, '')->assertUnprocessable()->assertJsonValidationErrorFor('motivo');
        $this->assertSame(20.0, (float) $this->cliente->fresh()->creditos);
    }

    public function test_barbeiro_recepcao_e_cliente_nao_ajustam(): void
    {
        foreach (['barbeiro', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->ajustar('adicionar', 10)->assertForbidden();
            $this->getJson("/api/clientes/{$this->cliente->id}/creditos")->assertForbidden();
        }

        Sanctum::actingAs($this->cliente, ['*']);
        $this->ajustar('adicionar', 10)->assertForbidden();

        $this->assertSame(20.0, (float) $this->cliente->fresh()->creditos);
    }

    public function test_rota_generica_da_ficha_nao_altera_o_saldo(): void
    {
        $this->atuarComo('recepcao');
        $this->patchJson("/api/clientes/{$this->cliente->id}", ['nome' => 'Ana Souza', 'creditos' => 999])->assertOk();

        $this->assertSame('Ana Souza', $this->cliente->fresh()->nome);
        $this->assertSame(20.0, (float) $this->cliente->fresh()->creditos);
    }
}

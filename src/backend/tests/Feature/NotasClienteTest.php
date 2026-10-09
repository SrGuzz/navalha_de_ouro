<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\TenantAuditLog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Notas internas e preferências da ficha do cliente: a equipe edita e apaga;
 * o próprio cliente não vê nem altera (nem créditos, selos e plano).
 */
class NotasClienteTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    protected function setUp(): void
    {
        parent::setUp();
        $this->cliente = Cliente::create([
            'id' => 'c1', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Thiago Prado',
            'telefone' => '(11) 98712-4432', 'email' => 'thiago@example.com', 'password' => 'senha1234',
            'cliente_desde' => '2023-03-12', 'visitas' => 5, 'faltas' => 2,
            'fidelidade_selos' => 3, 'creditos' => 10,
            'observacoes' => 'Só agendar com sinal.', 'preferencias' => ['maquina' => 'Pente 2'],
        ]);
    }

    public function test_equipe_edita_notas_e_preferencias_com_autor_e_auditoria(): void
    {
        $dono = $this->atuarComoDono();

        $this->patchJson('/api/clientes/c1', [
            'observacoes' => '  Prefere o fim da tarde. Alergia a pós-barba com álcool.  ',
            'preferencias' => ['maquina' => 'Pente 1', 'estilo' => 'Degradê', 'barba' => ''],
        ])->assertOk()
            ->assertJsonPath('observacoes', 'Prefere o fim da tarde. Alergia a pós-barba com álcool.')
            ->assertJsonPath('observacoesAtualizadasPor', $dono->name)
            ->assertJsonPath('preferencias', ['maquina' => 'Pente 1', 'estilo' => 'Degradê']);

        $log = TenantAuditLog::where('action', 'client_notes_updated')->sole();
        $this->assertSame('c1', $log->target_id);
        $this->assertStringNotContainsString('Alergia', json_encode($log->metadata));
    }

    public function test_equipe_apaga_as_notas(): void
    {
        $this->atuarComo('barbeiro');

        $this->patchJson('/api/clientes/c1', ['observacoes' => '', 'preferencias' => null])
            ->assertOk()
            ->assertJsonMissingPath('observacoes')
            ->assertJsonMissingPath('preferencias');

        $this->assertDatabaseHas('clientes', ['id' => 'c1', 'observacoes' => null, 'preferencias' => null]);
    }

    public function test_nota_longa_demais_e_recusada(): void
    {
        $this->atuarComoDono();

        $this->patchJson('/api/clientes/c1', ['observacoes' => str_repeat('a', 2001)])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['observacoes' => 'As notas podem ter até 2.000 caracteres.']);
    }

    public function test_cliente_nao_ve_as_notas_internas(): void
    {
        Sanctum::actingAs($this->cliente, ['*']);

        $this->getJson('/api/clientes/c1')->assertOk()
            ->assertJsonPath('nome', 'Thiago Prado')
            ->assertJsonMissingPath('observacoes')
            ->assertJsonMissingPath('preferencias');
        $this->getJson('/api/auth/cliente/me')->assertOk()->assertJsonMissingPath('observacoes');
    }

    public function test_cliente_nao_altera_notas_creditos_selos_nem_plano(): void
    {
        Sanctum::actingAs($this->cliente, ['*']);

        foreach ([
            ['observacoes' => 'Cliente VIP'],
            ['creditos' => 999],
            ['fidelidadeSelos' => 10],
            ['planoId' => 'p1'],
            ['preferencias' => ['estilo' => 'x']],
        ] as $payload) {
            $this->patchJson('/api/clientes/c1', $payload)->assertForbidden();
        }

        $this->assertDatabaseHas('clientes', [
            'id' => 'c1', 'observacoes' => 'Só agendar com sinal.', 'creditos' => 10, 'fidelidade_selos' => 3, 'plano_id' => null,
        ]);
        // O nome continua editável pelo próprio cliente.
        $this->patchJson('/api/clientes/c1', ['nome' => 'Thiago P. Prado'])->assertOk();
    }
}

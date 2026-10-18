<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\ClienteNota;
use App\Models\TenantAuditLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Notas internas e preferências da ficha do cliente. Cada nota tem autor e
 * pode ser privada (só quem escreveu vê); o próprio cliente não vê nenhuma e
 * não altera notas, preferências, créditos, selos nem plano.
 */
class NotasClienteTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private function barbeiroComAgendamento(): User
    {
        $this->garantirBarbeiro('b-notas');
        $user = $this->atuarComo('barbeiro');
        $user->forceFill(['barbeiro_id' => 'b-notas'])->save();
        Agendamento::create(['cliente_id' => $this->cliente->id, 'barbeiro_id' => 'b-notas',
            'servico_nome' => 'Corte', 'data' => now()->subDay()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido']);

        return $user;
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->cliente = Cliente::create([
            'id' => 'c1', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Thiago Prado',
            'telefone' => '(11) 98712-4432', 'email' => 'thiago@example.com', 'password' => 'senha1234',
            'cliente_desde' => '2023-03-12', 'visitas' => 5, 'faltas' => 2,
            'fidelidade_selos' => 3, 'creditos' => 10, 'preferencias' => ['maquina' => 'Pente 2'],
        ]);
    }

    public function test_varias_notas_com_autor_e_auditoria_sem_o_texto(): void
    {
        $dono = $this->atuarComoDono();

        $this->postJson('/api/clientes/c1/notas', ['texto' => '  Prefere o fim da tarde.  '])
            ->assertCreated()
            ->assertJson(['texto' => 'Prefere o fim da tarde.', 'privada' => false, 'autor' => $dono->name, 'minha' => true, 'podeApagar' => true]);
        $this->travel(1)->minutes();
        $this->postJson('/api/clientes/c1/notas', ['texto' => 'Alergia a pós-barba com álcool.'])->assertCreated();

        // A mais nova primeiro.
        $this->getJson('/api/clientes/c1/notas')->assertOk()->assertJsonCount(2)
            ->assertJsonPath('0.texto', 'Alergia a pós-barba com álcool.')
            ->assertJsonPath('1.texto', 'Prefere o fim da tarde.');

        $log = TenantAuditLog::where('action', 'client_note_created')->latest('id')->first();
        $this->assertSame('c1', $log->target_id);
        $this->assertStringNotContainsString('Alergia', json_encode($log->metadata));
    }

    public function test_nota_privada_so_o_autor_ve(): void
    {
        $barbeiro = $this->barbeiroComAgendamento();
        $this->postJson('/api/clientes/c1/notas', ['texto' => 'Só eu sei: gosta de futebol.', 'privada' => true])->assertCreated();
        $this->postJson('/api/clientes/c1/notas', ['texto' => 'Pede café.'])->assertCreated();

        $this->atuarComo('recepcao');
        $this->getJson('/api/clientes/c1/notas')->assertOk()->assertJsonCount(1)
            ->assertJsonPath('0.texto', 'Pede café.')
            ->assertJsonPath('0.autor', $barbeiro->name)
            ->assertJsonPath('0.minha', false)
            ->assertJsonPath('0.podeApagar', false);

        // Nem o dono vê a privada de outra pessoa.
        $this->atuarComoDono();
        $this->getJson('/api/clientes/c1/notas')->assertOk()->assertJsonCount(1);
    }

    public function test_so_o_autor_edita_e_muda_quem_ve(): void
    {
        $this->barbeiroComAgendamento();
        $id = $this->postJson('/api/clientes/c1/notas', ['texto' => 'Pede café.'])->json('id');

        $this->patchJson("/api/clientes/c1/notas/{$id}", ['texto' => 'Pede café sem açúcar.', 'privada' => true])
            ->assertOk()->assertJson(['texto' => 'Pede café sem açúcar.', 'privada' => true]);

        $this->atuarComoDono();
        $this->patchJson("/api/clientes/c1/notas/{$id}", ['texto' => 'Outra coisa'])->assertForbidden();
        $this->deleteJson("/api/clientes/c1/notas/{$id}")->assertForbidden();
        $this->assertSame('Pede café sem açúcar.', ClienteNota::findOrFail($id)->texto);
    }

    public function test_dono_apaga_nota_que_a_equipe_ve_e_o_autor_apaga_a_sua(): void
    {
        $this->barbeiroComAgendamento();
        $daEquipe = $this->postJson('/api/clientes/c1/notas', ['texto' => 'Nota da equipe'])->json('id');
        $minha = $this->postJson('/api/clientes/c1/notas', ['texto' => 'Minha'])->json('id');
        $this->deleteJson("/api/clientes/c1/notas/{$minha}")->assertNoContent();

        $this->atuarComoDono();
        $this->deleteJson("/api/clientes/c1/notas/{$daEquipe}")->assertNoContent();
        $this->assertSame(0, ClienteNota::count());
    }

    public function test_nota_vazia_ou_longa_demais_e_recusada_e_de_outro_cliente_da_404(): void
    {
        $this->atuarComoDono();

        $this->postJson('/api/clientes/c1/notas', ['texto' => '   '])->assertUnprocessable();
        $this->postJson('/api/clientes/c1/notas', ['texto' => str_repeat('a', 2001)])
            ->assertUnprocessable()->assertJsonValidationErrors(['texto' => 'A nota pode ter até 2.000 caracteres.']);

        $outro = Cliente::create(['id' => 'c2', 'nome' => 'Outro', 'cliente_desde' => '2024-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0]);
        $id = $this->postJson('/api/clientes/c2/notas', ['texto' => 'do c2'])->json('id');
        $this->patchJson("/api/clientes/c1/notas/{$id}", ['texto' => 'x'])->assertNotFound();
        $this->assertSame('c2', $outro->id);
    }

    public function test_nota_unica_antiga_vira_a_primeira_nota_do_cliente(): void
    {
        DB::table('clientes')->where('id', 'c1')->update([
            'observacoes' => 'Só agendar com sinal.', 'observacoes_atualizadas_por' => 'Marcos', 'observacoes_atualizadas_em' => '2026-09-01 10:00:00',
        ]);
        DB::table('clientes_notas')->delete();

        $migracao = require database_path('migrations/2026_10_26_100100_create_clientes_notas_table.php');
        Schema::drop('clientes_notas');
        $migracao->up();

        $nota = ClienteNota::sole();
        $this->assertSame(['Só agendar com sinal.', 'Marcos', false, 'c1'], [$nota->texto, $nota->autor_nome, $nota->privada, $nota->cliente_id]);
    }

    public function test_equipe_edita_e_apaga_preferencias(): void
    {
        $this->barbeiroComAgendamento();

        $this->patchJson('/api/clientes/c1', ['preferencias' => ['maquina' => 'Pente 1', 'estilo' => 'Degradê', 'barba' => '']])
            ->assertOk()->assertJsonPath('preferencias', ['maquina' => 'Pente 1', 'estilo' => 'Degradê']);
        $this->patchJson('/api/clientes/c1', ['preferencias' => null])->assertOk()->assertJsonMissingPath('preferencias');
    }

    public function test_cliente_nao_ve_nem_escreve_notas_internas(): void
    {
        $this->atuarComoDono();
        $this->postJson('/api/clientes/c1/notas', ['texto' => 'Só agendar com sinal.'])->assertCreated();

        Sanctum::actingAs($this->cliente, ['*']);
        $this->getJson('/api/clientes/c1/notas')->assertForbidden();
        $this->postJson('/api/clientes/c1/notas', ['texto' => 'Sou VIP'])->assertForbidden();
        $this->getJson('/api/clientes/c1')->assertOk()
            ->assertJsonPath('nome', 'Thiago Prado')
            ->assertJsonMissingPath('preferencias');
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

        $this->assertDatabaseHas('clientes', ['id' => 'c1', 'creditos' => 10, 'fidelidade_selos' => 3, 'plano_id' => null]);
        // O nome continua editável pelo próprio cliente.
        $this->patchJson('/api/clientes/c1', ['nome' => 'Thiago P. Prado'])->assertOk();
    }
}

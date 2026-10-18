<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AcessoAgendaBarbeiroTest extends TestCase
{
    use RefreshDatabase;

    private Agendamento $meu;

    private Agendamento $alheio;

    private User $barbeiro;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->tenant->update(['horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200])]);
        $this->garantirBarbeiro('b-meu');
        $this->garantirBarbeiro('b-outro');
        $cliente = Cliente::factory()->create();
        // The same client visits both professionals; client access must never
        // imply access to that client's appointments with another professional.
        foreach (['meu' => 'b-meu', 'alheio' => 'b-outro'] as $field => $id) {
            $this->{$field} = Agendamento::create([
                'cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome,
                'barbeiro_id' => $id, 'servico_nome' => 'Corte', 'data' => now()->addDay()->toDateString(),
                'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
                'observacoes' => 'Observação de '.$id,
            ]);
        }
        $this->barbeiro = $this->atuarComo('barbeiro');
        $this->barbeiro->forceFill(['barbeiro_id' => 'b-meu'])->save();
    }

    public function test_barbeiro_ve_somente_agendamentos_dele_mesmo_cliente_visitando_outros(): void
    {
        $this->getJson('/api/agendamentos')->assertOk()->assertJsonCount(1)->assertJsonPath('0.id', $this->meu->id);
    }

    public function test_filtros_forjados_de_profissional_e_cliente_nao_ampliam_agenda(): void
    {
        $this->getJson('/api/agendamentos?barbeiroId=b-outro&clienteId='.$this->alheio->cliente_id)
            ->assertOk()->assertJsonCount(0);
    }

    public function test_barbeiro_sem_vinculo_nao_recebe_agendamentos(): void
    {
        $this->barbeiro->forceFill(['barbeiro_id' => null])->save();
        $this->getJson('/api/agendamentos')->assertOk()->assertJsonCount(0);
    }

    public function test_historico_por_id_de_outro_profissional_e_negado(): void
    {
        $this->getJson('/api/agendamentos/'.$this->alheio->id.'/reagendamentos')->assertForbidden();
    }

    public function test_patch_por_id_de_outro_profissional_e_negado_antes_de_alterar(): void
    {
        $this->patchJson('/api/agendamentos/'.$this->alheio->id, ['observacoes' => 'Alteração proibida'])
            ->assertForbidden();
        $this->assertSame('Observação de b-outro', $this->alheio->fresh()->observacoes);
    }

    public function test_store_na_agenda_de_outro_profissional_e_negado(): void
    {
        $count = Agendamento::count();
        $this->postJson('/api/agendamentos', [
            'barbeiroId' => 'b-outro', 'servicoNome' => 'Corte',
            'data' => now()->addDay()->toDateString(), 'inicioMin' => 720, 'duracaoMin' => 30,
        ])->assertForbidden();
        $this->assertSame($count, Agendamento::count());
    }

    public function test_store_sem_preferencia_nao_pode_escolher_outro_profissional_para_barbeiro(): void
    {
        $this->postJson('/api/agendamentos', [
            'barbeiroId' => 'any', 'servicoNome' => 'Corte',
            'data' => now()->addDay()->toDateString(), 'inicioMin' => 720, 'duracaoMin' => 30,
        ])->assertForbidden();
    }

    public function test_proprio_patch_e_historico_continuam_disponiveis(): void
    {
        $this->getJson('/api/agendamentos/'.$this->meu->id.'/reagendamentos')->assertOk();
        $this->patchJson('/api/agendamentos/'.$this->meu->id, ['observacoes' => 'Preferência atualizada'])
            ->assertOk()->assertJsonPath('id', $this->meu->id);
    }

    public function test_gestao_e_recepcao_preservam_visao_integral(): void
    {
        foreach (['dono', 'gerente', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->getJson('/api/agendamentos')->assertOk()->assertJsonCount(2);
            $this->getJson('/api/agendamentos/'.$this->alheio->id.'/reagendamentos')->assertOk();
        }
    }

    public function test_notificacoes_sem_profissional_nao_expoem_nomes_de_agendamentos(): void
    {
        $this->barbeiro->forceFill(['barbeiro_id' => null])->save();
        $this->getJson('/api/notificacoes')->assertOk()->assertJsonCount(0);
    }

    public function test_notificacoes_do_barbeiro_mostram_apenas_seu_agendamento(): void
    {
        $this->getJson('/api/notificacoes')->assertOk()->assertJsonCount(1)
            ->assertJsonPath('0.id', 'agendamento:'.$this->meu->id);
    }

    public function test_notificacoes_respeitam_papel_integral_mesmo_com_barber_role_e_vinculo(): void
    {
        Role::findOrCreate('gerente', 'web');
        $this->barbeiro->assignRole('gerente');
        $response = $this->getJson('/api/notificacoes')->assertOk();
        $appointments = array_filter($response->json(), fn ($note) => $note['tipo'] === 'agendamento');
        $this->assertCount(2, $appointments);
    }
}

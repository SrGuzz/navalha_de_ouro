<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\ClienteNota;
use App\Models\Foto;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/**
 * BUG-003: these cases do not depend on whether a future appointment grants
 * access. The tested client was served only by another professional.
 */
class AcessoFichaClienteTest extends TestCase
{
    use RefreshDatabase;

    private const PNG_VALIDO = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    private Cliente $deOutro;

    public static function valoresTelefoneNaoStrings(): array
    {
        return [
            'array' => [['valor' => '(11) 90000-0000']],
            'objeto' => [(object) ['valor' => '(11) 90000-0000']],
            'null' => [null],
            'string invalida' => ['(10) 1234-5678'],
        ];
    }

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->garantirBarbeiro('sem-agenda');
        $this->garantirBarbeiro('outro-profissional');
        $this->deOutro = Cliente::factory()->create([
            'nome' => 'Cliente exclusivo de outro profissional',
            'email' => 'exclusivo@cliente.test',
        ]);
        Agendamento::create([
            'cliente_id' => $this->deOutro->id,
            'cliente_nome' => $this->deOutro->nome,
            'barbeiro_id' => 'outro-profissional',
            'servico_nome' => 'Corte',
            'data' => now()->subDay()->toDateString(),
            'inicio_min' => 600,
            'duracao_min' => 30,
            'status' => 'concluido',
        ]);
    }

    private function comoBarbeiro(?string $barbeiroId = 'sem-agenda'): User
    {
        $user = $this->atuarComo('barbeiro');
        $user->forceFill(['barbeiro_id' => $barbeiroId])->save();

        return $user;
    }

    private function agendamentoComigo(Cliente $cliente, string $status = 'agendado', ?string $data = null): void
    {
        Agendamento::create(['cliente_id' => $cliente->id, 'barbeiro_id' => 'sem-agenda',
            'servico_nome' => 'Corte', 'data' => $data ?? now()->addDay()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 30, 'status' => $status]);
    }

    public function test_barbeiro_sem_atendimento_nao_lista_cliente_atendido_apenas_por_outro(): void
    {
        $this->comoBarbeiro();

        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(0);
    }

    public function test_barbeiro_sem_atendimento_nao_abre_ficha_de_cliente_de_outro(): void
    {
        $this->comoBarbeiro();

        $response = $this->getJson('/api/clientes/'.$this->deOutro->id);
        $this->assertContains($response->status(), [403, 404]);
        $response->assertJsonMissingPath('telefone')->assertJsonMissingPath('email')
            ->assertJsonMissingPath('cpf')->assertJsonMissingPath('fotoUrl');
    }

    public function test_busca_do_barbeiro_nao_revela_nome_email_ou_telefone_de_cliente_de_outro(): void
    {
        $this->comoBarbeiro();

        $this->getJson('/api/busca?q=exclusivo')->assertOk()->assertJsonCount(0, 'clientes');
    }

    public function test_barbeiro_sem_profissional_vinculado_nao_recebe_clientes_na_lista_ou_busca(): void
    {
        $this->comoBarbeiro(null);

        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(0);
        $this->getJson('/api/busca?q=exclusivo')->assertOk()->assertJsonCount(0, 'clientes');
    }

    public function test_barbeiro_sem_profissional_vinculado_nao_abre_ficha_por_id(): void
    {
        $this->comoBarbeiro(null);

        $this->assertContains($this->getJson('/api/clientes/'.$this->deOutro->id)->status(), [403, 404]);
    }

    public function test_dono_gerente_e_recepcao_mantem_lista_ficha_e_busca_do_tenant(): void
    {
        foreach (['dono', 'gerente', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->getJson('/api/clientes')->assertOk()->assertJsonCount(1)
                ->assertJsonPath('0.id', $this->deOutro->id);
            $this->getJson('/api/clientes/'.$this->deOutro->id)->assertOk()
                ->assertJsonPath('id', $this->deOutro->id);
            $this->getJson('/api/busca?q=exclusivo')->assertOk()->assertJsonCount(1, 'clientes')
                ->assertJsonPath('clientes.0.id', $this->deOutro->id);
        }
    }

    public function test_gestao_nao_lista_nem_abre_ficha_de_outro_tenant(): void
    {
        $outroTenant = $this->criarTenant('tenant-alheio', 'alheio');
        $clienteAlheio = app(CurrentTenant::class)->run($outroTenant, fn () => Cliente::factory()->create([
            'nome' => 'Cliente exclusivo de outra barbearia',
        ]));
        $this->atuarComoDono();

        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(1);
        $this->getJson('/api/busca?q=exclusivo')->assertOk()->assertJsonCount(1, 'clientes');
        $this->getJson('/api/clientes/'.$clienteAlheio->id)->assertNotFound();
    }

    public function test_vinculo_e_qualquer_agendamento_sem_excluir_status_datas_ou_duplicar_cliente(): void
    {
        $this->comoBarbeiro();
        $clientes = [];
        foreach (['agendado', 'aguardando_pagamento', 'confirmado', 'andamento', 'concluido', 'cancelado', 'noshow', 'bloqueio'] as $i => $status) {
            $c = Cliente::factory()->create(['nome' => 'Cliente elegível '.$i]);
            $this->agendamentoComigo($c, $status, ($i % 2 ? now()->subYears(2) : now()->addYears(2))->toDateString());
            $clientes[] = $c;
            $this->getJson('/api/clientes/'.$c->id)->assertOk();
        }
        $this->agendamentoComigo($clientes[0], 'cancelado');
        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(8);
        $this->getJson('/api/busca?q=eleg')->assertOk()->assertJsonCount(5, 'clientes');
    }

    public function test_cliente_compartilhado_e_visivel_por_cada_barbeiro_com_seu_agendamento(): void
    {
        $this->comoBarbeiro();
        $this->agendamentoComigo($this->deOutro);
        $this->getJson('/api/clientes/'.$this->deOutro->id)->assertOk();
        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(1);
    }

    public function test_preferencias_de_cliente_alheio_nao_podem_ser_lidas_nem_alteradas(): void
    {
        $this->comoBarbeiro();
        $this->deOutro->update(['preferencias' => ['estilo' => 'Original']]);
        $this->patchJson('/api/clientes/'.$this->deOutro->id, ['preferencias' => ['estilo' => 'Proibida']])->assertForbidden();
        $this->assertSame(['estilo' => 'Original'], $this->deOutro->fresh()->preferencias);
    }

    public function test_autoria_de_nota_nao_da_acesso_a_cliente_sem_agendamento(): void
    {
        $user = $this->comoBarbeiro();
        $nota = ClienteNota::create(['cliente_id' => $this->deOutro->id, 'user_id' => $user->id,
            'autor_nome' => $user->name, 'texto' => 'Nota antiga privada', 'privada' => true]);
        $base = '/api/clientes/'.$this->deOutro->id.'/notas';
        $this->getJson($base)->assertForbidden()->assertJsonMissingPath('texto');
        $this->postJson($base, ['texto' => 'Proibida'])->assertForbidden();
        $this->patchJson($base.'/'.$nota->id, ['texto' => 'Proibida'])->assertForbidden();
        $this->deleteJson($base.'/'.$nota->id)->assertForbidden();
        $this->assertSame('Nota antiga privada', $nota->fresh()->texto);
        $this->assertSame(1, ClienteNota::count());
    }

    public function test_foto_de_cliente_alheio_nao_pode_ser_enviada_removida_ou_revelada_na_resposta(): void
    {
        $this->comoBarbeiro();
        $foto = Foto::create(['dono_tipo' => Foto::CLIENTE, 'dono_id' => $this->deOutro->id,
            'mime' => 'image/png', 'bytes' => 8, 'dados' => base64_encode("\x89PNG\r\n\x1A\n")]);
        $base = '/api/clientes/'.$this->deOutro->id.'/foto';
        $this->postJson($base, ['imagem' => 'data:image/png;base64,'.base64_encode("\x89PNG\r\n\x1A\n")])
            ->assertForbidden()->assertJsonMissingPath('fotoUrl');
        $this->deleteJson($base)->assertForbidden()->assertJsonMissingPath('fotoUrl');
        $this->assertNotNull($foto->fresh());
    }

    public function test_cliente_com_agendamento_pode_ter_nota_foto_e_preferencias_administradas(): void
    {
        $this->comoBarbeiro();
        $this->agendamentoComigo($this->deOutro, 'cancelado');
        $base = '/api/clientes/'.$this->deOutro->id;
        $this->patchJson($base, ['preferencias' => ['estilo' => 'Degradê']])->assertOk();
        $this->postJson($base.'/notas', ['texto' => 'Nota privada', 'privada' => true])->assertCreated();
        $this->getJson($base.'/notas')->assertOk()->assertJsonCount(1)->assertJsonPath('0.minha', true);
        $this->postJson($base.'/foto', ['imagem' => 'data:image/png;base64,'.self::PNG_VALIDO])
            ->assertOk()->assertJsonPath('fotoPropria', true);
        $this->deleteJson($base.'/foto')->assertOk();
    }

    public function test_papel_integral_prevalece_sobre_barbeiro_em_conta_com_multiplos_papeis(): void
    {
        foreach (['dono', 'gerente', 'recepcao'] as $role) {
            $user = $this->comoBarbeiro(null);
            Role::findOrCreate($role, 'web');
            $user->assignRole($role);
            $this->getJson('/api/clientes')->assertOk()->assertJsonCount(1);
            $this->getJson('/api/clientes/'.$this->deOutro->id)->assertOk();
            $this->getJson('/api/busca?q=exclusivo')->assertOk()->assertJsonCount(1, 'clientes');
        }
    }

    public function test_profissional_de_outro_tenant_nao_cria_vinculo_mesmo_com_fk_legada_inconsistente(): void
    {
        $user = $this->comoBarbeiro();
        $other = $this->criarTenant('outro-tenant', 'outro');
        $barbeiro = app(CurrentTenant::class)->run($other, fn () => $this->garantirBarbeiro('barbeiro-alheio'));
        $user->forceFill(['barbeiro_id' => $barbeiro->id])->save();
        Agendamento::create(['cliente_id' => $this->deOutro->id, 'barbeiro_id' => $barbeiro->id,
            'servico_nome' => 'Inconsistência legada', 'data' => now()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido']);
        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(0);
        $this->getJson('/api/busca?q=exclusivo')->assertOk()->assertJsonCount(0, 'clientes');
        $this->getJson('/api/clientes/'.$this->deOutro->id)->assertForbidden();
    }

    public function test_user_sem_papel_operacional_nao_acessa_rotas_duais_de_ficha_e_foto(): void
    {
        $user = $this->atuarComoDono();
        $user->syncRoles([]);
        $base = '/api/clientes/'.$this->deOutro->id;
        $this->getJson($base)->assertForbidden();
        $this->patchJson($base, ['nome' => 'Não permitido'])->assertForbidden();
        $this->postJson($base.'/foto', ['imagem' => 'qualquer'])->assertForbidden();
        $this->deleteJson($base.'/foto')->assertForbidden();
    }

    public function test_cadastro_explicito_nao_concede_consulta_posterior_sem_agendamento(): void
    {
        $this->comoBarbeiro();
        $response = $this->postJson('/api/clientes', ['nome' => 'Novo cadastro', 'telefone' => '(11) 99888-7777'])->assertCreated();
        $id = $response->json('id');
        $this->getJson('/api/clientes/'.$id)->assertForbidden();
        $this->getJson('/api/clientes')->assertOk()->assertJsonCount(0);
    }

    #[DataProvider('valoresTelefoneNaoStrings')]
    public function test_cadastro_cliente_rejeita_telefone_que_nao_pode_ser_normalizado(mixed $telefone): void
    {
        $this->atuarComoDono();
        $clientesAntes = Cliente::count();

        $response = $this->postJson('/api/clientes', [
            'nome' => 'Novo cadastro', 'telefone' => $telefone,
        ]);

        $this->assertSame($clientesAntes, Cliente::count());
        $response->assertStatus(422)->assertJsonValidationErrorFor('telefone');
    }

    #[DataProvider('valoresTelefoneNaoStrings')]
    public function test_edicao_cliente_rejeita_telefone_que_nao_pode_ser_normalizado(mixed $telefone): void
    {
        $this->atuarComoDono();
        $this->deOutro->update(['telefone' => '(11) 98712-4432']);
        $telefoneAntes = $this->deOutro->fresh()->telefone;

        $response = $this->patchJson('/api/clientes/'.$this->deOutro->id, ['telefone' => $telefone]);

        $this->assertSame($telefoneAntes, $this->deOutro->fresh()->telefone);
        $response->assertStatus(422)->assertJsonValidationErrorFor('telefone');
    }

    public function test_edicao_cliente_continua_aceitando_telefone_string_valida(): void
    {
        $this->atuarComoDono();
        $this->deOutro->update(['telefone' => '(11) 98712-4432']);

        $this->patchJson('/api/clientes/'.$this->deOutro->id, ['telefone' => '11912345678'])
            ->assertOk()->assertJsonPath('telefone', '(11) 91234-5678');
        $this->assertSame('(11) 91234-5678', $this->deOutro->fresh()->telefone);
    }
}

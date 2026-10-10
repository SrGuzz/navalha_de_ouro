<?php

namespace Tests\Feature;

use App\Mail\TeamInviteMail;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\User;
use App\Support\Expediente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class BarbeiroApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Papéis são globais (guard web) — em produção vêm do RolePermissionSeeder.
        foreach (['dono', 'gerente', 'barbeiro', 'recepcao', 'cliente'] as $role) {
            Role::findOrCreate($role, 'web');
        }

        $this->atuarComoDono();

        // Unidade aberta nos 7 dias: os casos abaixo exercitam escala/rótulo e
        // não devem esbarrar na regra de dia fechado (coberta em testes próprios).
        // O tenant já é criado pelo TestCase base; aqui só ajustamos o expediente.
        $this->tenant->update(['horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 0, 'fimMin' => 1440])]);
    }

    private function criarBarbeiro(string $id, string $nome, bool $ativo = true): Barbeiro
    {
        return Barbeiro::create([
            'id' => $id, 'tenant_id' => 'x', 'nome' => $nome, 'iniciais' => 'XX',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 4.9,
            'avaliacoes' => 10, 'horario' => 'Ter–Sáb, 9h–19h', 'ativo' => $ativo,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'nome' => 'Caio Martins',
            'cor' => '#3FA96F',
            'especialidades' => 'Corte clássico · Infantil',
            'diasTrabalho' => [2, 3, 4, 5, 6],
            'inicioMin' => 600,
            'fimMin' => 1200,
        ], $overrides);
    }

    public function test_lista_apenas_ativos_por_padrao(): void
    {
        $this->criarBarbeiro('b1', 'Rafael Torres');
        $this->criarBarbeiro('b9', 'Ex Funcionário', ativo: false);

        $this->getJson('/api/barbeiros')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonMissing(['nome' => 'Ex Funcionário']);
    }

    public function test_inclui_inativos_quando_pedido(): void
    {
        $this->criarBarbeiro('b1', 'Rafael Torres');
        $this->criarBarbeiro('b9', 'Ex Funcionário', ativo: false);

        $this->getJson('/api/barbeiros?incluirInativos=1')
            ->assertOk()
            ->assertJsonCount(2)
            ->assertJsonFragment(['nome' => 'Ex Funcionário', 'ativo' => false]);
    }

    public function test_cria_barbeiro(): void
    {
        $this->postJson('/api/barbeiros', $this->payload(['iniciais' => 'CM']))
            ->assertCreated()
            ->assertJsonFragment(['nome' => 'Caio Martins', 'iniciais' => 'CM', 'ativo' => true]);

        $this->assertDatabaseHas('barbeiros', ['nome' => 'Caio Martins', 'cor' => '#3FA96F']);
    }

    public function test_cadastro_sem_acesso_nao_cria_usuario(): void
    {
        $this->postJson('/api/barbeiros', $this->payload())->assertCreated();

        // Nenhum login novo — barbeiro sem acesso é só entidade de agenda.
        $this->assertSame(0, User::role('barbeiro')->count());
    }

    public function test_cadastro_com_acesso_cria_login_e_envia_convite(): void
    {
        Mail::fake();

        $this->postJson('/api/barbeiros', $this->payload([
            'criarAcesso' => true,
            'email' => 'caio@navalhadeouro.com.br',
        ]))->assertCreated();

        $user = User::where('email', 'caio@navalhadeouro.com.br')->first();
        $this->assertNotNull($user);
        $this->assertTrue($user->hasRole('barbeiro'));

        // O login aponta para o barbeiro recém-criado (uma agenda por login).
        $barbeiro = Barbeiro::where('nome', 'Caio Martins')->first();
        $this->assertSame($barbeiro->id, $user->barbeiro_id);

        Mail::assertQueued(TeamInviteMail::class);
    }

    public function test_email_e_obrigatorio_quando_da_acesso(): void
    {
        $this->postJson('/api/barbeiros', $this->payload(['criarAcesso' => true]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('email');

        // Falhou antes de gravar — sem barbeiro órfão.
        $this->assertDatabaseCount('barbeiros', 0);
    }

    public function test_gerente_nao_pode_dar_acesso(): void
    {
        Mail::fake();
        $this->atuarComo('gerente');

        $this->postJson('/api/barbeiros', $this->payload([
            'criarAcesso' => true,
            'email' => 'caio@navalhadeouro.com.br',
        ]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('criarAcesso');

        // Nem login, nem barbeiro, nem e-mail: a checagem barra antes de tudo.
        $this->assertDatabaseMissing('users', ['email' => 'caio@navalhadeouro.com.br']);
        $this->assertDatabaseCount('barbeiros', 0);
        Mail::assertNothingSent();
    }

    public function test_barbeiro_novo_comeca_com_cinco_estrelas_e_sem_avaliacoes(): void
    {
        $this->postJson('/api/barbeiros', $this->payload())
            ->assertCreated()
            ->assertJsonFragment(['notaMedia' => 5, 'avaliacoes' => 0]);
    }

    public function test_deriva_iniciais_do_nome_quando_em_branco(): void
    {
        $this->postJson('/api/barbeiros', $this->payload(['nome' => 'joão pedro ramos']))
            ->assertCreated()
            ->assertJsonFragment(['iniciais' => 'JP']);
    }

    public function test_recusa_cor_invalida(): void
    {
        $this->postJson('/api/barbeiros', $this->payload(['cor' => 'verde']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('cor');
    }

    public function test_edita_barbeiro(): void
    {
        $b = $this->criarBarbeiro('b1', 'Rafael Torres');

        $this->patchJson("/api/barbeiros/{$b->id}", $this->payload([
            'nome' => 'Rafael Torres Silva',
            'especialidades' => 'Degradê · Navalhado',
            'diasTrabalho' => [1, 2, 3, 4, 5],
            'inicioMin' => 480,
            'fimMin' => 1080,
        ]))
            ->assertOk()
            ->assertJsonFragment(['nome' => 'Rafael Torres Silva', 'diasTrabalho' => [1, 2, 3, 4, 5]]);
    }

    public function test_rotulo_do_horario_e_derivado_da_escala(): void
    {
        // Bloco contínuo vira intervalo…
        $this->postJson('/api/barbeiros', $this->payload([
            'diasTrabalho' => [2, 3, 4, 5, 6], 'inicioMin' => 540, 'fimMin' => 1140,
        ]))->assertCreated()->assertJsonFragment(['horario' => 'Ter–Sáb, 9h–19h']);

        // …dias soltos são listados.
        $this->postJson('/api/barbeiros', $this->payload([
            'nome' => 'Outro Barbeiro', 'diasTrabalho' => [1, 3, 5], 'inicioMin' => 480, 'fimMin' => 1080,
        ]))->assertCreated()->assertJsonFragment(['horario' => 'Seg · Qua · Sex, 8h–18h']);
    }

    public function test_rotulo_lida_com_semana_que_da_a_volta(): void
    {
        // Qua, Qui, Sex, Sáb, Dom é contínuo na semana circular.
        $this->postJson('/api/barbeiros', $this->payload([
            'diasTrabalho' => [0, 3, 4, 5, 6], 'inicioMin' => 540, 'fimMin' => 1140,
        ]))->assertCreated()->assertJsonFragment(['horario' => 'Qua–Dom, 9h–19h']);
    }

    public function test_exige_ao_menos_um_dia_de_trabalho(): void
    {
        $this->postJson('/api/barbeiros', $this->payload(['diasTrabalho' => []]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('diasTrabalho');
    }

    public function test_recusa_termino_antes_do_inicio(): void
    {
        $this->postJson('/api/barbeiros', $this->payload(['inicioMin' => 1200, 'fimMin' => 600]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('fimMin');
    }

    public function test_editar_nao_zera_a_reputacao_existente(): void
    {
        $b = $this->criarBarbeiro('b1', 'Rafael Torres');

        $this->patchJson("/api/barbeiros/{$b->id}", $this->payload(['nome' => 'Rafael Torres']))
            ->assertOk()
            ->assertJsonFragment(['notaMedia' => 4.9, 'avaliacoes' => 10]);
    }

    public function test_nao_aceita_rotulo_de_horario_vindo_do_cliente(): void
    {
        // 'horario' é sempre derivado — mandar um texto contraditório é ignorado.
        $this->postJson('/api/barbeiros', $this->payload([
            'horario' => 'Todo dia, 0h–24h',
            'diasTrabalho' => [2, 3, 4, 5, 6],
            'inicioMin' => 540,
            'fimMin' => 1140,
        ]))
            ->assertCreated()
            ->assertJsonFragment(['horario' => 'Ter–Sáb, 9h–19h']);
    }

    public function test_impede_desativar_com_agenda_em_aberto(): void
    {
        $b = $this->criarBarbeiro('b1', 'Rafael Torres');
        Agendamento::create([
            'id' => 'ag1', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => now()->addDay()->toDateString(), 'inicio_min' => 600, 'duracao_min' => 45,
            'status' => 'confirmado',
        ]);

        $this->patchJson("/api/barbeiros/{$b->id}", $this->payload(['nome' => 'Rafael Torres', 'ativo' => false]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('ativo');

        $this->assertTrue($b->refresh()->ativo);
    }

    public function test_permite_desativar_quando_a_agenda_futura_esta_limpa(): void
    {
        $b = $this->criarBarbeiro('b1', 'Rafael Torres');
        // Passado concluído e futuro cancelado não seguram o desligamento.
        Agendamento::create([
            'id' => 'ag1', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => now()->subWeek()->toDateString(), 'inicio_min' => 600, 'duracao_min' => 45,
            'status' => 'concluido',
        ]);
        Agendamento::create([
            'id' => 'ag2', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => now()->addDay()->toDateString(), 'inicio_min' => 700, 'duracao_min' => 45,
            'status' => 'cancelado',
        ]);

        $this->patchJson("/api/barbeiros/{$b->id}", $this->payload(['nome' => 'Rafael Torres', 'ativo' => false]))
            ->assertOk()
            ->assertJsonFragment(['ativo' => false]);
    }

    public function test_reativar_barbeiro_desligado(): void
    {
        $b = $this->criarBarbeiro('b9', 'Ex Funcionário', ativo: false);

        $this->patchJson("/api/barbeiros/{$b->id}", $this->payload(['nome' => 'Ex Funcionário', 'ativo' => true]))
            ->assertOk()
            ->assertJsonFragment(['ativo' => true]);
    }

    public function test_recusa_dia_de_trabalho_em_dia_fechado(): void
    {
        // Volta ao funcionamento padrão (dom e seg fechados) e tenta cadastrar
        // um barbeiro que trabalharia na segunda — a unidade não abre nesse dia.
        // Atualiza o próprio tenant do contexto (dom/seg fechados).
        $this->tenant->update(['horarios' => Expediente::horariosPadrao()]);

        $this->postJson('/api/barbeiros', $this->payload(['diasTrabalho' => [1, 2, 3, 4, 5]]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('diasTrabalho');

        $this->assertDatabaseCount('barbeiros', 0);
    }

    public function test_editar_para_dia_fechado_tambem_e_recusado(): void
    {
        // Atualiza o próprio tenant do contexto (dom/seg fechados).
        $this->tenant->update(['horarios' => Expediente::horariosPadrao()]);

        $b = $this->criarBarbeiro('b1', 'Rafael Torres'); // escala válida: Ter–Sáb

        // Tentar incluir o domingo (fechado) na escala é recusado…
        $this->patchJson("/api/barbeiros/{$b->id}", $this->payload(['diasTrabalho' => [0, 2, 3, 4, 5, 6]]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('diasTrabalho');

        // …e a escala original permanece intacta.
        $this->assertEquals([2, 3, 4, 5, 6], $b->refresh()->diasTrabalho());
    }
}

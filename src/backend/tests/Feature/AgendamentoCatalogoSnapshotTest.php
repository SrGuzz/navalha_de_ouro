<?php

namespace Tests\Feature;

use App\Events\AppointmentConfirmed;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Plano;
use App\Models\PlanoServico;
use App\Models\ScheduleException;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AgendamentoCatalogoSnapshotTest extends TestCase
{
    use RefreshDatabase;

    private const DATA = '2026-10-22';

    private Cliente $cliente;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-10-19 08:00', config('tenant.timezone')));
        $this->tenant->update(['horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200])]);
        $this->garantirBarbeiro('b1', ['dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200]);
        Servico::create(['id' => 's1', 'nome' => 'Corte do catálogo', 'duracao_min' => 45, 'preco' => 65, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true]);
        Servico::create(['id' => 's2', 'nome' => 'Barba', 'duracao_min' => 20, 'preco' => 30, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->cliente = Cliente::factory()->create(['telefone' => '(11) 98888-7777', 'telefone_verificado_em' => now()]);
        Sanctum::actingAs($this->cliente);
        Event::fake([AppointmentConfirmed::class]);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'servicoId' => 's1', 'servicoNome' => 'Nome inventado', 'duracaoMin' => 1,
            'barbeiroId' => 'b1', 'data' => self::DATA, 'inicioMin' => 600,
        ], $overrides);
    }

    private function ocupar(int $inicio, string $barbeiro = 'b1'): Agendamento
    {
        return Agendamento::create([
            'servico_id' => 's1', 'servico_nome' => 'Snapshot histórico', 'duracao_min' => 30,
            'barbeiro_id' => $barbeiro, 'data' => self::DATA, 'inicio_min' => $inicio, 'status' => 'agendado',
        ]);
    }

    /** Intercala a alteração após o lock do barbeiro e antes da leitura dos serviços. */
    private function alterarCatalogoAntesDoLockDoServico(callable $alterar): object
    {
        $estado = (object) ['executado' => false];
        $nivel = DB::transactionLevel();
        Event::listen('eloquent.retrieved: '.Barbeiro::class, function () use ($alterar, $estado, $nivel) {
            if (! $estado->executado && DB::transactionLevel() > $nivel) {
                $estado->executado = true;
                $alterar();
            }
        });

        return $estado;
    }

    public function test_cliente_nao_controla_nome_nem_duracao_do_catalogo(): void
    {
        $this->postJson('/api/agendamentos', $this->payload())->assertCreated()
            ->assertJsonPath('servicoNome', 'Corte do catálogo')->assertJsonPath('duracaoMin', 45);
        $this->assertDatabaseHas('agendamentos', ['servico_id' => 's1', 'servico_nome' => 'Corte do catálogo', 'duracao_min' => 45]);
    }

    public function test_um_minuto_falso_nao_permite_sobreposicao(): void
    {
        $this->ocupar(630);
        $this->postJson('/api/agendamentos', $this->payload())->assertUnprocessable()->assertJsonValidationErrorFor('inicioMin');
        $this->assertDatabaseCount('agendamentos', 1);
    }

    public function test_fronteira_do_catalogo_permite_reserva_mesmo_com_duracao_falsa_maior(): void
    {
        $historico = $this->ocupar(645);
        $this->postJson('/api/agendamentos', $this->payload(['duracaoMin' => 300]))->assertCreated()->assertJsonPath('duracaoMin', 45);
        $this->assertSame('Snapshot histórico', $historico->fresh()->servico_nome);
    }

    public function test_any_escolhe_profissional_com_espaco_para_duracao_real(): void
    {
        $this->garantirBarbeiro('b2', ['dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200]);
        $this->ocupar(630);
        $this->postJson('/api/agendamentos', $this->payload(['barbeiroId' => 'any']))->assertCreated()
            ->assertJsonPath('barbeiroId', 'b2')->assertJsonPath('duracaoMin', 45);
    }

    public function test_expediente_considera_duracao_real_antes_da_transacao(): void
    {
        $this->postJson('/api/agendamentos', $this->payload(['inicioMin' => 1170]))->assertUnprocessable()->assertJsonValidationErrorFor('inicioMin');
        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_cliente_com_adicionais_usa_soma_e_snapshots_do_catalogo(): void
    {
        $this->postJson('/api/agendamentos', $this->payload(['servicosAdicionais' => ['s2']]))->assertCreated()
            ->assertJsonPath('servicoNome', 'Corte do catálogo + Barba')->assertJsonPath('duracaoMin', 65)
            ->assertJsonPath('servicosAdicionais.0.duracaoMin', 20)->assertJsonPath('servicosAdicionais.0.preco', 30);
    }

    public function test_snapshot_principal_e_renovado_com_servico_travado(): void
    {
        $hook = $this->alterarCatalogoAntesDoLockDoServico(fn () => Servico::whereKey('s1')->update(['nome' => 'Corte atualizado', 'duracao_min' => 60]));
        $this->postJson('/api/agendamentos', $this->payload())->assertCreated()
            ->assertJsonPath('servicoNome', 'Corte atualizado')->assertJsonPath('duracaoMin', 60);
        $this->assertTrue($hook->executado);
    }

    public function test_catalogo_alterado_antes_do_lock_nao_abre_conflito(): void
    {
        $this->ocupar(660);
        $hook = $this->alterarCatalogoAntesDoLockDoServico(fn () => Servico::whereKey('s1')->update(['duracao_min' => 75]));
        $this->postJson('/api/agendamentos', $this->payload())->assertUnprocessable()->assertJsonValidationErrorFor('inicioMin');
        $this->assertTrue($hook->executado);
        $this->assertDatabaseCount('agendamentos', 1);
    }

    public function test_expediente_e_revalidado_apos_mudanca_do_catalogo(): void
    {
        $hook = $this->alterarCatalogoAntesDoLockDoServico(fn () => Servico::whereKey('s1')->update(['duracao_min' => 60]));
        $this->postJson('/api/agendamentos', $this->payload(['inicioMin' => 1155]))->assertUnprocessable()->assertJsonValidationErrorFor('inicioMin');
        $this->assertTrue($hook->executado);
        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_excecao_e_revalidada_apos_mudanca_do_catalogo(): void
    {
        ScheduleException::create(['barbeiro_id' => 'b1', 'data' => self::DATA, 'dia_inteiro' => false, 'inicio_min' => 660, 'fim_min' => 680, 'tipo' => 'bloqueio']);
        $hook = $this->alterarCatalogoAntesDoLockDoServico(fn () => Servico::whereKey('s1')->update(['duracao_min' => 75]));
        $this->postJson('/api/agendamentos', $this->payload())->assertUnprocessable()->assertJsonValidationErrorFor('data');
        $this->assertTrue($hook->executado);
        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_adicionais_sao_renovados_com_nome_duracao_e_preco_travados(): void
    {
        $hook = $this->alterarCatalogoAntesDoLockDoServico(function () {
            Servico::whereKey('s1')->update(['nome' => 'Corte atualizado', 'duracao_min' => 60]);
            Servico::whereKey('s2')->update(['nome' => 'Barba atualizada', 'duracao_min' => 30, 'preco' => 99]);
        });
        $this->postJson('/api/agendamentos', $this->payload(['servicosAdicionais' => ['s2']]))->assertCreated()
            ->assertJsonPath('servicoNome', 'Corte atualizado + Barba atualizada')->assertJsonPath('duracaoMin', 90)
            ->assertJsonPath('servicosAdicionais.0.nome', 'Barba atualizada')->assertJsonPath('servicosAdicionais.0.duracaoMin', 30)
            ->assertJsonPath('servicosAdicionais.0.preco', 99);
        $this->assertTrue($hook->executado);
    }

    public function test_equipe_preserva_ajuste_manual_de_servico_unico(): void
    {
        $this->atuarComoDono();
        $this->postJson('/api/agendamentos', $this->payload(['servicoNome' => 'Ajuste no painel', 'duracaoMin' => 15]))->assertCreated()
            ->assertJsonPath('servicoNome', 'Ajuste no painel')->assertJsonPath('duracaoMin', 15);
    }

    public function test_alteracao_posterior_do_catalogo_preserva_historico(): void
    {
        $id = $this->postJson('/api/agendamentos', $this->payload(['servicoNome' => 'Corte do catálogo', 'duracaoMin' => 45]))->assertCreated()->json('id');
        Servico::whereKey('s1')->update(['nome' => 'Outro corte', 'duracao_min' => 60]);
        $this->assertDatabaseHas('agendamentos', ['id' => $id, 'servico_nome' => 'Corte do catálogo', 'duracao_min' => 45]);
    }

    public function test_beneficio_any_considera_duracao_real_e_preserva_saldo_na_recusa(): void
    {
        $plano = Plano::create(['nome' => 'Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        PlanoServico::create(['plano_id' => $plano->id, 'servico_id' => 's1', 'servico_nome' => 'Corte do catálogo', 'quantidade' => 1]);
        Assinatura::create(['cliente_id' => $this->cliente->id, 'plano_id' => $plano->id, 'status' => 'ativo', 'billing_cycle' => 'mensal']);
        $this->ocupar(630);

        $this->postJson('/api/agendamentos', $this->payload(['barbeiroId' => 'any', 'formaPagamento' => 'plano']))->assertUnprocessable();
        $this->getJson('/api/assinatura/beneficio?servicoId=s1&data='.self::DATA.'&inicioMin=720&barbeiroId=b1')
            ->assertOk()->assertJsonPath('used', 0)->assertJsonPath('canUse', true);
        $this->postJson('/api/agendamentos', $this->payload(['barbeiroId' => 'any', 'formaPagamento' => 'plano', 'inicioMin' => 720]))->assertCreated()
            ->assertJsonPath('duracaoMin', 45)->assertJsonPath('assinante', true);
        $this->postJson('/api/agendamentos', $this->payload(['formaPagamento' => 'plano', 'inicioMin' => 840]))->assertUnprocessable();
    }
}

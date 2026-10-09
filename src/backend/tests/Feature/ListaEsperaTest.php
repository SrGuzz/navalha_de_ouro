<?php

namespace Tests\Feature;

use App\Mail\VagaListaEsperaMail;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\ListaEspera;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Lista de espera: entrar/sair, visão da equipe e aviso por e-mail quando um
 * horário do dia é liberado. 07/07/2026 é terça (barbearia abre Ter–Sáb).
 */
class ListaEsperaTest extends TestCase
{
    use RefreshDatabase;

    private const TERCA = '2026-07-07';

    private Cliente $ana;

    private Cliente $bruno;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));
        $tenant = config('tenant.default_id');

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => $tenant, 'nome' => 'Rafael Torres', 'iniciais' => 'RT', 'cor' => '#C9A227',
            'especialidades' => 'Degradê', 'nota_media' => 4.9, 'avaliacoes' => 10, 'horario' => 'Ter–Sáb', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 600, // só 9h–10h
        ]);
        Servico::create(['id' => 's1', 'tenant_id' => $tenant, 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->ana = $this->cliente('c1', 'Ana Souza', 'ana@example.com', '(11) 91111-1111');
        $this->bruno = $this->cliente('c2', 'Bruno Lima', 'bruno@example.com', '(11) 92222-2222');
    }

    private function cliente(string $id, string $nome, string $email, string $telefone): Cliente
    {
        return Cliente::create([
            'id' => $id, 'tenant_id' => config('tenant.default_id'), 'nome' => $nome, 'email' => $email,
            'telefone' => $telefone, 'cliente_desde' => '2025-01-01', 'visitas' => 0, 'faltas' => 0,
            'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    private function agendamento(string $id, int $inicio, ?string $clienteId = null): Agendamento
    {
        return Agendamento::create([
            'id' => $id, 'tenant_id' => config('tenant.default_id'), 'cliente_id' => $clienteId, 'cliente_nome' => 'X',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1', 'data' => self::TERCA,
            'inicio_min' => $inicio, 'duracao_min' => 30, 'status' => 'confirmado',
        ]);
    }

    public function test_cliente_entra_na_lista_e_nao_duplica_o_dia(): void
    {
        Sanctum::actingAs($this->ana, ['*']);

        $this->postJson('/api/lista-espera', ['data' => self::TERCA, 'servicoId' => 's1', 'periodo' => 'manha'])
            ->assertCreated()
            ->assertJsonPath('status', 'aguardando')
            ->assertJsonPath('servicoNome', 'Corte')
            ->assertJsonPath('clienteNome', null); // contato só para a equipe

        $this->postJson('/api/lista-espera', ['data' => self::TERCA])
            ->assertStatus(422)->assertJsonValidationErrors(['data' => 'Você já está na lista de espera deste dia.']);
        // O cliente não escolhe outro cliente.
        $this->postJson('/api/lista-espera', ['data' => '2026-07-08', 'clienteId' => 'c2'])
            ->assertStatus(422)->assertJsonValidationErrorFor('clienteId');

        $this->getJson('/api/lista-espera')->assertOk()->assertJsonCount(1);
    }

    public function test_data_passada_ou_longe_demais_e_recusada(): void
    {
        Sanctum::actingAs($this->ana, ['*']);

        $this->postJson('/api/lista-espera', ['data' => '2026-06-30'])->assertStatus(422)->assertJsonValidationErrorFor('data');
        $this->postJson('/api/lista-espera', ['data' => '2026-12-31'])->assertStatus(422)->assertJsonValidationErrorFor('data');
    }

    public function test_cliente_so_ve_e_cancela_o_proprio_pedido(): void
    {
        $doBruno = ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c2', 'data' => self::TERCA]);
        Sanctum::actingAs($this->ana, ['*']);

        $this->getJson('/api/lista-espera')->assertOk()->assertJsonCount(0);
        $this->deleteJson("/api/lista-espera/{$doBruno->id}")->assertForbidden();
        $this->patchJson("/api/lista-espera/{$doBruno->id}", ['status' => 'atendido'])->assertForbidden();
        $this->assertSame('aguardando', $doBruno->fresh()->status);
    }

    public function test_equipe_inclui_cliente_ve_contato_e_marca_atendido(): void
    {
        $this->atuarComo('recepcao');

        $id = $this->postJson('/api/lista-espera', ['clienteId' => 'c1', 'data' => self::TERCA, 'barbeiroId' => 'b1'])
            ->assertCreated()->json('id');

        $this->getJson('/api/lista-espera?data='.self::TERCA)->assertOk()
            ->assertJsonPath('0.clienteNome', 'Ana Souza')
            ->assertJsonPath('0.clienteTelefone', '(11) 91111-1111')
            ->assertJsonPath('0.barbeiroNome', 'Rafael Torres');

        $this->patchJson("/api/lista-espera/{$id}", ['status' => 'atendido'])->assertOk()->assertJsonPath('status', 'atendido');
        $this->getJson('/api/lista-espera')->assertOk()->assertJsonCount(0);
    }

    public function test_cancelamento_avisa_quem_espera_e_cabe_no_horario(): void
    {
        $this->agendamento('a1', 540, 'c1');
        $this->agendamento('a2', 570);
        // Ana já tem horário nesse dia: não é avisada, e o pedido vira atendido.
        $ana = ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c1', 'data' => self::TERCA]);
        $bruno = ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c2', 'data' => self::TERCA, 'servico_id' => 's1']);
        $tarde = ListaEspera::create([
            'tenant_id' => config('tenant.default_id'),
            'cliente_id' => $this->cliente('c3', 'Caio', 'caio@example.com', '(11) 93333-3333')->id,
            'data' => self::TERCA, 'periodo' => 'tarde', // o horário liberado é de manhã
        ]);

        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/a2', ['status' => 'cancelado'])->assertOk();

        Mail::assertSent(VagaListaEsperaMail::class, fn ($m) => $m->hasTo('bruno@example.com')
            && $m->dados['horarios'] === ['09:30'] && $m->dados['servico'] === 'Corte');
        Mail::assertSent(VagaListaEsperaMail::class, 1);
        $this->assertSame('avisado', $bruno->fresh()->status);
        $this->assertSame('atendido', $ana->fresh()->status);
        $this->assertSame('aguardando', $tarde->fresh()->status);
    }

    public function test_avisa_no_maximo_uma_vez_por_hora(): void
    {
        $this->agendamento('a1', 540);
        $this->agendamento('a2', 570);
        ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c2', 'data' => self::TERCA]);

        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/a1', ['status' => 'cancelado'])->assertOk();
        $this->patchJson('/api/agendamentos/a2', ['status' => 'cancelado'])->assertOk();

        Mail::assertSent(VagaListaEsperaMail::class, 1);
    }

    public function test_agendar_no_dia_tira_o_cliente_da_lista(): void
    {
        $pedido = ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c1', 'data' => self::TERCA]);
        $this->atuarComoDono();

        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Ana Souza', 'servicoId' => 's1', 'servicoNome' => 'Corte',
            'barbeiroId' => 'b1', 'data' => self::TERCA, 'inicioMin' => 540, 'duracaoMin' => 30,
        ])->assertCreated();

        $this->assertSame('atendido', $pedido->fresh()->status);
    }

    public function test_remarcar_libera_o_horario_antigo(): void
    {
        $this->agendamento('a1', 540, 'c1');
        ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c2', 'data' => self::TERCA]);
        $this->agendamento('a2', 570);

        $this->atuarComoDono();
        $this->patchJson('/api/agendamentos/a1', ['data' => '2026-07-08', 'inicioMin' => 540])->assertOk();

        Mail::assertSent(VagaListaEsperaMail::class, fn ($m) => $m->hasTo('bruno@example.com') && $m->dados['horarios'] === ['09:00']);
    }

    public function test_remover_folga_avisa_a_lista(): void
    {
        ListaEspera::create(['tenant_id' => config('tenant.default_id'), 'cliente_id' => 'c2', 'data' => self::TERCA]);
        $this->atuarComoDono();
        $folga = $this->postJson('/api/schedule-exceptions', ['barbeiroId' => 'b1', 'data' => self::TERCA, 'tipo' => 'folga'])
            ->assertCreated()->json('id');
        Mail::assertNothingSent();

        $this->deleteJson("/api/schedule-exceptions/{$folga}")->assertNoContent();

        Mail::assertSent(VagaListaEsperaMail::class, fn ($m) => $m->hasTo('bruno@example.com') && $m->dados['horarios'] === ['09:00', '09:30']);
    }
}

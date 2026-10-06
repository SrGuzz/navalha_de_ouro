<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * Programa de fidelidade configurável: a barbearia liga/desliga o cartão de
 * selos e define a meta; cada serviço diz se conta selo.
 */
class FidelidadeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 4.9, 'avaliacoes' => 10,
            'horario' => 'Ter–Sáb', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);
        Servico::create([
            'id' => 's-corte', 'tenant_id' => 'x', 'nome' => 'Corte', 'duracao_min' => 45,
            'preco' => 65, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true,
        ]);
        Servico::create([
            'id' => 's-sobrancelha', 'tenant_id' => 'x', 'nome' => 'Sobrancelha', 'duracao_min' => 15,
            'preco' => 20, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true, 'conta_fidelidade' => false,
        ]);
        Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago Prado', 'telefone' => '(11) 90000-0000',
            'cliente_desde' => '2023-01-01', 'visitas' => 5, 'faltas' => 0, 'fidelidade_selos' => 3, 'creditos' => 0,
        ]);
    }

    private function concluir(string $servicoId, string $id = 'ag1'): void
    {
        Agendamento::create([
            'id' => $id, 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_id' => $servicoId, 'servico_nome' => 'X', 'data' => '2026-07-07',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'andamento',
        ]);
        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'concluido'])->assertOk();
    }

    public function test_padrao_mantem_o_comportamento_anterior(): void
    {
        $this->getJson('/api/configuracoes/fidelidade')->assertOk()->assertExactJson(['ativa' => true, 'meta' => 10]);
        $this->getJson('/api/servicos')->assertOk()->assertJsonFragment(['id' => 's-corte', 'contaFidelidade' => true]);

        $this->concluir('s-corte');
        $this->assertSame(4, Cliente::find('c1')->fidelidade_selos);
    }

    public function test_servico_marcado_para_nao_contar_nao_credita_selo_mas_conta_a_visita(): void
    {
        $this->concluir('s-sobrancelha');

        $cliente = Cliente::find('c1');
        $this->assertSame(3, $cliente->fidelidade_selos);
        $this->assertSame(6, $cliente->visitas);
    }

    public function test_programa_desligado_nao_credita_selo_e_preserva_os_acumulados(): void
    {
        $this->patchJson('/api/configuracoes/fidelidade', ['ativa' => false])->assertOk()->assertJson(['ativa' => false]);

        $this->concluir('s-corte');

        $cliente = Cliente::find('c1');
        $this->assertSame(3, $cliente->fidelidade_selos); // nem ganha nem perde
        $this->assertSame(6, $cliente->visitas);
        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('fidelidade.ativa', false);
    }

    public function test_meta_configuravel_limita_os_selos(): void
    {
        $this->patchJson('/api/configuracoes/fidelidade', ['meta' => 4])->assertOk()->assertJson(['meta' => 4]);

        $this->concluir('s-corte', 'ag1');
        $this->concluir('s-corte', 'ag2');

        $this->assertSame(4, Cliente::find('c1')->fidelidade_selos);
        $this->getJson('/api/barbearia')->assertOk()->assertJsonPath('fidelidade.meta', 4);
    }

    public function test_reduzir_a_meta_nao_tira_selos_ja_ganhos(): void
    {
        Cliente::whereKey('c1')->update(['fidelidade_selos' => 8]);
        $this->patchJson('/api/configuracoes/fidelidade', ['meta' => 5])->assertOk();

        $this->concluir('s-corte');

        $this->assertSame(8, Cliente::find('c1')->fidelidade_selos);
    }

    public function test_meta_fora_do_intervalo_e_recusada(): void
    {
        $this->patchJson('/api/configuracoes/fidelidade', ['meta' => 2])->assertUnprocessable()->assertJsonValidationErrorFor('meta');
        $this->patchJson('/api/configuracoes/fidelidade', ['meta' => 31])->assertUnprocessable()->assertJsonValidationErrorFor('meta');
    }

    public function test_servico_pode_ser_criado_e_editado_com_a_opcao_de_fidelidade(): void
    {
        $this->postJson('/api/servicos', [
            'nome' => 'Hidratação', 'duracaoMin' => 30, 'preco' => 40, 'comissaoPct' => 40, 'tipo' => 'servico',
            'contaFidelidade' => false,
        ])->assertCreated()->assertJsonFragment(['nome' => 'Hidratação', 'contaFidelidade' => false]);

        $this->patchJson('/api/servicos/s-sobrancelha', ['contaFidelidade' => true])
            ->assertOk()->assertJsonFragment(['id' => 's-sobrancelha', 'contaFidelidade' => true]);
        $this->assertTrue(Servico::find('s-sobrancelha')->conta_fidelidade);
    }
}

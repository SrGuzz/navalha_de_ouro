<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\Produto;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ComandaApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    private function cliente(array $o = []): Cliente
    {
        return Cliente::create(array_merge([
            'id' => (string) Str::ulid(), 'nome' => 'Cliente PDV', 'telefone' => '11999990000',
            'cliente_desde' => now()->toDateString(), 'visitas' => 0, 'faltas' => 0,
            'fidelidade_selos' => 0, 'creditos' => 0,
        ], $o));
    }

    private function servico(array $o = []): Servico
    {
        return Servico::create(array_merge([
            'id' => (string) Str::ulid(), 'nome' => 'Corte', 'duracao_min' => 45, 'preco' => 55,
            'comissao_pct' => 0, 'tipo' => 'servico', 'ativo' => true,
        ], $o));
    }

    private function produto(array $o = []): Produto
    {
        return Produto::create(array_merge([
            'nome' => 'Pomada', 'categoria' => 'revenda', 'quantidade' => 10, 'minimo' => 2,
            'custo' => 10, 'venda' => 30,
        ], $o));
    }

    private function comandaAberta(Cliente $c): Comanda
    {
        return Comanda::create([
            'numero' => '1', 'cliente_id' => $c->id, 'cliente_nome' => $c->nome,
            'barbeiro_nome' => '—', 'status' => 'aberta',
        ]);
    }

    public function test_abre_comanda_avulsa(): void
    {
        $c = $this->cliente(['nome' => 'João Avulso']);

        $this->postJson('/api/comandas', ['clienteId' => $c->id])
            ->assertCreated()
            ->assertJsonFragment(['clienteNome' => 'João Avulso', 'status' => 'aberta']);

        $this->assertDatabaseHas('comandas', ['cliente_id' => $c->id, 'status' => 'aberta']);
    }

    public function test_abrir_avulsa_sem_cliente_recusa(): void
    {
        $this->postJson('/api/comandas', [])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('clienteId');
    }

    public function test_abre_de_agendamento_e_lanca_o_servico(): void
    {
        $c = $this->cliente();
        $s = $this->servico(['nome' => 'Corte Degradê', 'preco' => 65]);
        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael', 'iniciais' => 'RT', 'cor' => '#000',
            'especialidades' => 'x', 'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        $ag = Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_id' => $c->id, 'cliente_nome' => $c->nome,
            'barbeiro_id' => 'b1', 'servico_id' => $s->id, 'servico_nome' => 'Corte Degradê',
            'data' => now()->toDateString(), 'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado',
        ]);

        $this->postJson('/api/comandas', ['agendamentoId' => $ag->id])
            ->assertCreated()
            ->assertJsonFragment(['clienteNome' => $c->nome, 'barbeiroNome' => 'Rafael'])
            ->assertJsonFragment(['nome' => 'Corte Degradê', 'tipo' => 'servico']);
    }

    public function test_reaproveita_comanda_aberta_do_mesmo_agendamento(): void
    {
        $c = $this->cliente();
        $ag = Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_id' => $c->id, 'cliente_nome' => $c->nome,
            'barbeiro_id' => $this->barbeiroId(), 'servico_nome' => 'Corte', 'data' => now()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado',
        ]);

        $this->postJson('/api/comandas', ['agendamentoId' => $ag->id])->assertCreated();
        $this->postJson('/api/comandas', ['agendamentoId' => $ag->id])->assertOk(); // reaproveita

        $this->assertDatabaseCount('comandas', 1);
    }

    public function test_lanca_produto_baixa_estoque(): void
    {
        $c = $this->cliente();
        $p = $this->produto(['quantidade' => 10]);
        $comanda = $this->comandaAberta($c);

        $this->postJson("/api/comandas/{$comanda->id}/itens", ['tipo' => 'produto', 'produtoId' => $p->id, 'quantidade' => 3])
            ->assertCreated()
            ->assertJsonFragment(['nome' => 'Pomada', 'tipo' => 'produto', 'quantidade' => 3]);

        $this->assertSame(7, $p->fresh()->quantidade);
    }

    public function test_produto_sem_estoque_suficiente_recusa(): void
    {
        $c = $this->cliente();
        $p = $this->produto(['quantidade' => 2]);
        $comanda = $this->comandaAberta($c);

        $this->postJson("/api/comandas/{$comanda->id}/itens", ['tipo' => 'produto', 'produtoId' => $p->id, 'quantidade' => 5])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('produtoId');

        $this->assertSame(2, $p->fresh()->quantidade);
    }

    public function test_remover_item_produto_devolve_ao_estoque(): void
    {
        $c = $this->cliente();
        $p = $this->produto(['quantidade' => 10]);
        $comanda = $this->comandaAberta($c);

        $resp = $this->postJson("/api/comandas/{$comanda->id}/itens", ['tipo' => 'produto', 'produtoId' => $p->id, 'quantidade' => 4])
            ->assertCreated();
        $this->assertSame(6, $p->fresh()->quantidade);

        $itemId = $resp->json('itens.0.id');
        $this->deleteJson("/api/comandas/{$comanda->id}/itens/{$itemId}")->assertOk();

        $this->assertSame(10, $p->fresh()->quantidade);
    }

    public function test_nao_lanca_item_em_comanda_fechada(): void
    {
        $c = $this->cliente();
        $s = $this->servico();
        $comanda = $this->comandaAberta($c);
        $comanda->update(['status' => 'fechada']);

        $this->postJson("/api/comandas/{$comanda->id}/itens", ['tipo' => 'servico', 'servicoId' => $s->id])
            ->assertStatus(422);
    }

    private function comandaComTotal(Cliente $c, float $valor): Comanda
    {
        $comanda = $this->comandaAberta($c);
        $comanda->itens()->create(['nome' => 'Corte', 'tipo' => 'servico', 'quantidade' => 1, 'valor' => $valor, 'coberto' => false]);

        return $comanda;
    }

    public function test_pagar_uma_forma_fecha_a_comanda(): void
    {
        $comanda = $this->comandaComTotal($this->cliente(), 55);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", ['pagamentos' => [['forma' => 'pix', 'valor' => 55]]])
            ->assertOk()
            ->assertJsonFragment(['status' => 'fechada']);

        $this->assertDatabaseHas('comanda_pagamentos', ['comanda_id' => $comanda->id, 'forma' => 'pix']);
    }

    public function test_pagar_dividido_em_duas_formas(): void
    {
        $comanda = $this->comandaComTotal($this->cliente(), 100);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", [
            'pagamentos' => [['forma' => 'pix', 'valor' => 60], ['forma' => 'dinheiro', 'valor' => 40]],
        ])->assertOk();

        $this->assertSame('fechada', $comanda->fresh()->status);
        $this->assertDatabaseCount('comanda_pagamentos', 2);
    }

    public function test_pagar_com_credito_debita_o_saldo(): void
    {
        $c = $this->cliente(['creditos' => 50]);
        $comanda = $this->comandaComTotal($c, 55);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", [
            'pagamentos' => [['forma' => 'credito', 'valor' => 50], ['forma' => 'pix', 'valor' => 5]],
        ])->assertOk();

        $this->assertEquals(0.0, (float) $c->fresh()->creditos);
    }

    public function test_soma_diferente_do_total_recusa(): void
    {
        $comanda = $this->comandaComTotal($this->cliente(), 55);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", ['pagamentos' => [['forma' => 'pix', 'valor' => 40]]])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('pagamentos');

        $this->assertSame('aberta', $comanda->fresh()->status);
    }

    public function test_credito_acima_do_saldo_recusa(): void
    {
        $c = $this->cliente(['creditos' => 10]);
        $comanda = $this->comandaComTotal($c, 55);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", ['pagamentos' => [['forma' => 'credito', 'valor' => 55]]])
            ->assertStatus(422);

        $this->assertSame('aberta', $comanda->fresh()->status);
        $this->assertEquals(10.0, (float) $c->fresh()->creditos);
    }
}

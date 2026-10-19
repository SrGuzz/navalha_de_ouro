<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\ComandaController;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\ComandaPagamento;
use App\Models\Produto;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Sanctum;
use RuntimeException;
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

    public function test_binding_lido_antes_do_pagamento_nao_permite_liquidar_duas_vezes(): void
    {
        $cliente = $this->cliente(['creditos' => 50]);
        $comanda = $this->comandaComTotal($cliente, 24.56);
        // Simula a segunda requisição já resolvida enquanto a primeira ainda paga.
        $bindingAntigo = Comanda::findOrFail($comanda->id);
        $pagamentos = [['forma' => 'credito', 'valor' => 24.56]];

        $this->postJson("/api/comandas/{$comanda->id}/pagar", compact('pagamentos'))->assertOk();

        try {
            app(ComandaController::class)->pagar(Request::create('/', 'POST', compact('pagamentos')), $bindingAntigo);
            $this->fail('A segunda liquidação deve recusar a comanda já fechada.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey('comanda', $exception->errors());
        }

        $this->assertDatabaseCount('comanda_pagamentos', 1);
        $this->assertSame('fechada', $comanda->fresh()->status);
        $this->assertEquals(25.44, (float) $cliente->fresh()->creditos);
    }

    public function test_retry_http_preserva_pagamento_dividido_com_centavos(): void
    {
        $comanda = $this->comandaComTotal($this->cliente(), 24.56);
        $pagamentos = [['forma' => 'dinheiro', 'valor' => 10], ['forma' => 'pix', 'valor' => 14.56]];

        $this->postJson("/api/comandas/{$comanda->id}/pagar", compact('pagamentos'))->assertOk();
        $fechadaEm = $comanda->fresh()->fechada_em;
        $this->postJson("/api/comandas/{$comanda->id}/pagar", compact('pagamentos'))
            ->assertUnprocessable()->assertJsonValidationErrorFor('comanda');

        $this->assertDatabaseCount('comanda_pagamentos', 2);
        $this->assertEqualsWithDelta(24.56, $comanda->pagamentos()->sum('valor'), 0.00001);
        $this->assertTrue($fechadaEm->equalTo($comanda->fresh()->fechada_em));
        $this->assertDatabaseHas('comanda_pagamentos', ['comanda_id' => $comanda->id, 'forma' => 'dinheiro', 'valor' => 10, 'caixa_id' => null]);
        $this->assertDatabaseHas('comanda_pagamentos', ['comanda_id' => $comanda->id, 'forma' => 'pix', 'valor' => 14.56]);
    }

    public function test_duas_comandas_nao_reutilizam_creditos_ja_gastos(): void
    {
        $cliente = $this->cliente(['creditos' => 40]);
        $primeira = $this->comandaComTotal($cliente, 30);
        $segunda = $this->comandaComTotal($cliente, 30);
        $pagamentos = [['forma' => 'credito', 'valor' => 30]];

        $this->postJson("/api/comandas/{$primeira->id}/pagar", compact('pagamentos'))->assertOk();
        $this->postJson("/api/comandas/{$segunda->id}/pagar", compact('pagamentos'))
            ->assertUnprocessable()->assertJsonValidationErrorFor('pagamentos');

        $this->assertSame('aberta', $segunda->fresh()->status);
        $this->assertDatabaseCount('comanda_pagamentos', 1);
        $this->assertEquals(10, (float) $cliente->fresh()->creditos);
    }

    public function test_falha_apos_primeiro_pagamento_reverte_liquidacao_inteira(): void
    {
        $cliente = $this->cliente(['creditos' => 20]);
        $comanda = $this->comandaComTotal($cliente, 24.56);
        $dispatcher = ComandaPagamento::getEventDispatcher();
        ComandaPagamento::setEventDispatcher(clone $dispatcher);
        ComandaPagamento::created(function () {
            throw new RuntimeException('Falha após inserir pagamento');
        });

        try {
            app(ComandaController::class)->pagar(Request::create('/', 'POST', [
                'pagamentos' => [['forma' => 'credito', 'valor' => 20], ['forma' => 'pix', 'valor' => 4.56]],
            ]), $comanda);
            $this->fail('A falha simulada deve interromper a liquidação.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Falha após inserir pagamento', $exception->getMessage());
        } finally {
            ComandaPagamento::setEventDispatcher($dispatcher);
        }

        $this->assertDatabaseCount('comanda_pagamentos', 0);
        $this->assertSame('aberta', $comanda->fresh()->status);
        $this->assertNull($comanda->fresh()->fechada_em);
        $this->assertEquals(20, (float) $cliente->fresh()->creditos);
    }

    public function test_falha_apos_debitar_creditos_reverte_pagamentos_saldo_e_fechamento(): void
    {
        $cliente = $this->cliente(['creditos' => 30]);
        $comanda = $this->comandaComTotal($cliente, 24.56);
        $dispatcher = Comanda::getEventDispatcher();
        Comanda::setEventDispatcher(clone $dispatcher);
        Comanda::updating(function (Comanda $comanda) use ($cliente) {
            $this->assertEqualsWithDelta(5.44, (float) $cliente->fresh()->creditos, 0.00001);
            $this->assertSame(1, $comanda->pagamentos()->count());
            throw new RuntimeException('Falha após debitar créditos');
        });

        try {
            app(ComandaController::class)->pagar(Request::create('/', 'POST', [
                'pagamentos' => [['forma' => 'credito', 'valor' => 24.56]],
            ]), $comanda);
            $this->fail('A falha simulada deve interromper a liquidação.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Falha após debitar créditos', $exception->getMessage());
        } finally {
            Comanda::setEventDispatcher($dispatcher);
        }

        $this->assertDatabaseCount('comanda_pagamentos', 0);
        $this->assertSame('aberta', $comanda->fresh()->status);
        $this->assertNull($comanda->fresh()->fechada_em);
        $this->assertEquals(30, (float) $cliente->fresh()->creditos);
    }

    public function test_liquidacao_sem_pagamentos_exige_itens_cobertos(): void
    {
        $comanda = $this->comandaAberta($this->cliente());
        $this->postJson("/api/comandas/{$comanda->id}/pagar", ['pagamentos' => []])
            ->assertUnprocessable()->assertJsonValidationErrorFor('pagamentos');

        $item = $comanda->itens()->create([
            'nome' => 'Corte pelo plano', 'tipo' => 'servico', 'quantidade' => 1, 'valor' => 55, 'coberto' => true,
        ]);
        $this->postJson("/api/comandas/{$comanda->id}/pagar", ['pagamentos' => []])->assertOk();

        $this->assertSame('fechada', $comanda->fresh()->status);
        $this->assertDatabaseCount('comanda_pagamentos', 0);
        $this->assertTrue($item->fresh()->coberto);
    }

    public function test_cliente_nao_pode_liquidar_comanda_pelo_painel(): void
    {
        $cliente = $this->cliente(['creditos' => 50]);
        $comanda = $this->comandaComTotal($cliente, 24.56);
        Sanctum::actingAs($cliente);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", [
            'pagamentos' => [['forma' => 'credito', 'valor' => 24.56]],
        ])->assertForbidden();

        $this->assertSame('aberta', $comanda->fresh()->status);
        $this->assertDatabaseCount('comanda_pagamentos', 0);
        $this->assertEquals(50, (float) $cliente->fresh()->creditos);
    }

    public function test_nao_liquida_comanda_de_outro_tenant(): void
    {
        $outroTenant = $this->criarTenant('outro-pdv', 'outropdv');
        $this->comoTenant($outroTenant);
        $cliente = $this->cliente(['creditos' => 50]);
        $comanda = $this->comandaComTotal($cliente, 24.56);
        $this->comoTenant($this->tenant);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", [
            'pagamentos' => [['forma' => 'credito', 'valor' => 24.56]],
        ])->assertNotFound();

        $this->comoTenant($outroTenant);
        $this->assertSame('aberta', $comanda->fresh()->status);
        $this->assertDatabaseCount('comanda_pagamentos', 0);
        $this->assertEquals(50, (float) $cliente->fresh()->creditos);
    }
}

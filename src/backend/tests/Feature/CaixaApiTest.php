<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\Comanda;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CaixaApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    private function comandaComItem(float $valor): Comanda
    {
        $c = Cliente::create([
            'id' => (string) Str::ulid(), 'nome' => 'Cliente',
            'cliente_desde' => now()->toDateString(), 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
        $comanda = Comanda::create([
            'numero' => '1', 'cliente_id' => $c->id, 'cliente_nome' => $c->nome, 'barbeiro_nome' => '—', 'status' => 'aberta',
        ]);
        $comanda->itens()->create(['nome' => 'Corte', 'tipo' => 'servico', 'quantidade' => 1, 'valor' => $valor, 'coberto' => false]);

        return $comanda;
    }

    public function test_sem_caixa_retorna_fechado(): void
    {
        $this->getJson('/api/caixa')->assertOk()->assertJsonFragment(['aberto' => false]);
    }

    public function test_abre_caixa(): void
    {
        $this->postJson('/api/caixa/abrir', ['valorInicial' => 100])
            ->assertCreated()
            ->assertJsonFragment(['aberto' => true, 'valorInicial' => 100]);

        $this->assertDatabaseHas('caixas', ['status' => 'aberto']);
    }

    public function test_nao_abre_dois_caixas(): void
    {
        $this->postJson('/api/caixa/abrir', ['valorInicial' => 100])->assertCreated();
        $this->postJson('/api/caixa/abrir', ['valorInicial' => 50])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('caixa');
    }

    public function test_pagamento_entra_no_resumo_do_caixa(): void
    {
        $this->postJson('/api/caixa/abrir', ['valorInicial' => 100])->assertCreated();

        $pix = $this->comandaComItem(55);
        $this->postJson("/api/comandas/{$pix->id}/pagar", ['pagamentos' => [['forma' => 'pix', 'valor' => 55]]])->assertOk();

        $dinheiro = $this->comandaComItem(30);
        $this->postJson("/api/comandas/{$dinheiro->id}/pagar", ['pagamentos' => [['forma' => 'dinheiro', 'valor' => 30]]])->assertOk();

        $this->getJson('/api/caixa')->assertOk()
            ->assertJsonPath('totais.pix', 55)
            ->assertJsonPath('totais.dinheiro', 30)
            ->assertJsonPath('totais.total', 85)
            // Dinheiro esperado = inicial (100) + dinheiro recebido (30).
            ->assertJsonPath('dinheiroEsperado', 130);
    }

    public function test_sangria_reduz_o_dinheiro_esperado(): void
    {
        $this->postJson('/api/caixa/abrir', ['valorInicial' => 200])->assertCreated();

        $this->postJson('/api/caixa/movimento', ['tipo' => 'sangria', 'valor' => 50, 'motivo' => 'Troco'])->assertCreated();

        $this->getJson('/api/caixa')->assertOk()
            ->assertJsonPath('sangrias', 50)
            ->assertJsonPath('dinheiroEsperado', 150);
    }

    public function test_fechar_calcula_a_diferenca(): void
    {
        $this->postJson('/api/caixa/abrir', ['valorInicial' => 100])->assertCreated();

        // Conta R$ 90, esperava R$ 100 → diferença -10 (falta).
        $this->postJson('/api/caixa/fechar', ['valorInformado' => 90])
            ->assertOk()
            ->assertJsonPath('valorEsperado', 100)
            ->assertJsonPath('diferenca', -10);

        $this->assertDatabaseHas('caixas', ['status' => 'fechado']);
    }
}

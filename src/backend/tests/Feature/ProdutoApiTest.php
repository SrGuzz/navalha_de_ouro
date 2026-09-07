<?php

namespace Tests\Feature;

use App\Models\Produto;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProdutoApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    private function criarProduto(array $overrides = []): Produto
    {
        return Produto::create(array_merge([
            'nome' => 'Pomada Modeladora',
            'categoria' => 'revenda',
            'quantidade' => 10,
            'minimo' => 3,
            'custo' => 12.50,
            'venda' => 29.90,
        ], $overrides));
    }

    public function test_lista_produtos(): void
    {
        $this->criarProduto(['nome' => 'Shampoo']);

        $this->getJson('/api/produtos')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonFragment(['nome' => 'Shampoo']);
    }

    public function test_cria_produto(): void
    {
        $this->postJson('/api/produtos', [
            'nome' => 'Óleo para Barba',
            'categoria' => 'revenda',
            'quantidade' => 8,
            'minimo' => 2,
            'custo' => 15,
            'venda' => 39.90,
        ])
            ->assertCreated()
            ->assertJsonFragment(['nome' => 'Óleo para Barba', 'categoria' => 'revenda', 'quantidade' => 8]);

        $this->assertDatabaseHas('produtos', ['nome' => 'Óleo para Barba', 'tenant_id' => $this->tenant->id]);
    }

    public function test_cria_insumo_sem_venda(): void
    {
        $this->postJson('/api/produtos', [
            'nome' => 'Lâmina',
            'categoria' => 'insumo',
            'quantidade' => 100,
            'minimo' => 20,
            'custo' => 0.50,
            'venda' => null,
        ])->assertCreated()->assertJsonMissing(['venda' => 0]);

        $this->assertDatabaseHas('produtos', ['nome' => 'Lâmina', 'venda' => null]);
    }

    public function test_recusa_produto_sem_nome(): void
    {
        $this->postJson('/api/produtos', ['categoria' => 'revenda'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('nome');
    }

    public function test_recusa_categoria_invalida(): void
    {
        $this->postJson('/api/produtos', ['nome' => 'X Produto', 'categoria' => 'outra'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('categoria');
    }

    public function test_edita_campos_do_produto(): void
    {
        $p = $this->criarProduto();

        $this->patchJson("/api/produtos/{$p->id}", [
            'nome' => 'Pomada Matte',
            'categoria' => 'insumo',
            'minimo' => 5,
            'custo' => 18.90,
            'venda' => 34.90,
        ])
            ->assertOk()
            ->assertJsonFragment(['nome' => 'Pomada Matte', 'categoria' => 'insumo', 'minimo' => 5]);
    }

    public function test_entrada_de_estoque_soma_quantidade(): void
    {
        $p = $this->criarProduto(['quantidade' => 10]);

        // É como a tela de "Entrada de estoque" faz: PATCH com a nova quantidade.
        $this->patchJson("/api/produtos/{$p->id}", ['quantidade' => 15])
            ->assertOk()
            ->assertJsonFragment(['quantidade' => 15]);

        $this->assertSame(15, $p->fresh()->quantidade);
    }

    public function test_remove_produto(): void
    {
        $p = $this->criarProduto();

        $this->deleteJson("/api/produtos/{$p->id}")->assertNoContent();

        $this->assertDatabaseMissing('produtos', ['id' => $p->id]);
    }
}

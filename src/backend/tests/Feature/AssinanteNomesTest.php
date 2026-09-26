<?php

namespace Tests\Feature;

use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\Plano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Nome do cliente e do plano na assinatura vêm do cadastro (sem cópia). */
class AssinanteNomesTest extends TestCase
{
    use RefreshDatabase;

    public function test_lista_ordenada_pelo_nome_atual_e_reflete_renomeacoes(): void
    {
        $this->atuarComoDono();
        $plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 129, 'ciclo' => 'mensal']);
        $bruno = Cliente::factory()->create(['nome' => 'Bruno']);
        $ana = Cliente::factory()->create(['nome' => 'Ana']);
        foreach ([$bruno, $ana] as $cliente) {
            Assinatura::create(['cliente_id' => $cliente->id, 'plano_id' => $plano->id, 'status' => 'ativo']);
        }

        $this->getJson('/api/assinantes')->assertOk()
            ->assertJsonPath('0.clienteNome', 'Ana')
            ->assertJsonPath('1.clienteNome', 'Bruno')
            ->assertJsonPath('0.planoNome', 'Plano Clube');

        $ana->update(['nome' => 'Carla']);
        $plano->update(['nome' => 'Plano Ouro']);

        $this->getJson('/api/assinantes')->assertOk()
            ->assertJsonPath('0.clienteNome', 'Bruno')
            ->assertJsonPath('1.clienteNome', 'Carla')
            ->assertJsonPath('1.planoNome', 'Plano Ouro');
    }
}

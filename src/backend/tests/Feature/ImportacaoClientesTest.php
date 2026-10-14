<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\ClienteNota;
use App\Models\TenantAuditLog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Importação de clientes por planilha: valida linha a linha, não duplica
 * telefone/e-mail, respeita o limite do plano e tem modo de simulação.
 */
class ImportacaoClientesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Cliente::create([
            'id' => 'c1', 'tenant_id' => config('tenant.default_id'), 'nome' => 'Já Existe', 'telefone' => '(11) 91111-1111',
            'email' => 'existe@example.com', 'cliente_desde' => '2025-01-01', 'visitas' => 0, 'faltas' => 0,
            'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    /** @return list<array<string, mixed>> */
    private function linhas(): array
    {
        return [
            ['linha' => 2, 'nome' => '  Bruno   Lima ', 'telefone' => '11 92222-2222', 'email' => 'Bruno@Example.com', 'observacoes' => 'Prefere sábado'],
            ['linha' => 3, 'nome' => 'Carla', 'telefone' => '+55 (21) 93333-3333', 'cpf' => '529.982.247-25'],
            ['linha' => 4, 'nome' => 'Duplicada', 'telefone' => '(11) 91111-1111'],
            ['linha' => 5, 'nome' => 'Repetida', 'telefone' => '11922222222'],
            ['linha' => 6, 'nome' => '', 'telefone' => '(11) 94444-4444'],
            ['linha' => 7, 'nome' => 'Sem Fone', 'telefone' => ''],
            ['linha' => 8, 'nome' => 'Fone Ruim', 'telefone' => '1234'],
            ['linha' => 9, 'nome' => 'Email Usado', 'telefone' => '(11) 95555-5555', 'email' => 'EXISTE@example.com'],
            ['linha' => 10, 'nome' => 'CPF Ruim', 'telefone' => '(11) 96666-6666', 'cpf' => '111.111.111-11'],
        ];
    }

    public function test_simular_nao_grava_e_explica_cada_linha_ignorada(): void
    {
        $this->atuarComo('recepcao');

        $r = $this->postJson('/api/clientes/importar', ['simular' => true, 'linhas' => $this->linhas()])->assertOk()
            ->assertJsonPath('simulado', true)
            ->assertJsonPath('criados', 2);

        $this->assertSame(1, Cliente::count());
        $this->assertSame([
            4 => 'Telefone já cadastrado.',
            5 => 'Telefone repetido na planilha (linha 2).',
            6 => 'Nome em branco ou curto demais.',
            7 => 'Sem telefone.',
            8 => 'Telefone inválido (use DDD + número).',
            9 => 'E-mail já usado por outro cliente.',
            10 => 'CPF inválido.',
        ], collect($r->json('ignorados'))->pluck('motivo', 'linha')->all());
    }

    public function test_importa_normalizando_os_dados(): void
    {
        $dono = $this->atuarComoDono();

        $this->postJson('/api/clientes/importar', ['linhas' => $this->linhas()])->assertOk()->assertJsonPath('criados', 2);

        $bruno = Cliente::where('nome', 'Bruno Lima')->sole();
        $this->assertSame('(11) 92222-2222', $bruno->telefone);
        $this->assertSame('bruno@example.com', $bruno->email);
        // A observação da planilha vira uma nota da equipe, em nome de quem importou.
        $nota = ClienteNota::where('cliente_id', $bruno->id)->sole();
        $this->assertSame(['Prefere sábado', $dono->name, false], [$nota->texto, $nota->autor_nome, $nota->privada]);
        $this->assertNull($bruno->password);
        $this->assertSame('52998224725', Cliente::where('nome', 'Carla')->sole()->cpf);
        $this->assertSame('(21) 93333-3333', Cliente::where('nome', 'Carla')->sole()->telefone);
        $this->assertTrue(TenantAuditLog::where('action', 'clients_imported')->exists());

        // Reimportar a mesma planilha não duplica ninguém.
        $this->postJson('/api/clientes/importar', ['linhas' => $this->linhas()])->assertOk()->assertJsonPath('criados', 0);
        $this->assertSame(3, Cliente::count());
    }

    public function test_respeita_o_limite_de_clientes_do_plano(): void
    {
        $this->planoSaas(['max_clients' => 2]);
        $this->atuarComoDono();

        $r = $this->postJson('/api/clientes/importar', ['linhas' => $this->linhas()])->assertOk()->assertJsonPath('criados', 1);

        $this->assertSame(2, Cliente::count());
        $this->assertContains('Limite de clientes do plano atingido.', collect($r->json('ignorados'))->pluck('motivo')->all());
    }

    public function test_barbeiro_e_cliente_nao_importam(): void
    {
        $this->atuarComo('barbeiro');
        $this->postJson('/api/clientes/importar', ['linhas' => $this->linhas()])->assertForbidden();

        Sanctum::actingAs(Cliente::find('c1'), ['*']);
        $this->postJson('/api/clientes/importar', ['linhas' => $this->linhas()])->assertForbidden();
        $this->assertSame(1, Cliente::count());
    }

    public function test_lote_grande_demais_e_recusado(): void
    {
        $this->atuarComoDono();
        $linhas = array_map(fn ($i) => ['linha' => $i, 'nome' => "C {$i}", 'telefone' => '(11) 97777-7777'], range(1, 501));

        $this->postJson('/api/clientes/importar', ['linhas' => $linhas])->assertStatus(422)->assertJsonValidationErrorFor('linhas');
    }
}

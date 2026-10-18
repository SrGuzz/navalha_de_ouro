<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Plano;
use App\Models\Produto;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class NotificacaoApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        foreach (['dono', 'gerente', 'barbeiro', 'recepcao', 'cliente'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $this->garantirBarbeiro();
        $this->garantirCliente('c1');
        Plano::create(['id' => 'plano-clube', 'nome' => 'Plano Clube', 'preco_mensal' => 129, 'ciclo' => 'mensal']);
    }

    private function agendamento(array $o = []): Agendamento
    {
        return Agendamento::create(array_merge([
            'id' => (string) Str::ulid(),
            'cliente_id' => 'c1',
            'cliente_nome' => 'Cliente Teste',
            'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte',
            'data' => now()->addDay()->toDateString(),
            'inicio_min' => 600,
            'duracao_min' => 45,
            'status' => 'agendado',
        ], $o));
    }

    private function inadimplente(string $nome): void
    {
        $cliente = $this->garantirCliente('c-'.Str::slug($nome), ['nome' => $nome]);
        Assinatura::create([
            'id' => (string) Str::ulid(),
            'cliente_id' => $cliente->id,
            'plano_id' => 'plano-clube',
            'status' => 'inadimplente',
        ]);
    }

    public function test_dono_recebe_boas_vindas_nos_primeiros_dias(): void
    {
        $dono = $this->atuarComoDono();

        $boasVindas = collect($this->getJson('/api/notificacoes')->assertOk()->json())->firstWhere('tipo', 'boas_vindas');
        $this->assertSame('boas-vindas:'.$dono->id, $boasVindas['id']);
        $this->assertStringStartsWith('Boas-vindas à AW Code!', $boasVindas['texto']);
        $this->assertSame('/admin/primeiros-passos', $boasVindas['link']); // ainda sem serviço/horário

        // Equipe não recebe; depois de 30 dias, o dono também não.
        $this->atuarComo('gerente');
        $this->assertNotContains('boas_vindas', array_column($this->getJson('/api/notificacoes')->json(), 'tipo'));
        $this->travelTo(now()->addDays(31));
        $this->actingAs($dono, 'sanctum');
        $this->assertNotContains('boas_vindas', array_column($this->getJson('/api/notificacoes')->json(), 'tipo'));
    }

    public function test_dono_ve_agendamento_estoque_e_inadimplencia(): void
    {
        $this->atuarComoDono();
        $this->agendamento(['cliente_nome' => 'João Silva']);
        Produto::create(['nome' => 'Lâmina', 'categoria' => 'insumo', 'quantidade' => 1, 'minimo' => 5, 'custo' => 1]);
        $this->inadimplente('Carlos Menezes');

        $resp = $this->getJson('/api/notificacoes')->assertOk();

        $resp->assertJsonFragment(['tipo' => 'estoque']);
        $resp->assertJsonFragment(['tipo' => 'assinatura']);
        // Nome do cliente e do plano vêm do cadastro (não há mais cópia na assinatura).
        $this->assertStringContainsString('Carlos Menezes (Plano Clube)', json_encode($resp->json(), JSON_UNESCAPED_UNICODE));
        $tipos = array_column($resp->json(), 'tipo');
        $this->assertContains('agendamento', $tipos);
        // O texto do agendamento traz o nome do cliente.
        $this->assertStringContainsString('João Silva', json_encode($resp->json(), JSON_UNESCAPED_UNICODE));
    }

    public function test_agendamento_antigo_nao_aparece(): void
    {
        $this->atuarComoDono();
        $a = $this->agendamento(['cliente_nome' => 'Antigo Cliente']);
        // Criado há 3 dias → fora da janela de 48h.
        DB::table('agendamentos')->where('id', $a->id)->update(['created_at' => now()->subDays(3)]);

        $resp = $this->getJson('/api/notificacoes')->assertOk();
        $this->assertStringNotContainsString('Antigo Cliente', json_encode($resp->json()));
    }

    public function test_barbeiro_nao_ve_estoque_nem_inadimplencia(): void
    {
        $user = $this->atuarComo('barbeiro');
        $agendamento = $this->agendamento(['cliente_nome' => 'Cliente do Barbeiro']);
        $user->forceFill(['barbeiro_id' => $agendamento->barbeiro_id])->save();
        Produto::create(['nome' => 'Cera', 'categoria' => 'revenda', 'quantidade' => 0, 'minimo' => 3, 'custo' => 5]);
        $this->inadimplente('Devedor');

        $resp = $this->getJson('/api/notificacoes')->assertOk();

        $tipos = array_column($resp->json(), 'tipo');
        $this->assertContains('agendamento', $tipos);
        $this->assertNotContains('estoque', $tipos);
        $this->assertNotContains('assinatura', $tipos);
    }

    public function test_cliente_nao_acessa(): void
    {
        // Sem sessão de staff → 401 (rota é tenant_staff).
        $this->getJson('/api/notificacoes')->assertUnauthorized();
    }
}

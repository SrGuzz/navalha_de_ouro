<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Cliente;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Autorização do PAINEL: os endpoints operacionais exigem FUNCIONÁRIO do tenant
 * (nunca anônimo nem cliente); parte é restrita ao DONO. Endpoints "duais"
 * (agenda/ficha do cliente) só deixam o cliente ver o PRÓPRIO recurso.
 */
class PainelAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    private function cliente(string $id, string $nome, string $tel): Cliente
    {
        return app(CurrentTenant::class)->run($this->tenant, fn () => Cliente::create([
            'id' => $id, 'tenant_id' => 'x', 'nome' => $nome, 'telefone' => $tel,
            'cliente_desde' => '2024-01-01',
        ]));
    }

    public function test_anonimo_nao_acessa_o_painel(): void
    {
        $this->getJson('/api/dashboard')->assertUnauthorized(); // 401
    }

    public function test_cliente_nao_acessa_o_painel(): void
    {
        Sanctum::actingAs($this->cliente('c1', 'Thiago', '(11) 90000-0001'));

        $this->getJson('/api/dashboard')->assertForbidden(); // 403
        $this->getJson('/api/clientes')->assertForbidden();
        $this->getJson('/api/usuarios')->assertForbidden();
    }

    public function test_token_de_funcionario_de_outro_tenant_e_rejeitado(): void
    {
        // Usuário + token do tenant B.
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $tokenB = app(CurrentTenant::class)->run($tenantB, function () {
            \Spatie\Permission\Models\Role::findOrCreate('dono', 'web');
            $u = \App\Models\User::factory()->create();
            $u->syncRoles(['dono']);

            return $u->createToken('t')->plainTextToken;
        });

        // Requisição no tenant A (contexto do teste) com o token de B → negado.
        $status = $this->withToken($tokenB)->getJson('/api/dashboard')->getStatusCode();
        $this->assertContains($status, [401, 403], "esperava 401/403, veio {$status}");
    }

    public function test_perfil_sem_permissao_nao_acessa_rota_do_dono(): void
    {
        $this->atuarComo('recepcao');

        // Operacional (qualquer funcionário) → ok.
        $this->getJson('/api/clientes')->assertOk();
        // Sensível (só dono) → 403.
        $this->getJson('/api/usuarios')->assertForbidden();
    }

    public function test_rbac_por_perfil_no_painel(): void
    {
        // Gerente: gestão (dashboard/estoque) sim; usuários (dono) não.
        $this->atuarComo('gerente');
        $this->getJson('/api/dashboard')->assertOk();
        $this->getJson('/api/produtos')->assertOk();
        $this->getJson('/api/usuarios')->assertForbidden();

        // Recepção: caixa sim; dashboard e estoque não.
        $this->atuarComo('recepcao');
        $this->getJson('/api/comandas')->assertOk();
        $this->getJson('/api/dashboard')->assertForbidden();
        $this->getJson('/api/produtos')->assertForbidden();

        // Barbeiro: clientes sim; caixa, estoque e dashboard não.
        $this->atuarComo('barbeiro');
        $this->getJson('/api/clientes')->assertOk();
        $this->getJson('/api/comandas')->assertForbidden();
        $this->getJson('/api/produtos')->assertForbidden();
        $this->getJson('/api/dashboard')->assertForbidden();
    }

    public function test_dono_acessa_rotas_sensiveis(): void
    {
        $this->atuarComoDono();

        $this->getJson('/api/usuarios')->assertOk();
        $this->getJson('/api/dashboard')->assertOk();
    }

    public function test_cliente_so_ve_a_propria_ficha(): void
    {
        $eu = $this->cliente('c1', 'Eu Mesmo', '(11) 90000-0001');
        $outro = $this->cliente('c2', 'Outro Cliente', '(11) 90000-0002');
        Sanctum::actingAs($eu);

        $this->getJson("/api/clientes/{$eu->id}")->assertOk()->assertJsonFragment(['id' => 'c1']);
        $this->getJson("/api/clientes/{$outro->id}")->assertForbidden();
    }

    public function test_cliente_nao_altera_agendamento_de_outro(): void
    {
        $eu = $this->cliente('c1', 'Eu', '(11) 90000-0001');
        $outro = $this->cliente('c2', 'Outro', '(11) 90000-0002');
        $this->garantirBarbeiro();
        $agOutro = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::create([
            'id' => 'ag2', 'cliente_id' => $outro->id, 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => '2030-01-01', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]));
        Sanctum::actingAs($eu);

        $this->patchJson("/api/agendamentos/{$agOutro->id}", ['status' => 'cancelado'])->assertForbidden();
    }

    public function test_cliente_ve_ocupacao_do_dia_sem_dados_pessoais(): void
    {
        $eu = $this->cliente('c1', 'Eu', '(11) 90000-0001');
        $outro = $this->cliente('c2', 'Fulano Secreto', '(11) 90000-0002');
        $this->garantirBarbeiro();
        app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::create([
            'id' => 'ag2', 'cliente_id' => $outro->id, 'cliente_nome' => 'Fulano Secreto', 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => '2030-01-01', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]));
        Sanctum::actingAs($eu);

        // O wizard vê a OCUPAÇÃO do dia (para montar a grade), mas NUNCA o nome de
        // terceiros nem o cliente_id deles.
        $resp = $this->getJson('/api/agendamentos?data=2030-01-01')->assertOk();
        $resp->assertJsonFragment(['barbeiroId' => 'b1', 'inicioMin' => 600]);
        $resp->assertJsonMissing(['clienteNome' => 'Fulano Secreto']);
        $this->assertStringNotContainsString('Fulano Secreto', $resp->getContent());
    }
}

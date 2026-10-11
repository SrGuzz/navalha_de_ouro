<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Busca do topo do painel: clientes, agendamentos e comandas da barbearia,
 * poucos de cada, respeitando o que cada perfil enxerga.
 */
class BuscaTest extends TestCase
{
    use RefreshDatabase;

    private const HOJE = '2026-07-14';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));

        foreach ([['b1', 'Rafael'], ['b2', 'Diego']] as [$id, $nome]) {
            Barbeiro::create([
                'id' => $id, 'tenant_id' => $this->tenant->id, 'nome' => $nome, 'iniciais' => 'XX', 'cor' => '#000', 'especialidades' => 'x',
                'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
                'dias_trabalho' => [1, 2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
            ]);
        }
    }

    private function buscar(string $q)
    {
        return $this->getJson('/api/busca?q='.urlencode($q));
    }

    private function agendamento(string $cliente, string $data, string $barbeiro = 'b1', string $servico = 'Corte'): Agendamento
    {
        return Agendamento::create([
            'tenant_id' => $this->tenant->id, 'cliente_nome' => $cliente, 'servico_nome' => $servico,
            'barbeiro_id' => $barbeiro, 'data' => $data, 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
        ]);
    }

    public function test_acha_clientes_por_nome_email_e_telefone_sem_mascara(): void
    {
        Cliente::factory()->create(['nome' => 'Thiago Prado', 'telefone' => '(11) 97430-8821', 'email' => 'thiago@exemplo.com']);
        Cliente::factory()->create(['nome' => 'Pedro Zanetti', 'telefone' => '(31) 99999-0000', 'email' => 'pz@exemplo.com']);
        $this->atuarComoDono();

        $this->buscar('thiago')->assertOk()->assertJsonCount(1, 'clientes')
            ->assertJsonPath('clientes.0.nome', 'Thiago Prado')->assertJsonPath('clientes.0.telefone', '(11) 97430-8821');
        $this->buscar('PZ@EXEMPLO')->assertOk()->assertJsonPath('clientes.0.nome', 'Pedro Zanetti');
        // Digitado com ou sem a máscara.
        $this->buscar('974308821')->assertOk()->assertJsonPath('clientes.0.nome', 'Thiago Prado');
        $this->buscar('97430-88')->assertOk()->assertJsonPath('clientes.0.nome', 'Thiago Prado');
    }

    public function test_menos_de_dois_caracteres_nao_busca_e_curinga_vale_como_texto(): void
    {
        Cliente::factory()->create(['nome' => 'Ana Lima']);
        $this->atuarComoDono();

        $this->buscar('a')->assertOk()->assertJson(['clientes' => [], 'agendamentos' => [], 'comandas' => []]);
        $this->buscar('%%')->assertOk()->assertJsonCount(0, 'clientes');
        $this->buscar('__')->assertOk()->assertJsonCount(0, 'clientes');
        $this->getJson('/api/busca')->assertStatus(422);
    }

    public function test_agendamentos_proximos_primeiro_depois_os_que_passaram(): void
    {
        $this->agendamento('Carlos Souza', '2026-07-10'); // passou
        $this->agendamento('Carlos Souza', '2026-07-20');
        $this->agendamento('Carlos Souza', '2026-07-15');
        $this->agendamento('Carlos Souza', '2026-01-01'); // fora da janela
        $this->agendamento('Outro', '2026-07-16', 'b1', 'Barba do Carlos');
        $this->atuarComoDono();

        $resp = $this->buscar('carlos')->assertOk();
        $this->assertSame(['2026-07-15', '2026-07-16', '2026-07-20', '2026-07-10'], array_column($resp->json('agendamentos'), 'data'));
        $resp->assertJsonPath('agendamentos.0.barbeiroNome', 'Rafael')->assertJsonPath('agendamentos.0.inicioMin', 600)
            ->assertJsonPath('agendamentos.0.status', 'agendado');
    }

    public function test_barbeiro_so_acha_os_proprios_atendimentos_e_nao_ve_comandas(): void
    {
        $this->agendamento('Carlos Souza', '2026-07-15', 'b1');
        $this->agendamento('Carlos Souza', '2026-07-16', 'b2');
        Comanda::create(['tenant_id' => $this->tenant->id, 'numero' => '7', 'cliente_nome' => 'Carlos Souza', 'barbeiro_nome' => 'Diego', 'status' => 'aberta']);

        $barbeiro = $this->atuarComo('barbeiro');
        $barbeiro->forceFill(['barbeiro_id' => 'b2'])->save();

        $this->buscar('carlos')->assertOk()->assertJsonCount(1, 'agendamentos')
            ->assertJsonPath('agendamentos.0.barbeiroNome', 'Diego')->assertJsonCount(0, 'comandas');

        // Sem profissional vinculado, nenhum atendimento.
        $barbeiro->forceFill(['barbeiro_id' => null])->save();
        $this->buscar('carlos')->assertOk()->assertJsonCount(0, 'agendamentos');
    }

    public function test_comandas_por_numero_ou_cliente_abertas_primeiro(): void
    {
        Comanda::create(['tenant_id' => $this->tenant->id, 'numero' => '#0147', 'cliente_nome' => 'Samuel Braga', 'barbeiro_nome' => 'Rafael', 'status' => 'aberta']);
        Comanda::create(['tenant_id' => $this->tenant->id, 'numero' => '12', 'cliente_nome' => 'Samuel Braga', 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => now()->subDays(2)]);
        Comanda::create(['tenant_id' => $this->tenant->id, 'numero' => '13', 'cliente_nome' => 'Samuel Braga', 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => now()->subDays(45)]);
        $this->atuarComo('recepcao');

        $resp = $this->buscar('samuel')->assertOk()->assertJsonCount(2, 'comandas');
        $this->assertSame(['aberta', 'fechada'], array_column($resp->json('comandas'), 'status'));
        $this->buscar('147')->assertOk()->assertJsonPath('comandas.0.numero', '#0147');
        $this->buscar('#0147')->assertOk()->assertJsonCount(1, 'comandas');
        $this->buscar('012')->assertOk()->assertJsonPath('comandas.0.numero', '12');
    }

    public function test_so_a_propria_barbearia_e_so_a_equipe(): void
    {
        $outra = $this->criarTenant('tenant-b', 'outrabarbearia');
        app(CurrentTenant::class)->run($outra, fn () => Cliente::factory()->create(['nome' => 'Thiago de Outra']));
        Cliente::factory()->create(['nome' => 'Thiago Prado']);

        $this->atuarComoDono();
        $this->buscar('thiago')->assertOk()->assertJsonCount(1, 'clientes')->assertJsonPath('clientes.0.nome', 'Thiago Prado');

        Sanctum::actingAs(Cliente::factory()->create(), ['*']);
        $this->buscar('thiago')->assertForbidden();
    }
}

<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\Plano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Relatórios avançados: acesso pelo plano, retenção de clientes e assinaturas. */
class RelatoriosAvancadosTest extends TestCase
{
    use RefreshDatabase;

    private const PERIODO = '/api/relatorios?de=2026-09-01&ate=2026-09-30';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-09-30 12:00:00'));
        $this->atuarComoDono();
    }

    private function visita(Cliente $c, string $data, string $status = 'concluido'): void
    {
        Agendamento::factory()->create(['cliente_id' => $c->id, 'cliente_nome' => $c->nome, 'data' => $data, 'status' => $status]);
    }

    public function test_sem_o_recurso_so_vem_os_basicos_e_a_lista_de_bloqueados(): void
    {
        $this->planoSaas(['features' => []]);

        $r = $this->getJson(self::PERIODO)->assertOk()
            ->assertJsonPath('avancado', false)
            ->assertJsonPath('bloqueados', ['clientes', 'assinaturas', 'produtos', 'noshow']);

        $this->assertNotNull($r->json('faturamento'));
        $this->assertNotNull($r->json('comissoes'));
        $this->assertNotNull($r->json('ocupacao'));
        foreach (['clientes', 'assinaturas', 'produtos', 'noshow'] as $avancado) {
            $this->assertNull($r->json($avancado), "{$avancado} não deveria vir sem o recurso");
        }
    }

    public function test_barbearia_sem_plano_nao_tem_relatorios_avancados(): void
    {
        $this->getJson(self::PERIODO)->assertOk()->assertJsonPath('avancado', false);
    }

    public function test_retencao_separa_novos_recorrentes_e_em_risco(): void
    {
        $this->planoSaas(['features' => ['advanced_reports']]);
        $novo = Cliente::factory()->create(['nome' => 'Novo Cliente']);
        $fiel = Cliente::factory()->create(['nome' => 'Cliente Fiel']);
        $sumido = Cliente::factory()->create(['nome' => 'Sumido Frequente']);
        $sumidoRaro = Cliente::factory()->create(['nome' => 'Sumido Raro']);
        $comHorario = Cliente::factory()->create(['nome' => 'Já Remarcou']);
        $antigo = Cliente::factory()->create(['nome' => 'Muito Antigo']);

        $this->visita($novo, '2026-09-10');                     // 1ª visita no período
        $this->visita($fiel, '2026-07-01');
        $this->visita($fiel, '2026-09-15');                     // voltou
        foreach (['2026-05-10', '2026-06-10', '2026-07-20'] as $d) {
            $this->visita($sumido, $d);                         // 72 dias sem vir, 3 visitas
        }
        $this->visita($sumidoRaro, '2026-08-01');               // 60 dias, 1 visita
        $this->visita($comHorario, '2026-07-25');
        $this->visita($comHorario, '2026-10-05', 'agendado');   // já tem horário: fora da lista
        $this->visita($antigo, '2026-03-01');                   // além de 120 dias: fora

        $clientes = $this->getJson(self::PERIODO)->assertOk()->assertJsonPath('avancado', true)->json('clientes');

        $this->assertSame(['1 cliente', '1 cliente', '2 clientes'], array_column($clientes['bars'], 'val'));
        $this->assertSame([
            ['Sumido Frequente', '20/07/2026', '3'],
            ['Sumido Raro', '01/08/2026', '1'],
        ], $clientes['rows']);
    }

    public function test_assinaturas_mostram_receita_mensal_e_movimento(): void
    {
        $this->planoSaas(['features' => ['advanced_reports']]);
        $clube = Plano::create(['nome' => 'Clube', 'preco_mensal' => 100, 'ciclo' => 'mensal']);
        $tri = Plano::create(['nome' => 'Trimestral', 'preco_mensal' => 90, 'ciclo' => 'trimestral']);
        $cliente = fn () => Cliente::factory()->create()->id;

        $this->travelTo(Carbon::parse('2026-08-10 10:00:00'));
        Assinatura::create(['cliente_id' => $cliente(), 'plano_id' => $tri->id, 'status' => 'ativo', 'contracted_price' => 270, 'billing_cycle' => 'trimestral']);
        Assinatura::create(['cliente_id' => $cliente(), 'plano_id' => $clube->id, 'status' => 'inadimplente', 'contracted_price' => 100, 'billing_cycle' => 'mensal']);
        $this->travelTo(Carbon::parse('2026-09-05 10:00:00'));
        Assinatura::create(['cliente_id' => $cliente(), 'plano_id' => $clube->id, 'status' => 'ativo', 'contracted_price' => 100, 'billing_cycle' => 'mensal']);
        Assinatura::create(['cliente_id' => $cliente(), 'plano_id' => $clube->id, 'status' => 'cancelado', 'contracted_price' => 100, 'billing_cycle' => 'mensal', 'canceled_at' => '2026-09-20 10:00:00']);
        $this->travelTo(Carbon::parse('2026-09-30 12:00:00'));

        $a = $this->getJson(self::PERIODO)->assertOk()->json('assinaturas');

        $this->assertSame([['Clube', 'R$ 100,00/mês'], ['Trimestral', 'R$ 90,00/mês']], array_map(fn ($b) => [$b['label'], $b['val']], $a['bars']));
        $this->assertSame([
            ['Ativas hoje', '2', 'R$ 190,00'],
            ['Novas no período', '2', 'R$ 200,00'],
            ['Canceladas no período', '1', 'R$ 100,00'],
            ['Inadimplentes hoje', '1', 'R$ 100,00'],
        ], $a['rows']);
    }
}

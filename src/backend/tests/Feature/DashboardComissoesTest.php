<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Comanda;
use App\Models\ComandaPagamento;
use App\Models\Produto;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * Dashboard e comissões calculados do banco (antes eram números fixos de
 * demonstração, iguais para toda barbearia). Hoje = terça, 14/07/2026.
 */
class DashboardComissoesTest extends TestCase
{
    use RefreshDatabase;

    private const HOJE = '2026-07-14';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));
        $t = config('tenant.default_id');

        foreach ([['b1', 'Rafael'], ['b2', 'Diego'], ['b3', 'Caio']] as [$id, $nome]) {
            Barbeiro::create([
                'id' => $id, 'tenant_id' => $t, 'nome' => $nome, 'iniciais' => 'XX', 'cor' => '#000', 'especialidades' => 'x',
                'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
                'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140, // 10h por dia
            ]);
        }
        Servico::create(['id' => 'corte', 'tenant_id' => $t, 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        Servico::create(['id' => 'barba', 'tenant_id' => $t, 'nome' => 'Barba', 'duracao_min' => 30, 'preco' => 30, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true]);
    }

    /** @param array<string, mixed> $extra */
    private function agendamento(string $barbeiro, string $data, string $status, array $extra = []): void
    {
        Agendamento::create([
            'tenant_id' => config('tenant.default_id'), 'cliente_nome' => 'X', 'servico_id' => 'corte', 'servico_nome' => 'Corte',
            'barbeiro_id' => $barbeiro, 'data' => $data, 'inicio_min' => 600, 'duracao_min' => 30, 'status' => $status, ...$extra,
        ]);
    }

    private function pagamentoNoCaixa(float $valor, string $quando): void
    {
        $this->travelTo(Carbon::parse($quando, config('tenant.timezone')));
        $comanda = Comanda::create(['numero' => '1', 'cliente_nome' => 'X', 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => now()]);
        ComandaPagamento::create(['comanda_id' => $comanda->id, 'forma' => 'pix', 'valor' => $valor]);
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));
    }

    public function test_comissoes_da_equipe_incluem_servicos_adicionais(): void
    {
        $this->agendamento('b1', '2026-07-10', 'concluido'); // 50 × 40% = 20
        $this->agendamento('b1', '2026-07-11', 'concluido', [ // corte + barba: 20 + 15
            'servico_nome' => 'Corte + Barba', 'duracao_min' => 60,
            'servicos_adicionais' => [['servicoId' => 'barba', 'nome' => 'Barba', 'duracaoMin' => 30, 'preco' => 30]],
        ]);
        $this->agendamento('b2', '2026-07-12', 'concluido', ['assinante' => true]); // assinatura: 20
        $this->agendamento('b2', '2026-07-12', 'noshow'); // falta não gera comissão
        $this->agendamento('b1', '2026-06-30', 'concluido'); // fora do mês

        $this->atuarComoDono();
        $r = $this->getJson('/api/comissoes')->assertOk()
            ->assertJsonPath('periodo', ['de' => '2026-07-01', 'ate' => self::HOJE]);

        $porNome = collect($r->json('barbeiros'))->keyBy('nome');
        $this->assertEquals(['atendimentos' => 2, 'avulso' => 130, 'assinatura' => 0, 'total' => 55, 'percentual' => 42.3],
            collect($porNome['Rafael'])->only(['atendimentos', 'avulso', 'assinatura', 'total', 'percentual'])->all());
        $this->assertEquals(20, $porNome['Diego']['total']);
        $this->assertEquals(50, $porNome['Diego']['assinatura']);
        $this->assertSame(0, $porNome['Caio']['atendimentos']); // aparece mesmo sem atendimento
    }

    public function test_barbeiro_ve_so_a_propria_comissao(): void
    {
        $this->agendamento('b1', '2026-07-10', 'concluido');
        $this->agendamento('b2', '2026-07-10', 'concluido');

        $user = $this->atuarComo('barbeiro');
        $user->update(['barbeiro_id' => 'b2']);

        $this->getJson('/api/comissoes')->assertOk()
            ->assertJsonCount(1, 'barbeiros')
            ->assertJsonPath('barbeiros.0.nome', 'Diego')
            ->assertJsonPath('barbeiros.0.total', 20);

        $this->atuarComo('recepcao');
        $this->getJson('/api/comissoes')->assertForbidden();
    }

    public function test_dashboard_com_numeros_reais_da_barbearia(): void
    {
        $this->pagamentoNoCaixa(100, '2026-07-02 10:00');
        $this->pagamentoNoCaixa(60, self::HOJE.' 11:00');
        $this->pagamentoNoCaixa(80, '2026-06-05 10:00'); // mesmo trecho do mês anterior
        $this->pagamentoNoCaixa(500, '2026-06-20 10:00'); // fora do trecho comparado

        // Hoje: 3 profissionais × 600 min; marcado 90 min (bloqueio e cancelado não contam).
        $this->agendamento('b1', self::HOJE, 'confirmado', ['servicos_adicionais' => [['servicoId' => 'barba', 'nome' => 'Barba', 'duracaoMin' => 30, 'preco' => 30]], 'duracao_min' => 60]);
        $this->agendamento('b2', self::HOJE, 'concluido');
        $this->agendamento('b3', self::HOJE, 'cancelado');
        $this->agendamento('b3', self::HOJE, 'bloqueio', ['duracao_min' => 120]);
        $this->agendamento('b1', '2026-07-08', 'noshow');
        $this->agendamento('b1', '2026-07-09', 'concluido', ['servicos_adicionais' => [['servicoId' => 'barba', 'nome' => 'Barba', 'duracaoMin' => 30, 'preco' => 30]]]);
        $this->agendamento('b2', self::HOJE, 'aguardando_pagamento', ['inicio_min' => 900]);
        Produto::create(['tenant_id' => config('tenant.default_id'), 'nome' => 'Pomada', 'quantidade' => 1, 'minimo' => 5]);

        $this->atuarComoDono();
        $r = $this->getJson('/api/dashboard')->assertOk();

        $this->assertEquals(160, $r->json('kpis.faturamentoMes'));
        $this->assertEquals(80, $r->json('kpis.faturamentoMesAnterior'));
        $this->assertSame(3, $r->json('kpis.agendamentosHoje')); // confirmado, concluído, aguardando PIX
        $this->assertEquals(round(120 / 1800 * 100, 1), $r->json('kpis.ocupacaoHoje'));
        $this->assertEquals(round(1 / 3 * 100, 1), $r->json('kpis.taxaNoShow30d'));
        $this->assertCount(30, $r->json('serie'));
        $this->assertSame(['data' => self::HOJE, 'avulso' => 60, 'assinaturas' => 0], $r->json('serie.29'));
        $this->assertSame([['nome' => 'Corte', 'qtd' => 2], ['nome' => 'Barba', 'qtd' => 1]], $r->json('topServicos'));
        $titulos = collect($r->json('alertas'))->pluck('titulo')->all();
        $this->assertContains('Estoque baixo — 1 produto', $titulos);
        $this->assertContains('1 horário aguardando PIX', $titulos);
    }

    public function test_barbearia_nova_nao_mostra_numeros_inventados(): void
    {
        $this->atuarComoDono();

        $r = $this->getJson('/api/dashboard')->assertOk();

        $this->assertEquals(0, $r->json('kpis.faturamentoMes'));
        $this->assertNull($r->json('kpis.taxaNoShow30d'));
        $this->assertNull($r->json('kpis.ticketMedio'));
        $this->assertSame([], $r->json('topServicos'));
        $this->assertSame([], $r->json('alertas'));
    }
}

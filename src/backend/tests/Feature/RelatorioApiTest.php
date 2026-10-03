<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Comanda;
use App\Models\Produto;
use App\Models\Servico;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class RelatorioApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
        $this->garantirCliente('c1');
        // Produtos e no-show são relatórios avançados.
        $this->planoSaas(['features' => ['advanced_reports']]);
    }

    private function comandaFechada(): Comanda
    {
        return Comanda::create([
            'numero' => '1', 'cliente_nome' => 'Cliente', 'barbeiro_nome' => '—',
            'status' => 'fechada', 'fechada_em' => now(),
        ]);
    }

    private function pagamento(string $forma, float $valor, ?Carbon $quando = null): void
    {
        $pag = $this->comandaFechada()->pagamentos()->create(['forma' => $forma, 'valor' => $valor]);
        if ($quando) {
            DB::table('comanda_pagamentos')->where('id', $pag->id)->update(['created_at' => $quando]);
        }
    }

    private function periodoDoMes(): array
    {
        return ['de' => now()->startOfMonth()->toDateString(), 'ate' => now()->endOfMonth()->toDateString()];
    }

    public function test_exige_periodo(): void
    {
        $this->getJson('/api/relatorios')
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('de');
    }

    public function test_faturamento_por_forma_no_periodo(): void
    {
        $this->pagamento('pix', 100);
        $this->pagamento('dinheiro', 50);
        $this->pagamento('pix', 200, now()->subMonthNoOverflow()->startOfMonth()->addDay()); // fora do período

        $p = $this->periodoDoMes();
        $rows = $this->getJson("/api/relatorios?de={$p['de']}&ate={$p['ate']}")
            ->assertOk()
            ->json('faturamento.rows');

        // Só o pix de 100 (o de 200 é de outro mês) e o dinheiro de 50.
        $this->assertContains(['PIX', '1', 'R$ 100,00'], $rows);
        $this->assertContains(['Dinheiro', '1', 'R$ 50,00'], $rows);
    }

    public function test_produtos_vendidos_e_lucro(): void
    {
        $produto = Produto::create(['nome' => 'Pomada', 'categoria' => 'revenda', 'quantidade' => 10, 'minimo' => 2, 'custo' => 10, 'venda' => 30]);
        $comanda = $this->comandaFechada();
        $comanda->itens()->create([
            'nome' => 'Pomada', 'tipo' => 'produto', 'quantidade' => 2, 'produto_id' => $produto->id, 'valor' => 30, 'coberto' => false,
        ]);

        $p = $this->periodoDoMes();
        $resp = $this->getJson("/api/relatorios?de={$p['de']}&ate={$p['ate']}")->assertOk();

        // Lucro = receita (2 × 30 = 60) − custo (2 × 10 = 20) = 40.
        $this->assertContains(['Pomada', '2', 'R$ 40,00'], $resp->json('produtos.rows'));
        $this->assertContains(['label' => 'Pomada', 'val' => '2 un', 'pct' => 100], $resp->json('produtos.bars'));
    }

    private function barbeiro(string $id, string $nome): void
    {
        Barbeiro::create([
            'id' => $id, 'tenant_id' => 'x', 'nome' => $nome, 'iniciais' => 'XX', 'cor' => '#000',
            'especialidades' => 'x', 'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
    }

    private function agendamento(array $o = []): Agendamento
    {
        return Agendamento::create(array_merge([
            'id' => (string) Str::ulid(), 'cliente_id' => 'c1', 'cliente_nome' => 'Cliente',
            'barbeiro_id' => 'b1', 'servico_nome' => 'Corte', 'data' => now()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado', 'pago' => false, 'assinante' => false,
        ], $o));
    }

    public function test_comissoes_por_barbeiro(): void
    {
        $s = Servico::create(['id' => (string) Str::ulid(), 'nome' => 'Corte', 'duracao_min' => 45, 'preco' => 100, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true]);
        $this->barbeiro('b1', 'Rafael');
        $this->agendamento(['status' => 'concluido', 'barbeiro_id' => 'b1', 'servico_id' => $s->id, 'assinante' => false]);

        $p = $this->periodoDoMes();
        $resp = $this->getJson("/api/relatorios?de={$p['de']}&ate={$p['ate']}")->assertOk();

        $this->assertContains(['label' => 'Rafael', 'val' => 'R$ 50,00', 'pct' => 100], $resp->json('comissoes.bars'));
        $this->assertContains(['Avulso', '1', 'R$ 50,00'], $resp->json('comissoes.rows'));
    }

    public function test_ocupacao_conta_atendimentos_por_barbeiro(): void
    {
        $this->barbeiro('b1', 'Rafael');
        $this->agendamento(['barbeiro_id' => 'b1', 'status' => 'confirmado', 'inicio_min' => 600]);
        $this->agendamento(['barbeiro_id' => 'b1', 'status' => 'concluido', 'inicio_min' => 700]);
        $this->agendamento(['barbeiro_id' => 'b1', 'status' => 'cancelado']); // não conta

        $p = $this->periodoDoMes();
        $resp = $this->getJson("/api/relatorios?de={$p['de']}&ate={$p['ate']}")->assertOk();

        $this->assertContains(['label' => 'Rafael', 'val' => '2 atend.', 'pct' => 100], $resp->json('ocupacao.bars'));
    }

    public function test_noshow_efeito_do_sinal(): void
    {
        $this->barbeiro('b1', 'Rafael');
        // Sem sinal e no-show; um com sinal comparecido.
        $this->agendamento(['status' => 'noshow', 'pago' => false, 'assinante' => false]);
        $this->agendamento(['status' => 'concluido', 'pago' => true]);

        $p = $this->periodoDoMes();
        $rows = $this->getJson("/api/relatorios?de={$p['de']}&ate={$p['ate']}")->assertOk()->json('noshow.rows');

        $this->assertContains(['Sem sinal', '1', '100%'], $rows);
        $this->assertContains(['Com sinal pago', '1', '0%'], $rows);
    }
}

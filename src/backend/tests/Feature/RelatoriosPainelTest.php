<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Events\PaymentPaid;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Caixa;
use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\ListaEspera;
use App\Models\MovimentoCaixa;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\Produto;
use App\Models\ScheduleException;
use App\Models\Servico;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Relatórios › Faturamento, Ocupação, Comissões, Assinaturas e Produtos, e as
 * correções do faturamento (o que é pago pelo site entra uma vez só e a
 * comanda não cobra de novo). Hoje é 15/10/2026 (quinta), 15h; quase tudo
 * usa setembro, já fechado. Timestamps do banco estão em UTC (BRT = UTC−3).
 *
 * Escala dos dois profissionais: ter a sáb, 9h–19h, almoço 12h–13h. Com o
 * expediente padrão (sábado até 18h): 540 min de ter a sex e 480 no sábado.
 * Setembro/2026 tem 18 dias de ter a sex e 4 sábados = 11.640 min cada um.
 */
class RelatoriosPainelTest extends TestCase
{
    use RefreshDatabase;

    private const HOJE = '2026-10-15';

    private PaymentAccount $conta;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));
        $this->tenant->update(['horarios' => Expediente::horariosPadrao(), 'cancellation_limit_hours' => 24, 'min_advance_minutes' => 0, 'slot_minutes' => 30]);
        foreach (['b1' => 'Rafael', 'b2' => 'Diego'] as $id => $nome) {
            Barbeiro::create([
                'id' => $id, 'tenant_id' => $this->tenant->id, 'nome' => $nome, 'iniciais' => 'XX', 'cor' => '#000', 'especialidades' => 'x',
                'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6],
                'inicio_min' => 540, 'fim_min' => 1140, 'intervalo_inicio_min' => 720, 'intervalo_fim_min' => 780,
            ]);
        }
        Servico::create(['id' => 'corte', 'tenant_id' => $this->tenant->id, 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        Servico::create(['id' => 'barba', 'tenant_id' => $this->tenant->id, 'nome' => 'Barba', 'duracao_min' => 30, 'preco' => 30, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true]);
        $this->garantirCliente('c1');
        $this->conta = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active', 'credit_card_enabled' => true]);
        $this->planoSaas(['features' => ['advanced_reports']]);
        $this->atuarComoDono();
    }

    private function relatorio(string $grupo, string $id, string $de = '2026-09-01', string $ate = '2026-09-30', string $extra = '')
    {
        return $this->getJson("/api/relatorios/{$grupo}/{$id}?de={$de}&ate={$ate}{$extra}");
    }

    private function horario(array $o = []): Agendamento
    {
        return Agendamento::create(array_merge([
            'tenant_id' => $this->tenant->id, 'cliente_id' => 'c1', 'cliente_nome' => 'Cliente c1', 'servico_id' => 'corte', 'servico_nome' => 'Corte',
            'barbeiro_id' => 'b1', 'data' => '2026-09-08', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido', 'pago' => false, 'assinante' => false,
        ], $o));
    }

    /** @param  list<array<string, mixed>>  $itens  @param  list<array{0: string, 1: float}>  $pagamentos */
    private function comanda(array $itens, array $pagamentos, string $fechadaEm = '2026-09-12 15:00:00', array $o = []): Comanda
    {
        $comanda = Comanda::create(array_merge([
            'numero' => (string) (Comanda::count() + 1), 'cliente_id' => 'c1', 'cliente_nome' => 'Cliente c1',
            'barbeiro_id' => 'b1', 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => $fechadaEm,
        ], $o));
        foreach ($itens as $i) {
            $comanda->itens()->create(array_merge(['tipo' => 'servico', 'quantidade' => 1, 'coberto' => false], $i));
        }
        foreach ($pagamentos as [$forma, $valor]) {
            $p = $comanda->pagamentos()->create(['forma' => $forma, 'valor' => $valor]);
            DB::table('comanda_pagamentos')->where('id', $p->id)->update(['created_at' => $fechadaEm]);
        }

        return $comanda;
    }

    private function pagamentoOnline(?Agendamento $a, float $valor, string $pagoEm, array $o = []): Payment
    {
        return Payment::create(array_merge([
            'agendamento_id' => $a?->id, 'cliente_id' => 'c1', 'payment_account_id' => $this->conta->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_'.Str::random(8), 'amount' => $valor, 'platform_fee' => 0, 'net_amount' => $valor,
            'method' => PaymentMethod::Pix, 'status' => PaymentStatus::Paid, 'paid_at' => $pagoEm,
        ], $o));
    }

    private function assinatura(Plano $plano, array $o = []): Assinatura
    {
        return Assinatura::create(array_merge([
            'cliente_id' => 'c1', 'plano_id' => $plano->id, 'status' => 'ativo', 'contracted_price' => $plano->preco_mensal, 'billing_cycle' => 'mensal',
        ], $o));
    }

    private function cobranca(Assinatura $a, array $o): AssinaturaCobranca
    {
        return AssinaturaCobranca::create(array_merge([
            'assinatura_id' => $a->id, 'cliente_id' => $a->cliente_id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_'.Str::random(8),
            'plano_nome' => 'Clube', 'amount' => 129, 'status' => PaymentStatus::Pending, 'method' => PaymentMethod::CreditCard,
        ], $o));
    }

    // ============================================================= correções

    public function test_comanda_de_horario_pago_pelo_site_abre_quitada_e_fecha_sem_cobrar_de_novo(): void
    {
        $a = $this->horario([
            'data' => self::HOJE, 'status' => 'confirmado', 'pago' => true, 'forma_pagamento' => 'pix', 'servico_nome' => 'Corte + Barba',
            'servicos_adicionais' => [['servicoId' => 'barba', 'nome' => 'Barba', 'duracaoMin' => 30, 'preco' => 30]],
        ]);
        $this->pagamentoOnline($a, 80, '2026-10-14 12:00:00');

        $comanda = $this->postJson('/api/comandas', ['agendamentoId' => $a->id])->assertCreated();
        $this->assertSame([true, true], array_column($comanda->json('itens'), 'pagoOnline'));
        $this->assertSame(['Pago pelo site', 'Pago pelo site'], array_column($comanda->json('itens'), 'observacao'));

        $this->postJson("/api/comandas/{$comanda->json('id')}/pagar", ['pagamentos' => []])->assertOk()->assertJsonPath('status', 'fechada');

        // O dinheiro entra uma vez só: pelo site.
        $this->relatorio('faturamento', 'formas', '2026-10-01', '2026-10-31')->assertOk()
            ->assertJsonPath('total', 80)->assertJsonCount(1, 'formas')
            ->assertJsonPath('formas.0.origem', 'site')->assertJsonPath('formas.0.forma', 'pix');
        $this->getJson('/api/dashboard')->assertOk()->assertJsonPath('kpis.faturamentoMes', 80)->assertJsonPath('kpis.ticketMedio', 80);
    }

    public function test_pagamento_confirmado_com_a_comanda_aberta_quita_os_servicos(): void
    {
        $a = $this->horario(['data' => self::HOJE, 'status' => 'confirmado', 'forma_pagamento' => 'pix']);
        $id = $this->postJson('/api/comandas', ['agendamentoId' => $a->id])->assertCreated()->assertJsonPath('itens.0.pagoOnline', false)->json('id');

        $p = $this->pagamentoOnline($a, 50, '2026-10-15 17:00:00');
        PaymentPaid::dispatch($this->tenant->id, $p->id);

        $this->assertSame($p->id, ComandaItem::query()->where('comanda_id', $id)->value('payment_id'));
    }

    public function test_so_fecha_sem_pagamento_quando_nao_ha_nada_a_cobrar(): void
    {
        $comanda = Comanda::create(['numero' => '1', 'cliente_id' => 'c1', 'cliente_nome' => 'Cliente c1', 'barbeiro_nome' => '—', 'status' => 'aberta']);
        $comanda->itens()->create(['nome' => 'Pomada', 'tipo' => 'produto', 'quantidade' => 1, 'valor' => 30, 'coberto' => false]);

        $this->postJson("/api/comandas/{$comanda->id}/pagar", ['pagamentos' => []])->assertUnprocessable()->assertJsonValidationErrors('pagamentos');
        $this->assertSame('aberta', $comanda->fresh()->status);
    }

    public function test_faturamento_conta_o_site_uma_vez_so_e_desconta_estornos(): void
    {
        // Comanda antiga de horário pago pelo site: a equipe cobrou de novo; vale a comanda.
        $antigo = $this->horario(['data' => '2026-09-08', 'pago' => true, 'forma_pagamento' => 'pix']);
        $this->pagamentoOnline($antigo, 50, '2026-09-07 12:00:00');
        $this->comanda([['nome' => 'Corte', 'servico_id' => 'corte', 'valor' => 50]], [['pix', 50]], '2026-09-08 15:00:00', ['agendamento_id' => $antigo->id]);
        // Pago pelo site, sem comanda.
        $this->pagamentoOnline($this->horario(['data' => '2026-09-09', 'pago' => true]), 60, '2026-09-08 13:00:00');
        // Pago e estornado no mês.
        $this->pagamentoOnline(null, 40, '2026-09-10 13:00:00', ['status' => PaymentStatus::Refunded, 'refunded_at' => '2026-09-11 13:00:00']);
        // Mensalidade.
        $plano = Plano::create(['nome' => 'Clube', 'preco_mensal' => 100, 'ciclo' => 'mensal']);
        $this->cobranca($this->assinatura($plano), ['amount' => 100, 'status' => PaymentStatus::Paid, 'paid_at' => '2026-09-15 13:00:00']);

        $this->relatorio('faturamento', 'resumo')->assertOk()
            ->assertJsonPath('kpis.receita', 210)
            ->assertJsonPath('kpis.servicosBalcao', 50)
            ->assertJsonPath('kpis.servicosSite', 100)
            ->assertJsonPath('kpis.mensalidades', 100)
            ->assertJsonPath('kpis.estornos', 40)
            ->assertJsonPath('kpis.vendas', 3)
            ->assertJsonPath('kpis.ticketMedio', 50);

        $formas = $this->relatorio('faturamento', 'formas')->assertOk()->assertJsonPath('estornos.valor', 40)->json('formas');
        $this->assertEqualsCanonicalizing(
            [['balcao', 'pix', 50], ['site', 'pix', 100], ['mensalidade', 'cartao', 100]],
            array_map(fn ($f) => [$f['origem'], $f['forma'], $f['valor']], $formas),
        );

        // Dia a dia no fuso da barbearia: 08/09 = comanda (50) + site (60); 07/09 é segunda, fechado.
        $dias = $this->relatorio('faturamento', 'diario')->assertOk()->json('dias');
        $this->assertCount(30, $dias);
        $this->assertEquals(110, $dias[7]['valor']);
        $this->assertFalse($dias[6]['aberto']);
    }

    // ============================================================ faturamento

    public function test_resumo_divide_a_comanda_entre_servicos_e_produtos(): void
    {
        $this->comanda([
            ['nome' => 'Corte', 'servico_id' => 'corte', 'valor' => 50],
            ['nome' => 'Pomada', 'tipo' => 'produto', 'valor' => 30],
            ['nome' => 'Corte', 'servico_id' => 'corte', 'valor' => 50, 'coberto' => true],
        ], [['pix', 50], ['dinheiro', 30]]);

        $this->relatorio('faturamento', 'resumo')->assertOk()
            ->assertJsonPath('kpis.servicosBalcao', 50)->assertJsonPath('kpis.produtos', 30)
            ->assertJsonPath('kpis.ticketMedio', 80)->assertJsonCount(6, 'meses');

        $itens = $this->relatorio('faturamento', 'itens')->assertOk();
        $itens->assertJsonPath('servicos.0.nome', 'Corte')->assertJsonPath('servicos.0.receita', 50)
            ->assertJsonPath('produtos.0.nome', 'Pomada')->assertJsonPath('cobertos.quantidade', 1)->assertJsonPath('cobertos.valor', 50);
    }

    public function test_caixa_mostra_diferencas_sangrias_e_suprimentos(): void
    {
        $caixa = Caixa::create([
            'aberto_por_nome' => 'Lucas', 'valor_inicial' => 100, 'status' => 'fechado', 'aberto_em' => '2026-09-08 11:00:00',
            'fechado_em' => '2026-09-08 22:00:00', 'fechado_por_nome' => 'Lucas', 'valor_informado' => 90, 'valor_esperado' => 100, 'diferenca' => -10,
        ]);
        $m = MovimentoCaixa::create(['caixa_id' => $caixa->id, 'tipo' => 'sangria', 'valor' => 50, 'motivo' => 'Banco', 'criado_por_nome' => 'Lucas']);
        DB::table('movimentos_caixa')->where('id', $m->id)->update(['created_at' => '2026-09-08 18:00:00']);

        $this->relatorio('faturamento', 'caixa')->assertOk()
            ->assertJsonPath('kpis.fechamentos', 1)->assertJsonPath('kpis.comDiferenca', 1)->assertJsonPath('kpis.somaDiferencas', -10)
            ->assertJsonPath('kpis.sangrias.valor', 50)->assertJsonPath('kpis.suprimentos.quantidade', 0)
            ->assertJsonPath('fechamentos.0.contado', 90)->assertJsonPath('movimentos.0.motivo', 'Banco');
    }

    public function test_a_receber_so_com_o_mes_em_andamento(): void
    {
        $this->horario(['data' => '2026-10-20', 'status' => 'agendado']);

        $this->relatorio('faturamento', 'receber', '2026-10-01', '2026-10-31')->assertOk()
            ->assertJsonPath('emAndamento', true)->assertJsonPath('kpis.horarios.valor', 50)
            ->assertJsonPath('kpis.taxaFaltas', 0)->assertJsonPath('kpis.previsto', 50);
        $this->relatorio('faturamento', 'receber')->assertOk()->assertJsonPath('emAndamento', false);
    }

    // =============================================================== ocupação

    public function test_taxa_de_ocupacao_em_minutos_sem_almoco_folgas_e_cancelados(): void
    {
        ScheduleException::create(['barbeiro_id' => 'b2', 'data' => '2026-09-08', 'dia_inteiro' => true, 'tipo' => 'folga', 'motivo' => 'x']);
        $this->horario(['inicio_min' => 600, 'duracao_min' => 60]);
        $this->horario(['inicio_min' => 630, 'duracao_min' => 60, 'status' => 'confirmado']); // encavalado: conta uma vez
        $this->horario(['inicio_min' => 720, 'duracao_min' => 30]); // no almoço: fora da agenda
        $this->horario(['inicio_min' => 900, 'status' => 'cancelado']);
        $this->horario(['inicio_min' => 960, 'status' => 'noshow']);

        $r = $this->relatorio('ocupacao', 'taxa')->assertOk();
        $porId = collect($r->json('porProfissional'))->keyBy('id');
        $this->assertSame([11640, 90], [$porId['b1']['disponivel'], $porId['b1']['vendido']]);
        $this->assertSame(11100, $porId['b2']['disponivel']);
        $r->assertJsonPath('kpis.vendido', 90)->assertJsonPath('kpis.disponivel', 22740);

        $celula = collect($this->relatorio('ocupacao', 'mapa')->assertOk()->json('celulas'))
            ->first(fn ($c) => $c['barbeiroId'] === 'b1' && $c['semana'] === 2 && $c['hora'] === 10);
        $this->assertSame([300, 60], [$celula['disponivel'], $celula['vendido']]);
    }

    public function test_proximos_dias_mostra_os_horarios_livres_de_hoje_em_diante(): void
    {
        $this->horario(['data' => self::HOJE, 'inicio_min' => 960, 'duracao_min' => 60, 'status' => 'confirmado']);
        ListaEspera::create(['cliente_id' => 'c1', 'data' => '2026-10-16', 'periodo' => 'qualquer', 'status' => 'aguardando']);

        // Hoje (quinta) a partir das 15h: Rafael 15h, 15h30 e 17h–19h (6); Diego 15h–19h (8).
        $r = $this->relatorio('ocupacao', 'proximos', '2026-10-01', '2026-10-31')->assertOk()
            ->assertJsonPath('duracao', 30)
            ->assertJsonPath('dias.0.dia', self::HOJE)->assertJsonPath('dias.0.livres', 14)
            ->assertJsonPath('dias.1.espera', 1)->assertJsonPath('hojeTotal', 14)
            ->assertJsonPath('hoje.0.inicioMin', 900);
        $this->assertSame(['2026-10-15', '2026-10-16', '2026-10-17', '2026-10-20', '2026-10-21'], array_column($r->json('dias'), 'dia'));
    }

    public function test_antecedencia_conta_quando_o_horario_foi_marcado(): void
    {
        $semana = $this->horario(['inicio_min' => 600]);
        $mesmoDia = $this->horario(['inicio_min' => 700]);
        DB::table('agendamentos')->where('id', $semana->id)->update(['created_at' => '2026-09-05 12:00:00']);
        DB::table('agendamentos')->where('id', $mesmoDia->id)->update(['created_at' => '2026-09-08 11:00:00']);

        $r = $this->relatorio('ocupacao', 'antecedencia')->assertOk()
            ->assertJsonPath('total', 2)->assertJsonPath('faixas.mesmo_dia', 1)->assertJsonPath('faixas.2_3', 1);
        $this->assertSame([2, 3, 4, 5, 6], array_column($r->json('enchimento'), 'semana'));
    }

    public function test_horas_perdidas_somam_faltas_cancelamentos_em_cima_da_hora_e_folgas(): void
    {
        $this->horario(['inicio_min' => 800, 'status' => 'noshow']);
        $tardio = $this->horario(['data' => '2026-09-09', 'status' => 'cancelado']);
        $antecipado = $this->horario(['data' => '2026-09-10', 'status' => 'cancelado']);
        $pixVencido = $this->horario(['data' => '2026-09-11', 'status' => 'cancelado']);
        DB::table('agendamentos')->where('id', $tardio->id)->update(['cancelado_em' => '2026-09-09 11:00:00']);
        DB::table('agendamentos')->where('id', $antecipado->id)->update(['cancelado_em' => '2026-09-01 12:00:00']);
        DB::table('agendamentos')->where('id', $pixVencido->id)->update(['cancelado_em' => '2026-09-11 12:00:00', 'cancelado_de' => 'aguardando_pagamento']);
        ScheduleException::create(['barbeiro_id' => 'b2', 'data' => '2026-09-08', 'dia_inteiro' => true, 'tipo' => 'folga', 'motivo' => 'x']);
        ScheduleException::create(['barbeiro_id' => null, 'data' => '2026-09-09', 'dia_inteiro' => false, 'inicio_min' => 840, 'fim_min' => 900, 'tipo' => 'bloqueio', 'motivo' => 'Reunião']);
        $this->horario(['data' => '2026-09-10', 'inicio_min' => 960, 'duracao_min' => 60, 'status' => 'bloqueio']);

        $this->relatorio('ocupacao', 'perdas')->assertOk()
            ->assertJsonPath('kpis.faltas', 1)->assertJsonPath('kpis.faltasMin', 30)
            ->assertJsonPath('kpis.tardios', 1)->assertJsonPath('kpis.tardiosMin', 30)
            ->assertJsonPath('kpis.folgaMin', 540)->assertJsonPath('kpis.bloqueioMin', 180)
            ->assertJsonPath('kpis.minutos', 780)->assertJsonPath('kpis.valorFaltas', 50);
    }

    // ============================================================== comissões

    public function test_comissao_por_profissional_extrato_e_por_servico(): void
    {
        $this->horario(['servicos_adicionais' => [['servicoId' => 'barba', 'nome' => 'Barba', 'duracaoMin' => 30, 'preco' => 30]], 'servico_nome' => 'Corte + Barba']);
        $this->horario(['barbeiro_id' => 'b2', 'data' => '2026-09-09', 'assinante' => true, 'forma_pagamento' => 'plano']);

        $r = $this->relatorio('comissoes', 'profissional')->assertOk()
            ->assertJsonPath('kpis.producao', 130)->assertJsonPath('kpis.comissao', 55)->assertJsonPath('kpis.casa', 75);
        $b1 = collect($r->json('profissionais'))->firstWhere('id', 'b1');
        $this->assertSame([80, 35, 1], [$b1['producao'], $b1['comissao'], $b1['atendimentos']]);
        $this->assertEquals(80, $b1['historico'][5]); // abril a setembro: setembro é o último

        $this->relatorio('comissoes', 'extrato', extra: '&profissional=b2')->assertOk()
            ->assertJsonPath('profissional', 'b2')->assertJsonPath('linhas.0.plano', true)
            ->assertJsonPath('linhas.0.comissao', 20)->assertJsonPath('totais.peloPlano', 1);
        $this->relatorio('comissoes', 'extrato')->assertOk()->assertJsonCount(2, 'profissionais');

        $servicos = collect($this->relatorio('comissoes', 'servico')->assertOk()->json('servicos'))->keyBy('servicoId');
        $this->assertSame([2, 100, 40, 60], [$servicos['corte']['quantidade'], $servicos['corte']['producao'], $servicos['corte']['comissao'], $servicos['corte']['casa']]);
        $this->assertSame([1, 15], [$servicos['barba']['quantidade'], $servicos['barba']['comissao']]);
    }

    public function test_desempenho_da_equipe_lado_a_lado(): void
    {
        $this->horario();
        $this->horario(['barbeiro_id' => 'b2', 'data' => '2026-09-10', 'status' => 'noshow']);
        $nota = Avaliacao::create(['cliente_id' => 'c1', 'barbeiro_id' => 'b1', 'estrelas' => 5, 'comentario' => 'Ótimo']);
        DB::table('avaliacoes')->where('id', $nota->id)->update(['created_at' => '2026-09-10 15:00:00']);
        $this->comanda([['nome' => 'Pomada', 'tipo' => 'produto', 'quantidade' => 2, 'valor' => 30]], [['pix', 60]]);

        $porId = collect($this->relatorio('comissoes', 'desempenho')->assertOk()->json('profissionais'))->keyBy('id');
        $this->assertSame([1, 50, 5, 2, 60], [$porId['b1']['atendimentos'], $porId['b1']['ticket'], $porId['b1']['nota'], $porId['b1']['produtosUnidades'], $porId['b1']['produtosReceita']]);
        $this->assertSame(1, $porId['b2']['faltas']);
        $this->assertNotNull($porId['b1']['ocupacao']);
    }

    // ============================================================ assinaturas

    public function test_receita_recorrente_e_movimento_dos_planos(): void
    {
        $clube = Plano::create(['nome' => 'Clube', 'preco_mensal' => 100, 'ciclo' => 'mensal']);
        $tri = Plano::create(['nome' => 'Trimestral', 'preco_mensal' => 90, 'ciclo' => 'trimestral']);
        $cliente = fn () => $this->garantirCliente('c'.Str::random(6))->id;

        $this->travelTo(Carbon::parse('2026-08-10 10:00:00'));
        $this->assinatura($tri, ['cliente_id' => $cliente(), 'contracted_price' => 270, 'billing_cycle' => 'trimestral']);
        $this->assinatura($clube, ['cliente_id' => $cliente(), 'status' => 'inadimplente']);
        $this->travelTo(Carbon::parse('2026-09-05 10:00:00'));
        $this->assinatura($clube, ['cliente_id' => $cliente()]);
        $this->assinatura($clube, ['cliente_id' => $cliente(), 'status' => 'cancelado', 'canceled_at' => '2026-09-20 10:00:00']);
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));

        $r = $this->relatorio('assinaturas', 'recorrente')->assertOk()
            ->assertJsonPath('kpis.mrr', 190)->assertJsonPath('kpis.ativos', 2)->assertJsonPath('kpis.inadimplentes', 1)
            ->assertJsonPath('kpis.novas', 2)->assertJsonPath('kpis.canceladas', 1)->assertJsonCount(6, 'meses');
        $planos = collect($r->json('planos'))->keyBy('nome');
        $this->assertSame([1, 100], [$planos['Clube']['assinantes'], $planos['Clube']['receita']]);
        $this->assertEquals(90, $planos['Trimestral']['receita']);
    }

    public function test_cobrancas_atrasadas_recusadas_e_a_vencer(): void
    {
        $plano = Plano::create(['nome' => 'Clube', 'preco_mensal' => 129, 'ciclo' => 'mensal']);
        $a1 = $this->assinatura($plano, ['next_due_date' => '2026-10-20']);
        $a2 = $this->assinatura($plano, ['cliente_id' => $this->garantirCliente('c2')->id]);
        $this->cobranca($a1, ['due_date' => '2026-10-10']);
        $this->cobranca($a2, ['due_date' => '2026-10-12', 'status' => PaymentStatus::Failed]);

        $r = $this->relatorio('assinaturas', 'cobrancas', '2026-10-01', '2026-10-31')->assertOk()
            ->assertJsonPath('kpis.atrasadas.quantidade', 2)->assertJsonPath('kpis.atrasadas.valor', 258)
            ->assertJsonPath('kpis.recusadas', 1)->assertJsonPath('kpis.aReceber.valor', 129)
            ->assertJsonPath('atrasadas.0.dias', 5)->assertJsonPath('atrasadas.0.situacao', 'aguardando');
        $this->assertSame('recusada', $r->json('atrasadas.1.situacao'));
    }

    public function test_rentabilidade_compara_mensalidade_com_o_que_o_assinante_usou(): void
    {
        $plano = Plano::create(['nome' => 'Clube', 'preco_mensal' => 100, 'ciclo' => 'mensal']);
        $this->assinatura($plano);
        foreach (['2026-09-08', '2026-09-15', '2026-09-22'] as $d) {
            $this->horario(['data' => $d, 'assinante' => true, 'forma_pagamento' => 'plano']);
        }

        $this->relatorio('assinaturas', 'rentabilidade')->assertOk()
            ->assertJsonPath('planos.0.usos', 3)->assertJsonPath('planos.0.usado', 150)->assertJsonPath('planos.0.comissao', 60)
            ->assertJsonPath('planos.0.sobra', 40)->assertJsonPath('kpis.acima', 1)->assertJsonPath('acima.0.usou', 150);
    }

    public function test_permanencia_por_mes_de_entrada(): void
    {
        $plano = Plano::create(['nome' => 'Clube', 'preco_mensal' => 100, 'ciclo' => 'mensal']);
        $this->travelTo(Carbon::parse('2026-04-10 10:00:00'));
        $this->assinatura($plano);
        $this->travelTo(Carbon::parse('2026-05-05 10:00:00'));
        $this->assinatura($plano, ['cliente_id' => $this->garantirCliente('c2')->id, 'status' => 'cancelado', 'canceled_at' => '2026-07-05 10:00:00']);
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));

        $this->relatorio('assinaturas', 'permanencia', '2026-10-01', '2026-10-31')->assertOk()
            ->assertJsonPath('kpis.assinaturas', 2)->assertJsonPath('kpis.continuam3', 50)
            ->assertJsonPath('coortes.0.mes', '2026-05')->assertJsonPath('coortes.0.novos', 1)
            ->assertJsonPath('coortes.0.continuam', [100, 0, 0, 0, 0]);
    }

    // =============================================================== produtos

    public function test_produtos_vendas_estoque_margem_parados_e_equipe(): void
    {
        $pomada = Produto::create(['nome' => 'Pomada', 'categoria' => 'revenda', 'quantidade' => 3, 'minimo' => 5, 'custo' => 10, 'venda' => 30]);
        Produto::create(['nome' => 'Gel', 'categoria' => 'revenda', 'quantidade' => 0, 'minimo' => 0, 'custo' => 10, 'venda' => null]);
        $perfume = Produto::create(['nome' => 'Perfume', 'categoria' => 'revenda', 'quantidade' => 4, 'minimo' => 1, 'custo' => 20, 'venda' => 60]);
        DB::table('produtos')->where('id', $perfume->id)->update(['created_at' => '2026-07-01 12:00:00']);
        $this->comanda([['nome' => 'Pomada', 'tipo' => 'produto', 'produto_id' => $pomada->id, 'quantidade' => 2, 'valor' => 30]], [['pix', 60]]);

        $this->relatorio('produtos', 'vendas')->assertOk()
            ->assertJsonPath('kpis.receita', 60)->assertJsonPath('kpis.unidades', 2)->assertJsonPath('kpis.lucro', 40)
            ->assertJsonPath('kpis.comandasComProduto', 100);

        $estoque = collect($this->relatorio('produtos', 'estoque')->assertOk()->json('produtos'))->keyBy('nome');
        $this->assertSame(['abaixo', 2], [$estoque['Pomada']['situacao'], $estoque['Pomada']['comprar']]);
        $this->assertSame('zerado', $estoque['Gel']['situacao']);

        $margem = collect($this->relatorio('produtos', 'margem')->assertOk()->json('produtos'))->keyBy('nome');
        $this->assertEquals(66.7, $margem['Pomada']['margem']);
        $this->assertSame('sem_preco', $margem['Gel']['situacao']);

        $this->relatorio('produtos', 'parados')->assertOk()
            ->assertJsonPath('kpis.produtos', 1)->assertJsonPath('produtos.0.nome', 'Perfume')
            ->assertJsonPath('produtos.0.parado', 80)->assertJsonPath('produtos.0.ultimaVenda', null);

        $this->relatorio('produtos', 'equipe')->assertOk()
            ->assertJsonPath('profissionais.0.id', 'b1')->assertJsonPath('profissionais.0.unidades', 2)->assertJsonPath('profissionais.0.pct', 100);
    }

    // ================================================================ acesso

    public function test_assinaturas_e_produtos_exigem_relatorios_avancados(): void
    {
        $this->planoSaas(['features' => []]);
        $this->tenant->refresh();

        $this->relatorio('faturamento', 'resumo')->assertOk();
        $this->relatorio('ocupacao', 'taxa')->assertOk();
        $this->relatorio('comissoes', 'profissional')->assertOk();
        $this->relatorio('assinaturas', 'recorrente')->assertForbidden();
        $this->relatorio('produtos', 'vendas')->assertForbidden();
        $this->getJson('/api/relatorios?de=2026-09-01&ate=2026-09-30')->assertOk()
            ->assertJsonPath('avancado', false)->assertJsonPath('bloqueados', ['clientes', 'assinaturas', 'produtos']);
    }

    public function test_relatorio_desconhecido_e_periodo_invalido(): void
    {
        $this->relatorio('faturamento', 'nada')->assertNotFound();
        $this->relatorio('estoque', 'resumo')->assertNotFound();
        $this->relatorio('faturamento', 'resumo', '2025-01-01', '2026-09-30')->assertUnprocessable();
        $this->getJson('/api/relatorios/faturamento/resumo')->assertUnprocessable()->assertJsonValidationErrors('de');
    }

    public function test_so_conta_a_propria_barbearia(): void
    {
        $outra = $this->criarTenant('tenant-b', 'outrabarbearia');
        app(CurrentTenant::class)->run($outra, function () {
            $c = Comanda::create(['numero' => '1', 'cliente_nome' => 'De outra', 'barbeiro_nome' => '—', 'status' => 'fechada', 'fechada_em' => '2026-09-12 15:00:00']);
            $p = $c->pagamentos()->create(['forma' => 'pix', 'valor' => 999]);
            DB::table('comanda_pagamentos')->where('id', $p->id)->update(['created_at' => '2026-09-12 15:00:00']);
        });
        $this->atuarComoDono();
        $this->comanda([['nome' => 'Corte', 'servico_id' => 'corte', 'valor' => 50]], [['pix', 50]]);

        $this->relatorio('faturamento', 'resumo')->assertOk()->assertJsonPath('kpis.receita', 50)->assertJsonPath('kpis.vendas', 1);
    }
}

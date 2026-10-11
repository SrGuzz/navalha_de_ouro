<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\ClienteContato;
use App\Models\Comanda;
use App\Models\ComandaPagamento;
use App\Models\ListaEspera;
use App\Models\Plano;
use App\Models\PlanoServico;
use App\Models\Servico;
use App\Models\TenantAuditLog;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Relatórios › Clientes: cada aba calculada dos dados reais. Hoje é
 * 15/10/2026 (quinta) e o período é outubro, então a referência é hoje.
 */
class RelatoriosClientesTest extends TestCase
{
    use RefreshDatabase;

    private const HOJE = '2026-10-15';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));
        foreach ([['b1', 'Rafael'], ['b2', 'Diego']] as [$id, $nome]) {
            Barbeiro::create([
                'id' => $id, 'tenant_id' => $this->tenant->id, 'nome' => $nome, 'iniciais' => 'XX', 'cor' => '#000', 'especialidades' => 'x',
                'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
                'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
            ]);
        }
        Servico::create(['id' => 'corte', 'tenant_id' => $this->tenant->id, 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        Servico::create(['id' => 'barba', 'tenant_id' => $this->tenant->id, 'nome' => 'Barba', 'duracao_min' => 30, 'preco' => 30, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'conta_fidelidade' => false]);
        $this->planoSaas(['features' => ['advanced_reports']]);
    }

    private function relatorio(string $id, string $de = '2026-10-01', string $ate = '2026-10-31')
    {
        return $this->getJson("/api/relatorios/clientes/{$id}?de={$de}&ate={$ate}");
    }

    private function cliente(string $nome, array $extra = []): Cliente
    {
        // A factory sorteia faltas, selos e créditos: aqui tudo começa zerado.
        return Cliente::factory()->create(['nome' => $nome, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0, ...$extra]);
    }

    private function visita(Cliente $c, string $data, string $barbeiro = 'b1', string $servico = 'corte', int $inicio = 600, string $status = 'concluido'): Agendamento
    {
        return Agendamento::create([
            'tenant_id' => $this->tenant->id, 'cliente_id' => $c->id, 'cliente_nome' => $c->nome, 'servico_id' => $servico,
            'servico_nome' => $servico === 'corte' ? 'Corte' : 'Barba', 'barbeiro_id' => $barbeiro, 'data' => $data,
            'inicio_min' => $inicio, 'duracao_min' => 30, 'status' => $status,
        ]);
    }

    /** @param list<string> $datas */
    private function visitas(Cliente $c, array $datas, string $barbeiro = 'b1'): void
    {
        foreach ($datas as $d) {
            $this->visita($c, $d, $barbeiro);
        }
    }

    private function pagou(Cliente $c, float $valor, string $quando): void
    {
        $comanda = Comanda::create(['tenant_id' => $this->tenant->id, 'numero' => (string) random_int(1, 99999), 'cliente_id' => $c->id,
            'cliente_nome' => $c->nome, 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => Carbon::parse($quando)]);
        $p = ComandaPagamento::create(['comanda_id' => $comanda->id, 'forma' => 'pix', 'valor' => $valor]);
        $p->forceFill(['created_at' => Carbon::parse($quando.' 12:00', config('tenant.timezone'))->utc()])->save();
    }

    // ------------------------------------------------------------------ acesso

    public function test_so_gestao_e_so_com_relatorios_avancados(): void
    {
        $this->atuarComo('gerente');
        $this->relatorio('panorama')->assertOk()->assertJsonPath('referencia', self::HOJE);
        $this->relatorio('inexistente')->assertNotFound();
        $this->getJson('/api/relatorios/clientes/panorama?de=2026-10-31&ate=2026-10-01')->assertStatus(422);

        $this->atuarComo('recepcao');
        $this->relatorio('panorama')->assertForbidden();

        $this->atuarComoDono();
        $this->planoSaas(['features' => []]);
        $this->tenant->refresh();
        $this->relatorio('panorama')->assertForbidden()->assertJsonPath('message', 'Os relatórios de clientes fazem parte dos relatórios avançados. Altere o plano em Faturas para liberar.');

        Sanctum::actingAs(Cliente::factory()->create(), ['*']);
        $this->relatorio('panorama')->assertForbidden();
    }

    // ---------------------------------------------------------------- panorama

    public function test_panorama_mostra_a_situacao_da_carteira_e_o_mes(): void
    {
        $emDia = $this->cliente('Em Dia');
        $this->visitas($emDia, ['2026-08-29', '2026-09-12', '2026-09-26', '2026-10-10']); // a cada 14, há 5 dias
        $atrasado = $this->cliente('Atrasado');
        $this->visitas($atrasado, ['2026-08-11', '2026-08-31', '2026-09-20']); // a cada 20, há 25 dias
        $emRisco = $this->cliente('Em Risco');
        $this->visitas($emRisco, ['2026-08-26', '2026-09-05', '2026-09-15']); // a cada 10, há 30 dias
        $inativo = $this->cliente('Inativo');
        $this->visitas($inativo, ['2026-06-01']);
        $perdido = $this->cliente('Perdido');
        $this->visitas($perdido, ['2026-03-01']);
        $novo = $this->cliente('Novo');
        $this->visitas($novo, ['2026-10-05']);
        $voltou = $this->cliente('Voltou');
        $this->visitas($voltou, ['2026-01-10', '2026-10-08']); // reativado em outubro
        $this->pagou($emDia, 80, '2026-10-10');
        $this->pagou($novo, 40, '2026-10-05');
        $this->atuarComoDono();

        $r = $this->relatorio('panorama')->assertOk();
        $r->assertJsonPath('carteira.total', 7)->assertJsonPath('carteira.ativos', 4)->assertJsonPath('carteira.emRisco', 1)
            ->assertJsonPath('carteira.inativos', 1)->assertJsonPath('carteira.perdidos', 1)
            ->assertJsonPath('kpis.novos', 1)->assertJsonPath('kpis.ativos90', 5)->assertJsonPath('kpis.atendidos', 3);
        // Gasto médio dos atendidos no período: (80 + 40 + 0) ÷ 3.
        $this->assertEqualsWithDelta(40.0, $r->json('kpis.gastoMedio'), 0.01);
        $this->assertSame(['mes' => '2026-10', 'novos' => 1, 'recorrentes' => 1, 'reativados' => 1], $r->json('meses.5'));
        $this->assertCount(6, $r->json('meses'));
    }

    // ---------------------------------------------------------------- retenção

    public function test_retencao_por_mes_da_primeira_visita(): void
    {
        $voltou = $this->cliente('Voltou');
        $this->visitas($voltou, ['2026-05-05', '2026-06-01']);
        $naoVoltou = $this->cliente('Não voltou');
        $this->visitas($naoVoltou, ['2026-05-10'], 'b2');
        $this->atuarComoDono();

        $r = $this->relatorio('retencao')->assertOk();
        $maio = collect($r->json('coortes'))->firstWhere('mes', '2026-05');
        $this->assertSame(2, $maio['novos']);
        $this->assertSame([50, 0, 0, 0], array_map('intval', $maio['retorno'])); // junho a setembro (outubro ainda não acabou)
        $r->assertJsonPath('kpis.retorno30', 50)->assertJsonPath('kpis.diasAteSegunda', 27);
        $this->assertSame(['1 visita' => 1, '2 a 3' => 1], collect($r->json('frequencia'))->filter(fn ($f) => $f['clientes'] > 0)->pluck('clientes', 'faixa')->all());
        $porProfissional = collect($r->json('porProfissional'))->pluck('pct', 'nome')->all();
        $this->assertEquals(['Rafael' => 100, 'Diego' => 0], $porProfissional);
    }

    // ---------------------------------------------------------- chame de volta

    public function test_chame_de_volta_lista_quem_passou_do_costume(): void
    {
        $atrasado = $this->cliente('Atrasado', ['telefone' => '(11) 98123-4410']);
        $this->visitas($atrasado, ['2026-08-11', '2026-08-31', '2026-09-20'], 'b2');
        $this->pagou($atrasado, 240, '2026-09-20');
        $emRisco = $this->cliente('Em Risco');
        $this->visitas($emRisco, ['2026-08-26', '2026-09-05', '2026-09-15']);
        $comHorario = $this->cliente('Já marcou');
        $this->visitas($comHorario, ['2026-08-26', '2026-09-05', '2026-09-15']);
        $this->visita($comHorario, '2026-10-20', status: 'agendado');
        $bloqueado = $this->cliente('Bloqueado', ['bloqueado_em' => now()]);
        $this->visitas($bloqueado, ['2026-08-26', '2026-09-05', '2026-09-15']);
        $emDia = $this->cliente('Em dia');
        $this->visitas($emDia, ['2026-09-26', '2026-10-10']);
        $this->atuarComoDono();

        $r = $this->relatorio('chame')->assertOk();
        $this->assertSame(['Atrasado', 'Em Risco'], array_column($r->json('clientes'), 'nome'));
        $primeiro = $r->json('clientes.0');
        $this->assertSame(['atrasados', 20, 25, 'Corte', 'Diego', '(11) 98123-4410'], [$primeiro['grupo'], $primeiro['costumeDias'], $primeiro['semVirDias'], $primeiro['servico'], $primeiro['profissional'], $primeiro['telefone']]);
        $this->assertEqualsWithDelta(20.0, $primeiro['gastoMensal'], 0.01); // 240 em 12 meses
        $r->assertJsonPath('kpis.paraChamar', 2)->assertJsonPath('contagem.em_risco', 1)->assertJsonPath('kpis.voltaramAposContato', null);

        // "Já chamei": sai da conta de quem chamar e fica marcado.
        $this->postJson('/api/relatorios/clientes/contatos', ['clienteId' => $atrasado->id, 'canal' => 'whatsapp'])->assertCreated();
        $r = $this->relatorio('chame')->assertOk();
        $r->assertJsonPath('kpis.paraChamar', 1)->assertJsonPath('contagem.chamados', 1)->assertJsonPath('kpis.chamados30', 1);
        $this->assertNotNull($r->json('clientes.0.chamadoEm'));
        $this->postJson('/api/relatorios/clientes/contatos', ['clienteId' => 'nao-existe'])->assertNotFound();
    }

    public function test_mede_quem_voltou_depois_do_contato(): void
    {
        $c = $this->cliente('Chamado');
        $this->visitas($c, ['2026-08-11', '2026-08-31', '2026-09-20']);
        ClienteContato::create(['cliente_id' => $c->id, 'canal' => 'telefone'])->forceFill(['created_at' => now()->subDays(10)])->save();
        $outro = $this->cliente('Não respondeu');
        $this->visitas($outro, ['2026-08-11', '2026-08-31', '2026-09-20']);
        ClienteContato::create(['cliente_id' => $outro->id])->forceFill(['created_at' => now()->subDays(12)])->save();
        $this->visita($c, '2026-10-22', status: 'agendado'); // marcou depois do contato
        $this->atuarComoDono();

        $this->relatorio('chame')->assertOk()->assertJsonPath('kpis.voltaramAposContato', 50);
    }

    // ------------------------------------------------------- melhores clientes

    public function test_melhores_clientes_ranking_ticket_e_concentracao(): void
    {
        $a = $this->cliente('Ana');
        $b = $this->cliente('Bruno');
        $c = $this->cliente('Caio');
        $this->visitas($a, ['2026-10-02', '2026-10-09']);
        $this->visitas($b, ['2026-10-03']);
        $this->visitas($c, ['2026-09-03']);
        $this->pagou($a, 300, '2026-10-09');
        $this->pagou($b, 100, '2026-10-03');
        $this->pagou($c, 50, '2026-09-03');
        $this->atuarComoDono();

        $r = $this->relatorio('valor')->assertOk();
        $this->assertSame(['Ana', 'Bruno'], array_column($r->json('ranking'), 'nome'));
        $r->assertJsonPath('ranking.0.visitas', 2)->assertJsonPath('ranking.0.ticket', 150)
            ->assertJsonPath('kpis.ticketMedio', 200)->assertJsonPath('kpis.concentracaoTop20', 66.7)
            ->assertJsonPath('kpis.vipQtd', 1)->assertJsonPath('kpis.vipCorte', 300)->assertJsonPath('curva.10', 100);
        $this->assertEqualsWithDelta(150.0, $r->json('kpis.gastoMedio12m'), 0.01);
    }

    // ---------------------------------------------------------------- segmentos

    public function test_segmentos_classificam_a_base(): void
    {
        $hibernando = $this->cliente('Hibernando');
        $this->visitas($hibernando, ['2026-03-01']);
        $novo = $this->cliente('Novo');
        $this->visitas($novo, ['2026-10-01']);
        $fiel = $this->cliente('Fiel');
        $this->visitas($fiel, ['2026-08-10', '2026-09-01', '2026-09-22', '2026-10-12']);
        $atencao = $this->cliente('Atenção');
        $this->visitas($atencao, ['2026-07-01', '2026-08-01', '2026-09-01']); // a cada ~31, há 44 dias → em risco? 44 < 46,5: atrasado
        $this->atuarComoDono();

        $segmentos = collect($this->relatorio('segmentos')->assertOk()->json('segmentos'))->keyBy('id');
        $this->assertSame(['Hibernando'], array_column($segmentos['hibernando']['lista'], 'nome'));
        $this->assertSame(['Novo'], array_column($segmentos['novos']['lista'], 'nome'));
        $this->assertSame(['Atenção'], array_column($segmentos['atencao']['lista'], 'nome'));
        $this->assertContains('Fiel', [...array_column($segmentos['campeoes']['lista'], 'nome'), ...array_column($segmentos['fieis']['lista'], 'nome')]);
        $this->assertEquals(25, $segmentos['novos']['pctBase']);
        // No início do período o "Novo" ainda não era cliente: a base tinha 3.
        $this->assertSame(3, $segmentos->sum('inicio'));
        $this->assertSame(1, $segmentos['hibernando']['inicio']);
    }

    // ------------------------------------------------------------ preferências

    public function test_preferencias_horarios_servicos_e_fidelidade_ao_profissional(): void
    {
        $c = $this->cliente('Fiel ao Rafael');
        $this->visitas($c, ['2026-08-15', '2026-09-15'], 'b1');
        $this->visita($c, '2026-10-06', 'b1', 'corte', 600); // terça, 10h
        $outro = $this->cliente('Troca');
        $this->visita($outro, '2026-10-09', 'b2', 'barba', 1050); // sexta, 17h30
        $this->visita($outro, '2026-10-10', 'b1', 'corte', 900); // sábado, 15h
        $this->atuarComoDono();

        $r = $this->relatorio('preferencias')->assertOk();
        $r->assertJsonPath('kpis.atendimentos', 3)
            ->assertJsonPath('calor.dias.2.0', 1)   // terça, até 11h
            ->assertJsonPath('calor.dias.5.3', 1)   // sexta, depois das 17h
            ->assertJsonPath('calor.dias.6.2', 1);  // sábado, 14h às 17h
        // 3 + 1 visitas com o profissional de costume em 5 (só quem veio 2+ vezes).
        $r->assertJsonPath('kpis.fidelidadeProfissional', 80);
        $this->assertSame(['Corte' => 2, 'Barba' => 1], collect($r->json('servicos'))->pluck('atendimentos', 'nome')->all());
        $this->assertSame('Rafael', $r->json('profissionais.0.nome'));
    }

    // ================================================== faltas e cancelamentos

    public function test_cancelamento_guarda_quando_e_de_qual_status(): void
    {
        $a = $this->visita($this->cliente('X'), '2026-10-20', status: 'confirmado');
        $a->update(['status' => 'cancelado']);
        $a->refresh();
        $this->assertSame('confirmado', $a->cancelado_de);
        $this->assertNotNull($a->cancelado_em);

        $a->update(['status' => 'confirmado']);
        $this->assertNull($a->refresh()->cancelado_em);
    }

    public function test_faltas_cancelamentos_tardios_e_remarcacoes(): void
    {
        $this->tenant->update(['cancellation_limit_hours' => 2]);
        $faltoso = $this->cliente('Faltoso', ['telefone' => '(11) 99001-2210', 'bloqueado_em' => now()]);
        $this->visita($faltoso, '2026-10-02', status: 'noshow');
        $this->visita($faltoso, '2026-10-07', status: 'noshow');
        $c = $this->cliente('Cancelou');
        $tarde = $this->visita($c, '2026-10-08', inicio: 600, status: 'confirmado');
        $tarde->update(['status' => 'cancelado']);
        $tarde->forceFill(['cancelado_em' => Carbon::parse('2026-10-08 09:00', config('tenant.timezone'))->utc()])->save(); // 1h antes
        $cedo = $this->visita($c, '2026-10-09', status: 'confirmado');
        $cedo->update(['status' => 'cancelado']);
        $cedo->forceFill(['cancelado_em' => Carbon::parse('2026-10-06 09:00', config('tenant.timezone'))->utc()])->save();
        $pix = $this->visita($c, '2026-10-10', status: 'aguardando_pagamento');
        $pix->update(['status' => 'cancelado']); // PIX que expirou
        $this->visitas($c, ['2026-10-03']);
        $remarcado = $this->visita($c, '2026-10-12');
        app(CurrentTenant::class)->run($this->tenant, fn () => TenantAuditLog::create(['action' => 'appointment_rescheduled', 'target_type' => 'agendamento', 'target_id' => $remarcado->id, 'created_at' => now()]));
        $this->atuarComoDono();

        $r = $this->relatorio('faltas')->assertOk();
        // Válidos: 2 faltas + 2 concluídos = 4 (cancelados não contam).
        $r->assertJsonPath('kpis.faltas', 2)->assertJsonPath('kpis.taxa', 50)->assertJsonPath('kpis.cancelTardios', 1)
            ->assertJsonPath('kpis.cancelamentos', 2)->assertJsonPath('kpis.remarcacoes', 1)->assertJsonPath('kpis.bloqueados', 1)
            ->assertJsonPath('kpis.prazoHoras', 2)->assertJsonPath('porDia.5', 1);
        // Horários perdidos: 2 faltas + 1 cancelamento tardio, a R$ 50 cada.
        $this->assertEqualsWithDelta(150.0, $r->json('kpis.valorPerdido'), 0.01);
        $this->assertSame(['nome' => 'Faltoso', 'faltas' => 2, 'situacao' => 'bloqueado'], collect($r->json('clientes.0'))->only(['nome', 'faltas', 'situacao'])->all());
        $cancelou = collect($r->json('clientes'))->firstWhere('nome', 'Cancelou');
        $this->assertSame([0, 1, 1], [$cancelou['faltas'], $cancelou['cancelTardios'], $cancelou['remarcacoes']]);
    }

    // ============================================================== assinantes

    public function test_assinantes_uso_da_cota_e_quem_precisa_de_atencao(): void
    {
        $plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 129, 'ciclo' => 'mensal']);
        PlanoServico::create(['plano_id' => $plano->id, 'servico_id' => 'corte', 'servico_nome' => 'Corte', 'quantidade' => 4]);
        $usa = $this->cliente('Usa');
        $semUsar = $this->cliente('Sem usar');
        $atrasado = $this->cliente('Atrasado');
        $a1 = Assinatura::create(['cliente_id' => $usa->id, 'plano_id' => $plano->id, 'status' => 'ativo', 'billing_cycle' => 'mensal', 'ciclo_pago_em' => '2026-10-01']);
        Assinatura::create(['cliente_id' => $semUsar->id, 'plano_id' => $plano->id, 'status' => 'ativo', 'billing_cycle' => 'mensal', 'ciclo_pago_em' => '2026-10-01']);
        $a3 = Assinatura::create(['cliente_id' => $atrasado->id, 'plano_id' => $plano->id, 'status' => 'inadimplente', 'billing_cycle' => 'mensal']);
        AssinaturaCobranca::create(['assinatura_id' => $a3->id, 'cliente_id' => $atrasado->id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_1',
            'plano_nome' => 'Plano Clube', 'amount' => 129, 'status' => 'pending', 'due_date' => '2026-10-05']);
        $uso = $this->visita($usa, '2026-10-06');
        $uso->update(['assinante' => true, 'forma_pagamento' => 'plano']);
        $this->atuarComoDono();

        $r = $this->relatorio('assinantes')->assertOk();
        $r->assertJsonPath('kpis.ativos', 2)->assertJsonPath('kpis.usoMedio', 12.5)->assertJsonPath('kpis.semUsar', 1)
            ->assertJsonPath('kpis.atrasadas', 1)->assertJsonPath('kpis.valorAtrasado', 129);
        $this->assertSame(['cobranca_atrasada' => 'Atrasado', 'nao_usa' => 'Sem usar'], collect($r->json('atencao'))->pluck('nome', 'situacao')->all());
        $this->assertSame([['nome' => 'Plano Clube', 'ativos' => 2, 'usoMedio' => 12.5, 'cancelados' => 0]], $r->json('planos'));
        $this->assertNotNull($a1->fresh());
    }

    // ============================================================== fidelidade

    public function test_fidelidade_perto_do_brinde_completos_e_creditos(): void
    {
        $perto = $this->cliente('Perto', ['fidelidade_selos' => 9]);
        $this->cliente('Completo', ['fidelidade_selos' => 10]);
        $this->cliente('Longe', ['fidelidade_selos' => 3]);
        $this->cliente('Com crédito', ['creditos' => 85]);
        $this->visita($perto, '2026-10-06');            // conta selo
        $this->visita($perto, '2026-10-07', servico: 'barba'); // barba não conta selo
        $this->atuarComoDono();

        $r = $this->relatorio('fidelidade')->assertOk();
        $r->assertJsonPath('ativa', true)->assertJsonPath('meta', 10)->assertJsonPath('kpis.selosNoPeriodo', 1)
            ->assertJsonPath('kpis.cartoesCompletos', 1)->assertJsonPath('kpis.perto', 1)->assertJsonPath('kpis.creditosTotal', 85)
            ->assertJsonPath('perto.0.nome', 'Perto')->assertJsonPath('perto.0.faltam', 1)->assertJsonPath('creditos.0.nome', 'Com crédito');
    }

    // ============================================================== satisfação

    public function test_satisfacao_nota_distribuicao_e_avaliacoes_baixas(): void
    {
        $c = $this->cliente('Pedro', ['telefone' => '(11) 97333-5521']);
        $a = $this->visita($c, '2026-10-06');
        $b = $this->visita($c, '2026-10-08', 'b2');
        Avaliacao::create(['cliente_id' => $c->id, 'agendamento_id' => $a->id, 'barbeiro_id' => 'b1', 'estrelas' => 5, 'comentario' => 'Perfeito']);
        Avaliacao::create(['cliente_id' => $c->id, 'agendamento_id' => $b->id, 'barbeiro_id' => 'b2', 'estrelas' => 2, 'comentario' => 'Esperei muito']);
        $this->atuarComoDono();

        $r = $this->relatorio('satisfacao')->assertOk();
        $r->assertJsonPath('kpis.media', 3.5)->assertJsonPath('kpis.avaliacoes', 2)->assertJsonPath('kpis.pctAvaliados', 100)
            ->assertJsonPath('kpis.baixas', 1)->assertJsonPath('baixas.0.comentario', 'Esperei muito')->assertJsonPath('baixas.0.profissional', 'Diego')
            ->assertJsonPath('baixas.0.telefone', '(11) 97333-5521');
        $this->assertSame([1, 0, 0, 1, 0], array_column($r->json('distribuicao'), 'avaliacoes'));
        $this->assertSame(['Rafael' => 5, 'Diego' => 2], collect($r->json('profissionais'))->pluck('media', 'nome')->all());
    }

    // ========================================================= lista de espera

    public function test_lista_de_espera_procura_e_pendentes(): void
    {
        $c = $this->cliente('Quer horário');
        ListaEspera::create(['cliente_id' => $c->id, 'data' => '2026-10-10', 'periodo' => 'manha', 'status' => 'atendido']);
        ListaEspera::create(['cliente_id' => $c->id, 'data' => '2026-10-11', 'periodo' => 'tarde', 'status' => 'aguardando', 'barbeiro_id' => 'b1']);
        ListaEspera::create(['cliente_id' => $c->id, 'data' => '2026-10-17', 'periodo' => 'qualquer', 'status' => 'avisado', 'avisado_em' => now()]);
        $this->atuarComoDono();

        $r = $this->relatorio('espera')->assertOk();
        $r->assertJsonPath('kpis.pedidos', 3)->assertJsonPath('kpis.atendidos', 1)->assertJsonPath('kpis.semHorario', 1)
            ->assertJsonPath('kpis.avisados', 1)->assertJsonPath('porDia.6', 2)->assertJsonPath('pendentes.0.data', '2026-10-17');
        $this->assertSame(['Qualquer profissional' => 2, 'Rafael' => 1], collect($r->json('porProfissional'))->pluck('pedidos', 'nome')->all());
    }

    // ================================================================= cadastro

    public function test_cadastro_incompletos_e_duplicados(): void
    {
        $this->cliente('João da Silva', ['telefone' => '(11) 90000-0001', 'email' => 'j@x.com']);
        $this->cliente('JOAO  DA SILVA', ['telefone' => '(11) 90000-0002', 'email' => null]);
        $this->cliente('Ana', ['telefone' => null, 'email' => 'a@x.com']);
        $this->atuarComoDono();

        $r = $this->relatorio('cadastro')->assertOk();
        $r->assertJsonPath('kpis.total', 3)->assertJsonPath('kpis.incompletos', 2)->assertJsonPath('kpis.duplicados', 1)
            ->assertJsonPath('duplicados.0.motivo', 'nome');
        $this->assertEqualsCanonicalizing([['e-mail'], ['telefone']], array_column($r->json('incompletos'), 'falta'));
    }

    // =============================================================== isolamento

    public function test_so_conta_a_propria_barbearia(): void
    {
        $outra = $this->criarTenant('tenant-b', 'outrabarbearia');
        app(CurrentTenant::class)->run($outra, function () use ($outra) {
            $c = Cliente::factory()->create(['nome' => 'De outra']);
            Barbeiro::create(['id' => 'b9', 'tenant_id' => $outra->id, 'nome' => 'Outro', 'iniciais' => 'OO', 'cor' => '#000', 'especialidades' => 'x',
                'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true, 'dias_trabalho' => [1], 'inicio_min' => 480, 'fim_min' => 1200]);
            Agendamento::create(['tenant_id' => $outra->id, 'cliente_id' => $c->id, 'cliente_nome' => 'De outra', 'servico_nome' => 'Corte',
                'barbeiro_id' => 'b9', 'data' => '2026-10-05', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido']);
        });
        $this->visitas($this->cliente('Daqui'), ['2026-10-06']);
        $this->atuarComoDono();

        $this->relatorio('panorama')->assertOk()->assertJsonPath('carteira.total', 1)->assertJsonPath('kpis.novos', 1);
        $this->relatorio('cadastro')->assertOk()->assertJsonPath('kpis.total', 1);
    }
}

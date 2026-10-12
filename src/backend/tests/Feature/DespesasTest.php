<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Comanda;
use App\Models\Despesa;
use App\Models\DespesaFixa;
use App\Models\Servico;
use App\Models\TenantAuditLog;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Despesas da barbearia e o lucro do mês. Hoje é 15/10/2026, 15h (BRT).
 */
class DespesasTest extends TestCase
{
    use RefreshDatabase;

    private const HOJE = '2026-10-15';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));
        $this->atuarComoDono();
    }

    private function lancar(array $o = [])
    {
        return $this->postJson('/api/despesas', array_merge([
            'data' => '2026-10-05', 'descricao' => 'Conta de luz', 'categoria' => 'contas', 'valor' => 320.5, 'forma' => 'pix',
        ], $o));
    }

    // ============================================================ despesas

    public function test_lanca_e_lista_as_despesas_do_mes_com_totais(): void
    {
        $this->lancar()->assertCreated()->assertJsonPath('situacao', 'paga')->assertJsonPath('valor', 320.5);
        $this->lancar(['data' => '2026-10-10', 'descricao' => 'Aluguel', 'categoria' => 'aluguel', 'valor' => 3000, 'paga' => false]);
        $this->lancar(['data' => '2026-10-20', 'descricao' => 'Internet', 'valor' => 120, 'paga' => false]);
        $this->lancar(['data' => '2026-09-28', 'descricao' => 'Setembro', 'valor' => 100]);

        $r = $this->getJson('/api/despesas?mes=2026-10')->assertOk()
            ->assertJsonCount(3, 'despesas')
            ->assertJsonPath('totais.total', 3440.5)
            ->assertJsonPath('totais.pagas', 320.5)
            ->assertJsonPath('totais.aPagar.quantidade', 2)
            ->assertJsonPath('totais.atrasadas.quantidade', 1)   // aluguel venceu dia 10
            ->assertJsonPath('totais.porCategoria.0.categoria', 'aluguel')
            ->assertJsonPath('anterior.total', 100);
        $this->assertSame(['paga', 'atrasada', 'a_pagar'], array_column($r->json('despesas'), 'situacao'));

        // Sem mês: o atual, no fuso da barbearia.
        $this->getJson('/api/despesas')->assertOk()->assertJsonPath('mes', '2026-10');
    }

    public function test_repetir_todo_mes_cria_a_despesa_fixa(): void
    {
        $id = $this->lancar(['descricao' => 'Aluguel', 'categoria' => 'aluguel', 'valor' => 3000, 'data' => '2026-10-10', 'repetirTodoMes' => true])
            ->assertCreated()->json('fixaId');

        $fixa = DespesaFixa::query()->findOrFail($id);
        $this->assertSame([10, 3000.0, true], [$fixa->dia, $fixa->valor, $fixa->ativa]);
        $this->getJson('/api/despesas?mes=2026-10')->assertJsonPath('fixas.0.lancadaId', Despesa::query()->value('id'));
        $this->getJson('/api/despesas?mes=2026-11')->assertJsonPath('fixas.0.lancadaId', null);
    }

    public function test_edita_marca_como_paga_e_exclui_com_auditoria(): void
    {
        $id = $this->lancar(['paga' => false])->json('id');

        $this->patchJson("/api/despesas/{$id}", ['paga' => true, 'valor' => 330])->assertOk()
            ->assertJsonPath('paga', true)->assertJsonPath('valor', 330);
        $this->deleteJson("/api/despesas/{$id}")->assertNoContent();

        $this->getJson('/api/despesas?mes=2026-10')->assertJsonCount(0, 'despesas');
        $this->assertNotNull(Despesa::withTrashed()->find($id)?->deleted_at);
        $this->assertSame(
            ['despesa_lancada', 'despesa_alterada', 'despesa_excluida'],
            TenantAuditLog::query()->orderBy('id')->pluck('action')->all(),
        );
    }

    public function test_valida_os_campos(): void
    {
        $this->lancar(['valor' => 0, 'categoria' => 'festa', 'descricao' => ''])->assertUnprocessable()
            ->assertJsonValidationErrors(['valor', 'categoria', 'descricao'])
            ->assertJsonPath('errors.categoria.0', 'Escolha uma categoria da lista.');
        $this->lancar(['data' => '05/10/2026'])->assertUnprocessable()->assertJsonValidationErrors('data');
    }

    // =============================================================== fixas

    public function test_lanca_as_fixas_no_mes_uma_vez_so(): void
    {
        $aluguel = $this->postJson('/api/despesas/fixas', ['descricao' => 'Aluguel', 'categoria' => 'aluguel', 'valor' => 3000, 'dia' => 10])->assertCreated()->json('id');
        $this->postJson('/api/despesas/fixas', ['descricao' => 'Internet', 'categoria' => 'contas', 'valor' => 120, 'dia' => 31]);
        $pausada = $this->postJson('/api/despesas/fixas', ['descricao' => 'Pausada', 'categoria' => 'outros', 'valor' => 50, 'dia' => 5])->json('id');
        $this->patchJson("/api/despesas/fixas/{$pausada}", ['ativa' => false])->assertOk()->assertJsonPath('ativa', false);

        $this->postJson('/api/despesas/fixas/lancar', ['mes' => '2026-10'])->assertOk()->assertJsonPath('lancadas', 2);
        $this->postJson('/api/despesas/fixas/lancar', ['mes' => '2026-10'])->assertOk()->assertJsonPath('lancadas', 0);

        $outubro = collect($this->getJson('/api/despesas?mes=2026-10')->json('despesas'))->keyBy('descricao');
        $this->assertSame(['2026-10-10', true], [$outubro['Aluguel']['data'], $outubro['Aluguel']['paga']]);   // já venceu: entra paga
        $this->assertSame(['2026-10-31', false], [$outubro['Internet']['data'], $outubro['Internet']['paga']]); // ainda vai vencer

        // Fevereiro não tem dia 31: cai no último dia.
        $this->postJson('/api/despesas/fixas/lancar', ['mes' => '2027-02', 'ids' => [$aluguel]])->assertJsonPath('lancadas', 1);
        $this->postJson('/api/despesas/fixas/lancar', ['mes' => '2027-02'])->assertJsonPath('lancadas', 1);
        $this->assertSame('2027-02-28', Despesa::query()->where('competencia', '2027-02')->where('descricao', 'Internet')->value('data')?->toDateString());

        // Excluir o lançamento e lançar de novo traz de volta, com o valor atual da fixa.
        $id = $outubro['Aluguel']['id'];
        $this->deleteJson("/api/despesas/{$id}")->assertNoContent();
        $this->patchJson("/api/despesas/fixas/{$aluguel}", ['valor' => 3200]);
        $this->postJson('/api/despesas/fixas/lancar', ['mes' => '2026-10'])->assertJsonPath('lancadas', 1);
        $this->assertEquals(3200, Despesa::query()->find($id)?->valor);
    }

    public function test_nao_muda_a_fixa_para_um_mes_em_que_ela_ja_entrou(): void
    {
        $fixa = $this->postJson('/api/despesas/fixas', ['descricao' => 'Aluguel', 'categoria' => 'aluguel', 'valor' => 3000, 'dia' => 10, 'lancarNoMes' => '2026-10'])->json('id');
        $this->postJson('/api/despesas/fixas/lancar', ['mes' => '2026-11']);
        $outubro = Despesa::query()->where('competencia', '2026-10')->value('id');

        $this->patchJson("/api/despesas/{$outubro}", ['data' => '2026-11-03'])->assertUnprocessable()
            ->assertJsonPath('errors.data.0', 'Esta despesa fixa já está lançada nesse mês.');

        // Excluir a fixa mantém o que já foi lançado.
        $this->deleteJson("/api/despesas/fixas/{$fixa}")->assertNoContent();
        $this->assertSame(2, Despesa::query()->whereNull('despesa_fixa_id')->count());
    }

    // ============================================================== acesso

    public function test_so_dono_e_gerente_veem_e_lancam_despesas(): void
    {
        foreach (['barbeiro', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->getJson('/api/despesas')->assertForbidden();
            $this->lancar()->assertForbidden();
        }
        $this->atuarComo('gerente');
        $this->lancar()->assertCreated();
    }

    public function test_so_ve_as_despesas_da_propria_barbearia(): void
    {
        $outra = $this->criarTenant('tenant-b', 'outrabarbearia');
        app(CurrentTenant::class)->run($outra, fn () => Despesa::create(['data' => '2026-10-05', 'descricao' => 'De outra', 'categoria' => 'outros', 'valor' => 999]));
        $this->atuarComoDono();
        $this->lancar();

        $this->getJson('/api/despesas?mes=2026-10')->assertJsonCount(1, 'despesas')->assertJsonPath('totais.total', 320.5);
        $deOutra = Despesa::withoutGlobalScopes()->where('descricao', 'De outra')->value('id');
        $this->deleteJson("/api/despesas/{$deOutra}")->assertNotFound();
    }

    // =============================================================== lucro

    public function test_lucro_e_receita_menos_comissoes_menos_despesas(): void
    {
        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => $this->tenant->id, 'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#000', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        Servico::create(['id' => 'corte', 'tenant_id' => $this->tenant->id, 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 100, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->garantirCliente('c1');
        Agendamento::create([
            'tenant_id' => $this->tenant->id, 'cliente_id' => 'c1', 'cliente_nome' => 'Cliente', 'servico_id' => 'corte', 'servico_nome' => 'Corte',
            'barbeiro_id' => 'b1', 'data' => '2026-09-08', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido',
        ]);
        $comanda = Comanda::create(['numero' => '1', 'cliente_id' => 'c1', 'cliente_nome' => 'Cliente', 'barbeiro_id' => 'b1', 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => '2026-09-08 15:00:00']);
        $comanda->itens()->create(['nome' => 'Corte', 'tipo' => 'servico', 'quantidade' => 1, 'servico_id' => 'corte', 'valor' => 100, 'coberto' => false]);
        $p = $comanda->pagamentos()->create(['forma' => 'pix', 'valor' => 1000]);
        DB::table('comanda_pagamentos')->where('id', $p->id)->update(['created_at' => '2026-09-08 15:00:00']);
        $this->lancar(['data' => '2026-09-10', 'descricao' => 'Aluguel', 'categoria' => 'aluguel', 'valor' => 500]);
        $this->lancar(['data' => '2026-09-12', 'descricao' => 'Luz', 'valor' => 100]);
        $this->postJson('/api/despesas/fixas', ['descricao' => 'Internet', 'categoria' => 'contas', 'valor' => 120, 'dia' => 20]);

        // 1.000 de receita − 40 de comissão − 600 de despesas = 360.
        $this->getJson('/api/relatorios/faturamento/lucro?de=2026-09-01&ate=2026-09-30')->assertOk()
            ->assertJsonPath('kpis.receita', 1000)->assertJsonPath('kpis.comissoes', 40)->assertJsonPath('kpis.despesas', 600)
            ->assertJsonPath('kpis.lucro', 360)->assertJsonPath('kpis.margem', 36)
            ->assertJsonPath('despesas.0.categoria', 'aluguel')
            ->assertJsonPath('fixasPendentes.quantidade', 1)->assertJsonPath('fixasPendentes.valor', 120)
            ->assertJsonPath('semDespesas', false)
            ->assertJsonCount(6, 'meses')->assertJsonPath('meses.5.lucro', 360);

        // Outubro em andamento: o que vence depois de hoje fica à parte.
        $this->lancar(['data' => '2026-10-25', 'descricao' => 'Aluguel', 'categoria' => 'aluguel', 'valor' => 500, 'paga' => false]);
        $this->getJson('/api/relatorios/faturamento/lucro?de=2026-10-01&ate=2026-10-31')->assertOk()
            ->assertJsonPath('kpis.despesas', 0)->assertJsonPath('depois.valor', 500)
            ->assertJsonPath('kpis.lucroAnterior', 360); // setembro até o dia 15 (tudo de setembro caiu antes)
    }
}

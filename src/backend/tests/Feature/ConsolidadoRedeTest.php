<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Enums\UserType;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Barbeiro;
use App\Models\Comanda;
use App\Models\Organization;
use App\Models\OrganizationMember;
use App\Models\Plano;
use App\Models\PlatformAuditLog;
use App\Models\Servico;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use App\Support\Relatorios\RelatoriosDeComissoes;
use App\Support\Relatorios\RelatoriosDeFaturamento;
use App\Support\Relatorios\RelatoriosDeOcupacao;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/**
 * Relatório consolidado da rede: só o dono da matriz com acesso liberado pela
 * AW Code (conferido a cada pedido), uma linha por unidade ativa com as
 * regras dos relatórios dela, total somado pelos brutos e nada de outra rede
 * nem de dado pessoal. Hoje é 15/10/2026; os dados são de setembro.
 *
 * Matriz: 1 profissional, comanda de R$ 100 (serviço), corte concluído
 * (R$ 50, 40% = R$ 20), assinatura mensal de R$ 100.
 * Filial: 2 profissionais, comanda de R$ 200 (R$ 150 serviço + R$ 50
 * produto), corte concluído (R$ 100, 50% = R$ 50), assinatura trimestral de
 * R$ 90 (MRR R$ 30) e uma mensalidade paga de R$ 60 (fora do ticket).
 */
class ConsolidadoRedeTest extends TestCase
{
    use RefreshDatabase;

    private const HOJE = '2026-10-15';

    private Organization $rede;

    private Tenant $filial;

    private Tenant $outra;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse(self::HOJE.' 15:00', config('tenant.timezone')));

        $this->tenant->update(['nome' => 'Navalha Matriz']);
        $this->filial = $this->criarTenant('filial', 'filial', ['nome' => 'Navalha Centro']);
        $this->outra = $this->criarTenant('outra', 'outra', ['nome' => 'Outra Rede Unidade']);

        $this->rede = Organization::create(['nome' => 'Rede Navalha', 'status' => Organization::STATUS_ACTIVE]);
        foreach ([$this->tenant, $this->filial] as $t) {
            $t->forceFill(['organization_id' => $this->rede->id])->save();
        }
        $this->rede->forceFill(['primary_tenant_id' => $this->tenant->id])->save();
        $outraRede = Organization::create(['nome' => 'Outra Rede', 'status' => Organization::STATUS_ACTIVE]);
        $this->outra->forceFill(['organization_id' => $outraRede->id])->save();
        $outraRede->forceFill(['primary_tenant_id' => $this->outra->id])->save();

        $this->dadosDaUnidade($this->tenant, 'm', ['m1'], 100, 0, 50, 40, ['mensal', 100]);
        $this->dadosDaUnidade($this->filial, 'f', ['f1', 'f2'], 150, 50, 100, 50, ['trimestral', 90], mensalidadePaga: 60);
        $this->dadosDaUnidade($this->outra, 'o', ['o1'], 999, 0, 500, 50, ['mensal', 700]);
        $this->comoTenant($this->tenant);

        $this->admin = new User;
        $this->admin->forceFill([
            'name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $this->admin->saveQuietly();
    }

    /** @param  list<string>  $barbeiros  @param  array{0: string, 1: float}  $assinatura */
    private function dadosDaUnidade(Tenant $t, string $p, array $barbeiros, float $servico, float $produto, float $corte, float $comissao, array $assinatura, float $mensalidadePaga = 0): void
    {
        $this->comoTenant($t);
        $t->update(['horarios' => Expediente::horariosPadrao()]);
        foreach ($barbeiros as $id) {
            Barbeiro::create([
                'id' => $id, 'nome' => "Profissional {$id}", 'iniciais' => 'XX', 'cor' => '#000', 'especialidades' => 'x',
                'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6],
                'inicio_min' => 540, 'fim_min' => 1140, 'intervalo_inicio_min' => 720, 'intervalo_fim_min' => 780,
            ]);
        }
        Servico::create(['id' => "corte-{$p}", 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => $corte, 'comissao_pct' => $comissao, 'tipo' => 'servico', 'ativo' => true]);
        $cliente = $this->garantirCliente("c-{$p}", ['nome' => "Cliente Secreto {$p}", 'telefone' => "1199999000{$p}"]);
        Agendamento::create([
            'cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome, 'servico_id' => "corte-{$p}", 'servico_nome' => 'Corte',
            'barbeiro_id' => $barbeiros[0], 'data' => '2026-09-08', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido',
            'pago' => false, 'assinante' => false,
        ]);

        $comanda = Comanda::create([
            'numero' => '1', 'cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome, 'barbeiro_id' => $barbeiros[0],
            'barbeiro_nome' => 'X', 'status' => 'fechada', 'fechada_em' => '2026-09-12 15:00:00',
        ]);
        $comanda->itens()->create(['tipo' => 'servico', 'nome' => 'Corte', 'valor' => $servico, 'quantidade' => 1, 'coberto' => false]);
        if ($produto > 0) {
            $comanda->itens()->create(['tipo' => 'produto', 'nome' => 'Pomada', 'valor' => $produto, 'quantidade' => 1, 'coberto' => false]);
        }
        $pg = $comanda->pagamentos()->create(['forma' => 'pix', 'valor' => $servico + $produto]);
        DB::table('comanda_pagamentos')->where('id', $pg->id)->update(['created_at' => '2026-09-12 15:00:00']);

        $plano = Plano::create(['nome' => 'Clube', 'preco_mensal' => $assinatura[1], 'ciclo' => $assinatura[0]]);
        $a = Assinatura::create([
            'cliente_id' => $cliente->id, 'plano_id' => $plano->id, 'status' => 'ativo',
            'contracted_price' => $assinatura[1], 'billing_cycle' => $assinatura[0],
        ]);
        if ($mensalidadePaga > 0) {
            AssinaturaCobranca::create([
                'assinatura_id' => $a->id, 'cliente_id' => $cliente->id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_'.$p, 'plano_nome' => 'Clube',
                'amount' => $mensalidadePaga, 'status' => 'paid', 'method' => 'credit_card', 'paid_at' => '2026-09-15 13:00:00',
            ]);
        }
    }

    private function liberar(User $user, ?Tenant $tenant = null): OrganizationMember
    {
        return OrganizationMember::create([
            'organization_id' => $this->rede->id, 'tenant_id' => ($tenant ?? $this->tenant)->id, 'user_id' => $user->id,
            'concedido_em' => now(),
        ]);
    }

    private function donoLiberado(): User
    {
        $dono = $this->atuarComoDono();
        $this->liberar($dono);

        return $dono;
    }

    private function consolidado(string $de = '2026-09-01', string $ate = '2026-09-30')
    {
        return $this->getJson("/api/rede/consolidado?de={$de}&ate={$ate}");
    }

    private function comoPlataforma(): void
    {
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($this->admin);
    }

    // ================================================================= números

    public function test_linhas_por_unidade_e_total_pelos_brutos(): void
    {
        $this->donoLiberado();

        $res = $this->consolidado()->assertOk()
            ->assertJsonPath('periodo', ['de' => '2026-09-01', 'ate' => '2026-09-30'])
            ->assertJsonPath('rede', ['id' => $this->rede->id, 'nome' => 'Rede Navalha'])
            ->assertJsonPath('fusoUnico', true)
            ->assertJsonPath('fuso', config('tenant.timezone'))
            ->assertJsonCount(2, 'unidades');

        [$filial, $matriz] = $res->json('unidades'); // por nome: Centro, Matriz
        $this->assertSame(['filial', false], [$filial['id'], $filial['matriz']]);
        $this->assertSame([$this->tenant->id, true], [$matriz['id'], $matriz['matriz']]);

        $this->assertEquals(100, $matriz['faturamento']);
        $this->assertSame(1, $matriz['vendas']);
        $this->assertEquals(100, $matriz['ticketMedio']);
        $this->assertEquals(20, $matriz['comissoes']);
        $this->assertEquals(100, $matriz['mrr']);
        $this->assertSame(1, $matriz['assinaturasAtivas']);

        // Mensalidade entra no faturamento, mas não no ticket médio.
        $this->assertEquals(260, $filial['faturamento']);
        $this->assertSame(1, $filial['vendas']);
        $this->assertEquals(200, $filial['ticketMedio']);
        $this->assertEquals(50, $filial['comissoes']);
        $this->assertEquals(30, $filial['mrr']);

        $total = $res->json('total');
        $this->assertEquals(360, $total['faturamento']);
        $this->assertSame(2, $total['vendas']);
        $this->assertEquals(150, $total['ticketMedio']); // (100 + 200) ÷ 2, sem a mensalidade
        $this->assertEquals(70, $total['comissoes']);
        $this->assertEquals(130, $total['mrr']);
        $this->assertSame(2, $total['assinaturasAtivas']);
    }

    public function test_ocupacao_do_total_e_recalculada_pelos_minutos_e_bate_com_o_relatorio_de_cada_unidade(): void
    {
        // Matriz com mais agenda vendida que a filial: a média dos percentuais
        // das unidades seria diferente da taxa da rede.
        Agendamento::create([
            'cliente_id' => 'c-m', 'cliente_nome' => 'X', 'servico_id' => 'corte-m', 'servico_nome' => 'Corte',
            'barbeiro_id' => 'm1', 'data' => '2026-09-09', 'inicio_min' => 600, 'duracao_min' => 120, 'status' => 'confirmado',
            'pago' => false, 'assinante' => false,
        ]);
        $this->donoLiberado();
        $res = $this->consolidado()->assertOk();
        [$filial, $matriz] = $res->json('unidades');

        foreach ([[$matriz, $this->tenant], [$filial, $this->filial]] as [$linha, $t]) {
            $taxa = app(CurrentTenant::class)->run($t, fn () => (new RelatoriosDeOcupacao($t, '2026-09-01', '2026-09-30'))->gerar('taxa')['kpis']);
            $this->assertSame($taxa['disponivel'], $linha['minutosDisponiveis']);
            $this->assertSame($taxa['vendido'], $linha['minutosVendidos']);
            $this->assertEquals($taxa['pct'], $linha['ocupacao']);
            $resumo = app(CurrentTenant::class)->run($t, fn () => (new RelatoriosDeFaturamento($t, '2026-09-01', '2026-09-30'))->gerar('resumo')['kpis']);
            $this->assertEquals($resumo['receita'], $linha['faturamento']);
            $this->assertEquals($resumo['ticketMedio'], $linha['ticketMedio']);
        }

        $this->assertSame(11640, $matriz['minutosDisponiveis']); // 1 profissional em setembro
        $this->assertSame(23280, $filial['minutosDisponiveis']); // 2 profissionais
        $this->assertSame(150, $matriz['minutosVendidos']);
        $this->assertSame(30, $filial['minutosVendidos']);

        $total = $res->json('total');
        $this->assertSame(34920, $total['minutosDisponiveis']);
        $this->assertSame(180, $total['minutosVendidos']);
        $this->assertEquals(round(180 / 34920 * 100, 1), $total['ocupacao']);
        // Nunca a média dos percentuais das unidades.
        $this->assertNotEquals(round(($matriz['ocupacao'] + $filial['ocupacao']) / 2, 1), $total['ocupacao']);
    }

    /**
     * Centavos fracionários: R$ 10,05 a 50% = R$ 5,025 por atendimento. Somar
     * comissões já arredondadas por profissional daria R$ 0,01 a mais que o
     * KPI de Comissões; o consolidado soma os brutos e arredonda no fim.
     */
    public function test_comissoes_somam_brutos_por_profissional_e_entre_unidades(): void
    {
        $fino = fn (string $p) => Servico::create(['id' => "fino-{$p}", 'nome' => 'Acabamento', 'duracao_min' => 30, 'preco' => 10.05, 'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true]);
        $horario = fn (string $p, string $barbeiro, int $inicio) => Agendamento::create([
            'cliente_id' => "c-{$p}", 'cliente_nome' => 'X', 'servico_id' => "fino-{$p}", 'servico_nome' => 'Acabamento',
            'barbeiro_id' => $barbeiro, 'data' => '2026-09-10', 'inicio_min' => $inicio, 'duracao_min' => 30, 'status' => 'concluido',
            'pago' => false, 'assinante' => false,
        ]);
        $this->comoTenant($this->tenant);
        $this->garantirBarbeiro('m2');
        $fino('m');
        $horario('m', 'm1', 660);
        $horario('m', 'm2', 660);
        $this->comoTenant($this->filial);
        $fino('f');
        $horario('f', 'f2', 660);
        $this->comoTenant($this->tenant);
        $this->donoLiberado();

        $res = $this->consolidado()->assertOk();
        [$filial, $matriz] = $res->json('unidades');

        $kpi = fn (Tenant $t) => app(CurrentTenant::class)->run($t, fn () => (new RelatoriosDeComissoes($t, '2026-09-01', '2026-09-30'))->gerar('profissional')['kpis']['comissao']);
        $bruto = fn (Tenant $t) => app(CurrentTenant::class)->run($t, fn () => (new RelatoriosDeComissoes($t, '2026-09-01', '2026-09-30'))->comissaoBruta());
        // 20 + 5,025 + 5,025 = 30,05 (somando 25,03 + 5,03 daria 30,06).
        $this->assertEquals(30.05, $matriz['comissoes']);
        $this->assertEquals($kpi($this->tenant), $matriz['comissoes']);
        $this->assertEquals($kpi($this->filial), $filial['comissoes']);
        // Total da rede: brutos das unidades (30,05 + 55,025) arredondados uma vez.
        $this->assertEquals(round($bruto($this->tenant) + $bruto($this->filial), 2), $res->json('total.comissoes'));
        $this->assertEqualsWithDelta(85.075, $res->json('total.comissoes'), 0.0051);
    }

    public function test_outra_rede_e_unidade_inativa_nunca_entram_e_nada_pessoal_sai(): void
    {
        $inativa = $this->criarTenant('inativa', 'inativa', ['nome' => 'Aaa Inativa', 'status' => TenantStatus::Suspended]);
        $inativa->forceFill(['organization_id' => $this->rede->id])->save();
        $this->comoTenant($this->tenant);
        $this->donoLiberado();

        $res = $this->consolidado()->assertOk();

        $this->assertSame(['filial', $this->tenant->id], array_column($res->json('unidades'), 'id'));
        $corpo = $res->getContent();
        foreach (['Outra Rede Unidade', 'Cliente Secreto', '1199999000', 'Profissional', 'Aaa Inativa'] as $proibido) {
            $this->assertStringNotContainsString($proibido, $corpo);
        }
        $this->assertSame(
            ['id', 'nome', 'matriz', 'timezone', 'faturamento', 'vendas', 'ticketMedio', 'minutosDisponiveis', 'minutosVendidos', 'ocupacao', 'comissoes', 'mrr', 'assinaturasAtivas'],
            array_keys($res->json('unidades.0')),
        );
        // Os R$ 999 da outra rede não entram no total.
        $this->assertEquals(360, $res->json('total.faturamento'));
    }

    public function test_dados_de_uma_unidade_nao_vazam_na_linha_de_outra(): void
    {
        $this->comoTenant($this->filial);
        Agendamento::query()->delete();
        Comanda::query()->each(fn (Comanda $c) => $c->pagamentos()->delete());
        $this->comoTenant($this->tenant);
        $this->donoLiberado();

        $res = $this->consolidado()->assertOk();
        [$filial, $matriz] = $res->json('unidades');

        $this->assertEquals(60, $filial['faturamento']); // só a mensalidade dela
        $this->assertEquals(0, $filial['comissoes']);
        $this->assertSame(0, $filial['minutosVendidos']);
        $this->assertEquals(100, $matriz['faturamento']);
        $this->assertEquals(20, $matriz['comissoes']);
    }

    public function test_fusos_diferentes_mostram_so_as_unidades(): void
    {
        $this->filial->update(['timezone' => 'America/Manaus']);
        $this->donoLiberado();

        $this->consolidado()->assertOk()
            ->assertJsonPath('fusoUnico', false)
            ->assertJsonPath('fuso', null)
            ->assertJsonPath('total', null)
            ->assertJsonCount(2, 'unidades')
            ->assertJsonPath('unidades.0.timezone', 'America/Manaus');
    }

    // ================================================================= período

    public function test_periodo_invalido_ou_maior_que_um_ano_e_recusado(): void
    {
        $this->donoLiberado();

        $this->consolidado('2026-09-30', '2026-09-01')->assertUnprocessable()->assertJsonValidationErrors('ate');
        $this->consolidado('2025-01-01', '2026-01-03')->assertUnprocessable()->assertJsonValidationErrors('ate');
        $this->consolidado('2026-13-01', '2026-09-01')->assertUnprocessable()->assertJsonValidationErrors('de');
        $this->getJson('/api/rede/consolidado')->assertUnprocessable()->assertJsonValidationErrors(['de', 'ate']);
        $this->consolidado('2025-01-01', '2026-01-02')->assertOk();
    }

    // ================================================================== acesso

    public function test_dono_sem_acesso_concedido_recebe_403(): void
    {
        $this->atuarComoDono();

        $this->consolidado()->assertForbidden();
        $this->getJson('/api/rede/consolidado/acesso')->assertOk()->assertExactJson(['pode' => false]);
    }

    public function test_dono_liberado_ve_o_menu(): void
    {
        $this->donoLiberado();

        $this->getJson('/api/rede/consolidado/acesso')->assertOk()->assertExactJson(['pode' => true]);
    }

    public function test_gerente_recebe_403_mesmo_com_acesso_gravado(): void
    {
        $gerente = $this->atuarComo('gerente');
        $this->liberar($gerente);

        $this->consolidado()->assertForbidden();
        $this->getJson('/api/rede/consolidado/acesso')->assertOk()->assertExactJson(['pode' => false]);
    }

    public function test_dono_da_filial_recebe_403(): void
    {
        $dono = $this->atuarComoDono($this->filial);
        $this->liberar($dono, $this->filial);
        $this->comoTenant($this->filial);

        $this->consolidado()->assertForbidden();
        $this->getJson('/api/rede/consolidado/acesso')->assertOk()->assertExactJson(['pode' => false]);
    }

    public function test_dono_da_matriz_no_endereco_da_filial_e_recusado(): void
    {
        config()->set('tenant.local_subdomain', null);
        $this->donoLiberado();
        app(CurrentTenant::class)->forget();

        // A sessão da matriz não vale no endereço da filial (EnsureTenantPrincipal: 401).
        $this->getJson('http://filial.'.config('tenant.domain').'/api/rede/consolidado?de=2026-09-01&ate=2026-09-30')->assertUnauthorized();
        app(CurrentTenant::class)->forget();
        $this->getJson('http://filial.'.config('tenant.domain').'/api/rede/consolidado/acesso')->assertUnauthorized();
        app(CurrentTenant::class)->forget();
        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/rede/consolidado?de=2026-09-01&ate=2026-09-30')->assertOk();
    }

    public function test_revogar_vale_no_pedido_seguinte(): void
    {
        $dono = $this->donoLiberado();
        $this->consolidado()->assertOk();

        OrganizationMember::where('user_id', $dono->id)->update(['disabled_at' => now()]);

        $this->consolidado()->assertForbidden();
        $this->getJson('/api/rede/consolidado/acesso')->assertExactJson(['pode' => false]);
    }

    public function test_dono_desativado_ou_sem_perfil_de_dono_e_recusado(): void
    {
        $dono = $this->donoLiberado();
        $dono->forceFill(['disabled_at' => now()])->save();
        // Conta desativada perde a sessão no painel inteiro (401).
        $this->consolidado()->assertUnauthorized();

        $dono->forceFill(['disabled_at' => null])->save();
        Role::findOrCreate('gerente', 'web');
        $dono->syncRoles(['gerente']);
        $this->consolidado()->assertForbidden();
    }

    public function test_rede_desativada_ou_matriz_trocada_corta_o_acesso(): void
    {
        $this->donoLiberado();

        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->consolidado()->assertForbidden();

        $this->rede->update(['status' => Organization::STATUS_ACTIVE]);
        $this->rede->forceFill(['primary_tenant_id' => 'filial'])->save();
        $this->consolidado()->assertForbidden();
    }

    public function test_barbearia_fora_de_rede_recebe_403(): void
    {
        $solta = $this->criarTenant('solta', 'solta');
        $this->comoTenant($solta);
        $this->atuarComoDono($solta);

        $this->consolidado()->assertForbidden();
    }

    // ============================================ acessos (plataforma)

    public function test_plataforma_lista_concede_e_revoga_com_auditoria(): void
    {
        $dono = $this->atuarComoDono();
        $dono->forceFill(['name' => 'Ana Dona', 'email' => 'ana@navalha.com'])->save();
        $this->atuarComo('gerente');
        $desativado = $this->atuarComoDono();
        $desativado->forceFill(['disabled_at' => now()])->save();
        $this->atuarComoDono($this->filial);
        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        $this->comoPlataforma();

        $this->getJson($url)->assertOk()->assertExactJson(['donos' => [
            ['userId' => (string) $dono->id, 'nome' => 'Ana Dona', 'email' => 'ana@navalha.com', 'ativo' => false, 'concedidoEm' => null, 'elegivel' => true, 'motivo' => null],
        ]]);

        $this->postJson($url, ['userId' => (string) $dono->id])->assertOk()
            ->assertJsonPath('donos.0.ativo', true)
            ->assertJsonPath('donos.0.concedidoEm', now()->toIso8601String());
        $this->postJson($url, ['userId' => $dono->id])->assertOk()->assertJsonPath('donos.0.ativo', true);
        $this->assertSame(1, PlatformAuditLog::where('action', 'organization_report_access_granted')->count());
        $acesso = OrganizationMember::sole();
        $this->assertSame([$this->tenant->id, 'consolidado'], [$acesso->tenant_id, $acesso->papel]);

        $this->deleteJson("{$url}/{$dono->id}")->assertOk()->assertJsonPath('donos.0.ativo', false);
        $this->deleteJson("{$url}/{$dono->id}")->assertOk();
        $this->assertSame(1, PlatformAuditLog::where('action', 'organization_report_access_revoked')->count());
        $this->assertNotNull(OrganizationMember::sole()->disabled_at);

        // Conceder de novo reativa o mesmo registro.
        $this->postJson($url, ['userId' => (string) $dono->id])->assertOk()->assertJsonPath('donos.0.ativo', true);
        $this->assertSame(1, OrganizationMember::count());
    }

    /** @return array<string, mixed>|null */
    private function linhaDoAcesso(string $url, User $u): ?array
    {
        return collect($this->getJson($url)->assertOk()->json('donos'))->firstWhere('userId', (string) $u->id);
    }

    public function test_acesso_de_quem_perdeu_o_perfil_fica_visivel_sem_valer_e_pode_ser_revogado(): void
    {
        $dono = $this->donoLiberado();
        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        Role::findOrCreate('gerente', 'web');
        $dono->syncRoles(['gerente']);

        $this->consolidado()->assertForbidden();
        $this->comoPlataforma();
        $this->assertSame(['ativo' => true, 'elegivel' => false, 'motivo' => 'Não é mais dono da matriz.'],
            array_intersect_key($this->linhaDoAcesso($url, $dono), array_flip(['ativo', 'elegivel', 'motivo'])));
        $this->postJson($url, ['userId' => (string) $dono->id])->assertUnprocessable()->assertJsonValidationErrors('userId');

        // Voltou a ser dono sem a AW Code revogar: o acesso guardado volta a valer.
        $dono->syncRoles(['dono']);
        $this->assertTrue($this->linhaDoAcesso($url, $dono)['elegivel']);
        $dono->syncRoles(['gerente']);

        $this->deleteJson("{$url}/{$dono->id}")->assertOk();
        $this->assertNull($this->linhaDoAcesso($url, $dono));
        $this->assertNotNull(OrganizationMember::sole()->disabled_at);
        $this->assertSame(1, PlatformAuditLog::where('action', 'organization_report_access_revoked')->count());
    }

    public function test_acesso_de_conta_desativada_aparece_com_o_motivo(): void
    {
        $dono = $this->donoLiberado();
        $dono->forceFill(['disabled_at' => now()])->save();
        $this->comoPlataforma();

        $linha = $this->linhaDoAcesso("/api/platform/organizations/{$this->rede->id}/acessos-consolidado", $dono);
        $this->assertSame([true, false, 'A conta está desativada.'], [$linha['ativo'], $linha['elegivel'], $linha['motivo']]);
    }

    public function test_acesso_da_matriz_anterior_aparece_nao_vale_e_pode_ser_revogado(): void
    {
        $dono = $this->donoLiberado();
        $donoFilial = $this->atuarComoDono($this->filial);
        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        $this->rede->forceFill(['primary_tenant_id' => 'filial'])->save();

        $this->comoPlataforma();
        $donos = collect($this->getJson($url)->assertOk()->json('donos'));
        $this->assertEqualsCanonicalizing([(string) $donoFilial->id, (string) $dono->id], $donos->pluck('userId')->all());
        $antigo = $donos->firstWhere('userId', (string) $dono->id);
        $this->assertSame([true, false, 'Não é da matriz atual da rede.'], [$antigo['ativo'], $antigo['elegivel'], $antigo['motivo']]);
        $this->assertSame([false, true], [$donos->firstWhere('userId', (string) $donoFilial->id)['ativo'], $donos->firstWhere('userId', (string) $donoFilial->id)['elegivel']]);

        // A antiga matriz não vê o consolidado.
        $this->comoTenant($this->tenant);
        Sanctum::actingAs($dono);
        $this->consolidado()->assertForbidden();

        $this->comoPlataforma();
        $this->deleteJson("{$url}/{$dono->id}")->assertOk();
        $this->assertNull($this->linhaDoAcesso($url, $dono));

        // Mesmo voltando a ser a matriz, o acesso revogado não volta sozinho.
        $this->rede->forceFill(['primary_tenant_id' => $this->tenant->id])->save();
        $this->comoTenant($this->tenant);
        Sanctum::actingAs($dono);
        $this->consolidado()->assertForbidden();
    }

    public function test_rede_desativada_mostra_o_motivo_para_todos(): void
    {
        $dono = $this->donoLiberado();
        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->comoPlataforma();

        $linha = $this->linhaDoAcesso("/api/platform/organizations/{$this->rede->id}/acessos-consolidado", $dono);
        $this->assertSame([true, false, 'A rede está desativada.'], [$linha['ativo'], $linha['elegivel'], $linha['motivo']]);
    }

    public function test_matriz_suspensa_mostra_o_motivo_e_nao_concede(): void
    {
        $dono = $this->donoLiberado();
        $outro = $this->atuarComoDono();
        $this->tenant->update(['status' => TenantStatus::Suspended]);
        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        $this->comoPlataforma();

        $linha = $this->linhaDoAcesso($url, $dono);
        $this->assertSame([true, false, 'A matriz está suspensa ou desativada.'], [$linha['ativo'], $linha['elegivel'], $linha['motivo']]);
        $this->assertSame([false, false], [$this->linhaDoAcesso($url, $outro)['ativo'], $this->linhaDoAcesso($url, $outro)['elegivel']]);
        $this->postJson($url, ['userId' => (string) $outro->id])->assertUnprocessable()->assertJsonValidationErrors('userId');
        $this->assertSame(1, OrganizationMember::count());

        // O acesso guardado volta a valer com a matriz reativada.
        $this->tenant->update(['status' => TenantStatus::Active]);
        $this->assertTrue($this->linhaDoAcesso($url, $dono)['elegivel']);
    }

    public function test_plataforma_so_concede_a_dono_ativo_da_matriz(): void
    {
        $gerente = $this->atuarComo('gerente');
        $donoFilial = $this->atuarComoDono($this->filial);
        $desativado = $this->atuarComoDono();
        $desativado->forceFill(['disabled_at' => now()])->save();
        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        $this->comoPlataforma();

        foreach ([$gerente->id, $donoFilial->id, $desativado->id, 999999, 'abc', [(string) $gerente->id], ['id' => 1], '1.5', -1] as $id) {
            $this->postJson($url, ['userId' => $id])->assertUnprocessable()->assertJsonValidationErrors('userId');
        }
        $this->postJson($url, [])->assertUnprocessable()->assertJsonValidationErrors('userId');
        $this->assertSame(0, OrganizationMember::count());
    }

    public function test_plataforma_rede_sem_matriz_ou_desativada(): void
    {
        $dono = $this->atuarComoDono();
        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        $this->comoPlataforma();

        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->postJson($url, ['userId' => (string) $dono->id])->assertUnprocessable()->assertJsonValidationErrors('userId');

        $this->rede->update(['status' => Organization::STATUS_ACTIVE]);
        $this->rede->forceFill(['primary_tenant_id' => null])->save();
        $this->getJson($url)->assertOk()->assertExactJson(['donos' => []]);
        $this->postJson($url, ['userId' => (string) $dono->id])->assertUnprocessable()->assertJsonValidationErrors('userId');
        $this->getJson('/api/platform/organizations/nao-existe/acessos-consolidado')->assertNotFound();
    }

    public function test_acessos_so_para_admin_da_plataforma(): void
    {
        $dono = $this->atuarComoDono();
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($dono);

        $url = "/api/platform/organizations/{$this->rede->id}/acessos-consolidado";
        $this->getJson($url)->assertForbidden();
        $this->postJson($url, ['userId' => (string) $dono->id])->assertForbidden();
        $this->deleteJson("{$url}/{$dono->id}")->assertForbidden();
        $this->assertSame(0, OrganizationMember::count());
    }
}

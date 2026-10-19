<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaVinculo;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\Organization;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\PlanoServicoUnidade;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipEntitlementService;
use App\Support\Memberships\MembershipManager;
use App\Support\Payments\AsaasWebhookHandler;
use App\Support\Rede\VinculoDoPlano;
use App\Support\Relatorios\RelatoriosDeAssinaturas;
use App\Support\Tenant\Comissoes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase 7 — plano do cliente em várias unidades da rede: assinatura só na
 * origem, código de uso único para vincular a ficha local da filial, saldo
 * global por assinatura_id, ciclo pago no fuso da origem e exclusividade com
 * plano local.
 */
class PlanoEmRedeTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $filialA;

    private Tenant $filialB;

    private Tenant $outra;

    private Organization $rede;

    private Cliente $titular;

    private Assinatura $assinatura;

    private Plano $plano;

    private Servico $corteOrigem;

    private Servico $barbaOrigem;

    private Servico $corteA;

    private Servico $corteB;

    private Cliente $fichaA;

    private Cliente $fichaB;

    /** @var array<string, string> barbeiro de cada unidade */
    private array $barbeiros = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-10-15 12:00:00', 'America/Sao_Paulo'));
        config()->set('tenant.local_subdomain', null);
        config()->set('tenant.domain', 'navalha.test');
        config()->set('tenant.https', true);

        $aberto = array_fill(0, 7, ['aberto' => true, 'inicioMin' => 0, 'fimMin' => 1440]);
        $this->tenant->update(['nome' => 'Navalha Matriz', 'timezone' => 'America/Sao_Paulo', 'horarios' => $aberto]);
        $this->filialA = $this->criarTenant('filiala', 'filiala', ['nome' => 'Navalha Centro', 'timezone' => 'America/Sao_Paulo', 'horarios' => $aberto]);
        $this->filialB = $this->criarTenant('filialb', 'filialb', ['nome' => 'Navalha Sul', 'timezone' => 'America/Sao_Paulo', 'horarios' => $aberto]);
        $this->outra = $this->criarTenant('outra', 'outra', ['nome' => 'Outra Barbearia', 'horarios' => $aberto]);

        $this->rede = Organization::create(['nome' => 'Rede Navalha', 'status' => Organization::STATUS_ACTIVE]);
        foreach ([$this->tenant, $this->filialA, $this->filialB] as $t) {
            $t->forceFill(['organization_id' => $this->rede->id])->save();
        }
        $this->rede->forceFill(['primary_tenant_id' => $this->tenant->id])->save();
        $outraRede = Organization::create(['nome' => 'Outra Rede', 'status' => Organization::STATUS_ACTIVE]);
        $this->outra->forceFill(['organization_id' => $outraRede->id])->save();

        // Origem: plano com 2 cortes no ciclo pago de 01/10 a 31/10.
        $this->barbeiros[$this->tenant->id] = $this->barbeiro('bo')->id;
        $this->corteOrigem = $this->servico('Corte', 50);
        $this->barbaOrigem = $this->servico('Barba', 30);
        $this->plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        $this->plano->itens()->create(['servico_id' => $this->corteOrigem->id, 'servico_nome' => 'Corte', 'quantidade' => 2]);
        $this->plano->itens()->create(['servico_id' => $this->barbaOrigem->id, 'servico_nome' => 'Barba', 'quantidade' => 1]);
        $this->titular = Cliente::factory()->create(['nome' => 'Titular Origem']);
        $this->assinatura = $this->assinaturaPaga($this->titular, $this->plano);

        $this->comoTenant($this->filialA);
        $this->barbeiros[$this->filialA->id] = $this->barbeiro('ba')->id;
        $this->corteA = $this->servico('Corte Centro', 40);
        $this->fichaA = Cliente::factory()->create(['nome' => 'Ficha Centro']);

        $this->comoTenant($this->filialB);
        $this->barbeiros[$this->filialB->id] = $this->barbeiro('bb')->id;
        $this->corteB = $this->servico('Corte Sul', 45);
        $this->fichaB = Cliente::factory()->create(['nome' => 'Ficha Sul']);

        $this->comoTenant($this->outra);
        $this->barbeiros[$this->outra->id] = $this->barbeiro('bx')->id;

        $this->comoTenant($this->tenant);
        $this->mapear($this->filialA, $this->corteOrigem, $this->corteA);
        $this->mapear($this->filialB, $this->corteOrigem, $this->corteB);
    }

    // ----- fixtures ------------------------------------------------------

    private function barbeiro(string $id): Barbeiro
    {
        return $this->garantirBarbeiro($id, ['inicio_min' => 0, 'fim_min' => 1440]);
    }

    private function servico(string $nome, float $preco): Servico
    {
        return Servico::create([
            'id' => (string) Str::ulid(), 'nome' => $nome, 'duracao_min' => 30, 'preco' => $preco,
            'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ]);
    }

    private function assinaturaPaga(Cliente $cliente, Plano $plano, array $extra = []): Assinatura
    {
        return Assinatura::create(array_merge([
            'cliente_id' => $cliente->id, 'plano_id' => $plano->id, 'status' => 'ativo',
            'billing_cycle' => 'mensal', 'uso_ciclo_label' => '0/2', 'proxima_cobranca' => '01/11',
            'provider' => 'asaas', 'provider_subscription_id' => 'sub_'.Str::random(6),
            'ciclo_pago_em' => '2026-10-01', 'ciclo_pago_ate' => '2026-11-01', 'ciclo_pagamento_id' => 'pay_1',
        ], $extra));
    }

    private function mapear(Tenant $unidade, Servico $origem, Servico $local): void
    {
        PlanoServicoUnidade::create([
            'tenant_id' => $this->tenant->id, 'plano_id' => $this->plano->id,
            'servico_origem_id' => $origem->id, 'unidade_tenant_id' => $unidade->id, 'servico_local_id' => $local->id,
        ]);
    }

    private function comoCliente(Cliente $cliente, Tenant $tenant): void
    {
        $this->comoTenant($tenant);
        Sanctum::actingAs($cliente);
    }

    private function gerarCodigo(Tenant $unidade, ?Cliente $titular = null): string
    {
        $this->comoCliente($titular ?? $this->titular, $this->tenant);

        return $this->postJson('/api/assinatura/rede/codigos', ['unidadeId' => $unidade->id])
            ->assertCreated()->json('codigo');
    }

    private function vincular(Cliente $ficha, Tenant $unidade): void
    {
        $codigo = $this->gerarCodigo($unidade);
        $this->comoCliente($ficha, $unidade);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigo])
            ->assertOk()->assertJsonPath('vinculo.status', 'ativo');
    }

    private function reservar(Cliente $cliente, Tenant $tenant, Servico $servico, string $data, int $inicio = 600): TestResponse
    {
        $this->comoCliente($cliente, $tenant);

        return $this->postJson('/api/agendamentos', [
            'servicoId' => $servico->id, 'servicoNome' => $servico->nome,
            'barbeiroId' => $this->barbeiros[$tenant->id], 'data' => $data,
            'inicioMin' => $inicio, 'duracaoMin' => 30, 'formaPagamento' => 'plano',
        ]);
    }

    /** Uso gravado direto (fixture): agendamento pelo plano em uma unidade. */
    private function uso(Tenant $tenant, Cliente $cliente, Servico $servico, string $data, array $extra = []): Agendamento
    {
        $this->comoTenant($tenant);
        $agendamento = Agendamento::create(array_merge([
            'cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome,
            'barbeiro_id' => $this->barbeiros[$tenant->id], 'servico_id' => $servico->id, 'servico_nome' => $servico->nome,
            'data' => $data, 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'confirmado',
            'pago' => false, 'assinante' => true, 'forma_pagamento' => 'plano',
        ], $extra));
        $this->comoTenant($this->tenant);

        return $agendamento;
    }

    /** @return array<string, mixed> benefício do titular na origem */
    private function beneficioNaOrigem(string $data = '2026-10-20', ?Servico $servico = null): array
    {
        $this->comoTenant($this->tenant);

        return app(MembershipEntitlementService::class)->forService($this->titular, ($servico ?? $this->corteOrigem)->id, $data);
    }

    public function test_professional_rule_is_decided_by_contracted_version_and_never_crosses_tenants(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $booking = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertCreated()->json('id');
        $this->comoTenant($this->tenant);
        $this->atuarComoDono();
        $this->patchJson('/api/planos/'.$this->plano->id, ['servicosIncluidos' => [
            ['servicoId' => $this->corteOrigem->id, 'quantidade' => 2, 'professionalRule' => ['mode' => 'selected', 'barberIds' => ['bo']]],
            ['servicoId' => $this->barbaOrigem->id, 'quantidade' => 1],
        ]])->assertOk();
        // Legacy subscription resolves v0:any, even though the current catalog is selected.
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-21')->assertCreated();
        $this->comoTenant($this->tenant);
        $this->assinatura->update(['benefit_version_id' => $this->plano->fresh()->benefit_version_id]);
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-22')->assertUnprocessable()->assertJsonValidationErrorFor('formaPagamento');
        $this->getJson('/api/assinatura/beneficio?servicoId='.$this->corteA->id.'&data=2026-10-22')
            ->assertOk()->assertJsonPath('canUse', false)->assertJsonMissing(['barberId' => 'bo']);
        $this->atuarComoDono($this->filialA);
        $this->patchJson('/api/agendamentos/'.$booking, ['status' => 'concluido'])->assertOk();
        $this->patchJson('/api/agendamentos/'.$booking, ['data' => '2026-10-23'])->assertUnprocessable();
        $this->assertDatabaseHas('agendamentos', ['id' => $booking, 'assinante' => true, 'forma_pagamento' => 'plano']);
    }

    public function test_restricted_mapping_can_be_retained_or_removed_but_not_added(): void
    {
        $this->plano->itens()->where('servico_id', $this->corteOrigem->id)->first()->update(['professional_rule' => ['mode' => 'selected', 'barberIds' => ['bo'], 'groups' => []]]);
        $this->atuarComoDono();
        $old = ['unidadeId' => $this->filialA->id, 'servicoOrigemId' => $this->corteOrigem->id, 'servicoLocalId' => $this->corteA->id];
        $this->putJson('/api/planos/'.$this->plano->id.'/rede', ['mapeamentos' => [$old]])->assertOk();
        $this->putJson('/api/planos/'.$this->plano->id.'/rede', ['mapeamentos' => []])->assertOk();
        $this->putJson('/api/planos/'.$this->plano->id.'/rede', ['mapeamentos' => [$old]])->assertUnprocessable()->assertJsonValidationErrorFor('mapeamentos');
    }

    public function test_restricted_old_version_cannot_become_unrestricted_by_catalog_edit(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $this->comoTenant($this->tenant);
        $this->plano->itens()->where('servico_id', $this->corteOrigem->id)->first()->update(['professional_rule' => ['mode' => 'selected', 'barberIds' => ['bo'], 'groups' => []]]);
        $this->atuarComoDono();
        $this->patchJson('/api/planos/'.$this->plano->id, ['servicosIncluidos' => [
            ['servicoId' => $this->corteOrigem->id, 'quantidade' => 2, 'professionalRule' => ['mode' => 'any']],
            ['servicoId' => $this->barbaOrigem->id, 'quantidade' => 1],
        ]])->assertOk();
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-22')->assertUnprocessable();
        $this->comoTenant($this->tenant);
        $this->assertFalse(app(MembershipEntitlementService::class)->forService($this->titular, $this->corteOrigem->id, '2026-10-22', false, null, null, 'ba')['canUse']);
        $this->assertTrue(app(MembershipEntitlementService::class)->forService($this->titular, $this->corteOrigem->id, '2026-10-22', false, null, null, 'bo')['canUse']);
    }

    // ----- dono da origem: mapeamento --------------------------------------

    public function test_dono_da_origem_ve_unidades_da_rede_e_substitui_o_mapeamento(): void
    {
        $this->atuarComoDono();

        $this->getJson("/api/planos/{$this->plano->id}/rede")
            ->assertOk()
            ->assertJsonPath('rede.nome', 'Rede Navalha')
            ->assertJsonCount(2, 'servicosDoPlano')
            ->assertJsonCount(2, 'unidades')
            ->assertJsonPath('unidades.0.id', 'filiala')
            ->assertJsonPath('unidades.0.servicos.0.nome', 'Corte Centro')
            ->assertJsonPath('unidades.0.vinculosAtivos', 0)
            ->assertJsonCount(2, 'mapeamentos');

        $this->putJson("/api/planos/{$this->plano->id}/rede", ['mapeamentos' => [
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $this->barbaOrigem->id, 'servicoLocalId' => $this->corteA->id],
        ]])->assertOk()->assertJsonCount(1, 'mapeamentos')
            ->assertJsonPath('mapeamentos.0.servicoOrigemId', $this->barbaOrigem->id);

        $this->putJson("/api/planos/{$this->plano->id}/rede", ['mapeamentos' => []])
            ->assertOk()->assertJsonCount(0, 'mapeamentos');
        $this->assertSame(0, PlanoServicoUnidade::count());
    }

    public function test_salvar_mapeamento_visivel_preserva_unidade_suspensa_e_vazio_limpa_todas(): void
    {
        $this->filialB->update(['status' => TenantStatus::Suspended]);
        $this->atuarComoDono();
        $url = "/api/planos/{$this->plano->id}/rede";
        $this->getJson($url)->assertOk()->assertJsonCount(1, 'unidades')->assertJsonCount(1, 'mapeamentos');
        $this->putJson($url, ['mapeamentos' => [
            ['unidadeId' => $this->filialA->id, 'servicoOrigemId' => $this->barbaOrigem->id, 'servicoLocalId' => $this->corteA->id],
        ]])->assertOk()->assertJsonCount(1, 'mapeamentos');
        $this->assertSame(2, PlanoServicoUnidade::where('plano_id', $this->plano->id)->count());
        $this->assertSame($this->corteOrigem->id, PlanoServicoUnidade::where('plano_id', $this->plano->id)
            ->where('unidade_tenant_id', $this->filialB->id)->value('servico_origem_id'));

        $this->filialB->update(['status' => TenantStatus::Active]);
        $this->vincular($this->fichaB, $this->filialB);
        $this->reservar($this->fichaB, $this->filialB, $this->corteB, '2026-10-20')->assertCreated();

        // Desligar explicitamente limpa também as unidades que estão ocultas.
        $this->filialB->update(['status' => TenantStatus::Suspended]);
        $this->comoTenant($this->tenant);
        $this->atuarComoDono();
        $this->putJson($url, ['mapeamentos' => []])->assertOk()->assertJsonCount(0, 'mapeamentos');
        $this->assertSame(0, PlanoServicoUnidade::where('plano_id', $this->plano->id)->count());
    }

    public function test_mapeamento_recusa_outra_rede_servico_fora_do_plano_servico_de_outra_unidade_e_repetido(): void
    {
        $this->atuarComoDono();
        $url = "/api/planos/{$this->plano->id}/rede";
        $this->comoTenant($this->outra);
        $deOutra = $this->servico('Corte Outra', 10);
        $this->comoTenant($this->tenant);
        $foraDoPlano = $this->servico('Pigmentação', 20);

        $casos = [
            ['unidadeId' => 'outra', 'servicoOrigemId' => $this->corteOrigem->id, 'servicoLocalId' => $deOutra->id],
            ['unidadeId' => $this->tenant->id, 'servicoOrigemId' => $this->corteOrigem->id, 'servicoLocalId' => $this->corteOrigem->id],
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $foraDoPlano->id, 'servicoLocalId' => $this->corteA->id],
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $this->corteOrigem->id, 'servicoLocalId' => $this->corteB->id],
        ];
        foreach ($casos as $caso) {
            $this->putJson($url, ['mapeamentos' => [$caso]])->assertStatus(422)->assertJsonValidationErrors('mapeamentos');
        }
        $this->putJson($url, ['mapeamentos' => [
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $this->corteOrigem->id, 'servicoLocalId' => $this->corteA->id],
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $this->barbaOrigem->id, 'servicoLocalId' => $this->corteA->id],
        ]])->assertStatus(422)->assertJsonValidationErrors('mapeamentos');

        $this->comoTenant($this->filialA);
        $this->corteA->update(['ativo' => false]);
        $this->comoTenant($this->tenant);
        $this->putJson($url, ['mapeamentos' => [
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $this->corteOrigem->id, 'servicoLocalId' => $this->corteA->id],
        ]])->assertStatus(422);

        // Nada mudou com os pedidos recusados.
        $this->assertSame(2, PlanoServicoUnidade::count());
    }

    public function test_so_o_dono_da_propria_barbearia_mapeia(): void
    {
        $this->atuarComo('gerente');
        $this->getJson("/api/planos/{$this->plano->id}/rede")->assertForbidden();

        $this->atuarComoDono($this->filialA);
        $this->comoTenant($this->filialA);
        $this->getJson("/api/planos/{$this->plano->id}/rede")->assertNotFound();
    }

    // ----- código de uso único ---------------------------------------------

    public function test_titular_gera_codigo_e_a_ficha_da_filial_vincula_uma_vez(): void
    {
        $this->comoCliente($this->titular, $this->tenant);
        $this->getJson('/api/assinatura/rede')
            ->assertOk()
            ->assertJsonPath('disponivel', true)
            ->assertJsonPath('fimDoCicloPago', '2026-10-31')
            ->assertJsonPath('unidades.0.url', 'https://filiala.navalha.test/login')
            ->assertJsonPath('unidades.0.servicos.0.servicoLocalNome', 'Corte Centro')
            ->assertJsonPath('unidades.0.vinculado', false);

        $resposta = $this->postJson('/api/assinatura/rede/codigos', ['unidadeId' => 'filiala'])->assertCreated();
        $codigo = $resposta->json('codigo');
        $this->assertMatchesRegularExpression('/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/', $codigo);
        $this->assertSame('Navalha Centro', $resposta->json('unidade.nome'));
        // Só o hash fica guardado.
        $pendente = AssinaturaVinculo::firstOrFail();
        $this->assertNotSame(str_replace('-', '', $codigo), $pendente->codigo_hash);
        $this->assertStringNotContainsString(str_replace('-', '', $codigo), json_encode(DB::table('assinatura_vinculos')->get()));
        $this->assertStringNotContainsString(str_replace('-', '', $codigo), json_encode(DB::table('tenant_audit_logs')->get()));

        // Minúsculas e sem hífen também valem.
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->postJson('/api/rede/vinculo', ['codigo' => strtolower(str_replace('-', ' ', $codigo))])
            ->assertOk()
            ->assertJsonPath('vinculo.origemNome', 'Navalha Matriz')
            ->assertJsonPath('vinculo.planoNome', 'Plano Clube')
            ->assertJsonPath('vinculo.status', 'ativo')
            ->assertJsonPath('vinculo.fimDoCicloPago', '2026-10-31')
            ->assertJsonPath('vinculo.servicos.0.servicoNome', 'Corte Centro')
            ->assertJsonPath('vinculo.servicos.0.limite', 2)
            ->assertJsonPath('vinculo.servicos.0.restantes', 2)
            ->assertJsonPath('podeVincular', false)
            ->assertJsonPath('impedePlanoLocal', true);

        // Repetido: outra ficha não usa o mesmo código.
        $this->comoCliente($this->fichaB, $this->filialA);
        $outraFicha = Cliente::factory()->create();
        $this->comoCliente($outraFicha, $this->filialA);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigo])
            ->assertStatus(422)->assertJsonPath('errors.codigo.0', 'Código inválido ou expirado. Gere um novo na unidade onde você assina.');

        $this->comoCliente($this->titular, $this->tenant);
        $this->getJson('/api/assinatura/rede')->assertJsonPath('unidades.0.vinculado', true);
    }

    public function test_codigo_expirado_de_outra_unidade_invalido_ou_substituido_nao_vincula(): void
    {
        // Alvo errado: gerado para a filial A, usado na B e em outra rede.
        $codigo = $this->gerarCodigo($this->filialA);
        $this->comoCliente($this->fichaB, $this->filialB);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigo])->assertStatus(422)->assertJsonValidationErrors('codigo');
        $this->comoTenant($this->outra);
        $deOutra = Cliente::factory()->create();
        $this->comoCliente($deOutra, $this->outra);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigo])->assertStatus(422)->assertJsonValidationErrors('codigo');

        // Substituído: gerar outro invalida o anterior.
        $novo = $this->gerarCodigo($this->filialA);
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigo])->assertStatus(422);

        // Expirado: TTL de 15 minutos.
        $this->travel(VinculoDoPlano::TTL_MINUTOS + 1)->minutes();
        $this->postJson('/api/rede/vinculo', ['codigo' => $novo])->assertStatus(422);
        $this->postJson('/api/rede/vinculo', ['codigo' => 'ABC'])->assertStatus(422);

        $this->assertSame(0, AssinaturaVinculo::query()->ativos()->count());
    }

    public function test_tentativas_erradas_sao_limitadas_com_retry_after(): void
    {
        $this->comoCliente($this->fichaA, $this->filialA);
        for ($i = 0; $i < VinculoDoPlano::LIMITE_FALHAS; $i++) {
            $this->postJson('/api/rede/vinculo', ['codigo' => 'ZZZZ-ZZZZ'])->assertStatus(422);
        }
        $this->postJson('/api/rede/vinculo', ['codigo' => 'ZZZZ-ZZZZ'])
            ->assertStatus(429)->assertHeader('Retry-After');
    }

    public function test_codigo_so_para_unidade_mapeada_e_assinatura_paga(): void
    {
        $this->comoCliente($this->titular, $this->tenant);
        $this->postJson('/api/assinatura/rede/codigos', ['unidadeId' => 'outra'])
            ->assertStatus(422)->assertJsonValidationErrors('unidadeId');

        $this->assinatura->update(['status' => 'inadimplente']);
        $this->postJson('/api/assinatura/rede/codigos', ['unidadeId' => 'filiala'])
            ->assertStatus(422)->assertJsonValidationErrors('assinatura');
        $this->getJson('/api/assinatura/rede')->assertJsonPath('disponivel', false);

        // Equipe não usa as rotas do cliente.
        $this->atuarComoDono();
        $this->getJson('/api/assinatura/rede')->assertForbidden();
        $this->getJson('/api/rede/vinculo')->assertForbidden();
    }

    // ----- reserva e saldo global ------------------------------------------

    public function test_reserva_na_filial_grava_assinatura_e_servico_da_origem_e_saldo_e_global(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $this->vincular($this->fichaB, $this->filialB);

        $id = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')
            ->assertCreated()->assertJsonPath('status', 'confirmado')->json('id');
        $usoA = Agendamento::withoutGlobalScopes()->findOrFail($id);
        $this->assertSame('filiala', $usoA->tenant_id);
        $this->assertSame($this->assinatura->id, $usoA->assinatura_id);
        $this->assertSame($this->corteOrigem->id, $usoA->servico_origem_id);
        $this->assertTrue($usoA->assinante);
        $this->assertFalse($usoA->pago);

        // Uso local na origem também grava a assinatura.
        $idOrigem = $this->reservar($this->titular, $this->tenant, $this->corteOrigem, '2026-10-21')->assertCreated()->json('id');
        $this->assertSame($this->assinatura->id, Agendamento::withoutGlobalScopes()->findOrFail($idOrigem)->assinatura_id);

        // Os 2 cortes acabaram: a filial B não usa o terceiro.
        $this->reservar($this->fichaB, $this->filialB, $this->corteB, '2026-10-22')
            ->assertStatus(422)->assertJsonPath('errors.formaPagamento.0', 'Você já utilizou todos os 2 usos deste serviço no ciclo atual.');
        $this->assertSame(2, $this->beneficioNaOrigem()['used']);

        // Equipe da filial consulta o mesmo saldo, sem o id da origem.
        $this->atuarComo('recepcao', $this->filialA);
        $this->comoTenant($this->filialA);
        $this->getJson("/api/assinatura/beneficio?clienteId={$this->fichaA->id}&servicoId={$this->corteA->id}&data=2026-10-25&inicioMin=600")
            ->assertOk()
            ->assertJsonPath('origem', 'rede')
            ->assertJsonPath('redeOrigemNome', 'Navalha Matriz')
            ->assertJsonPath('subscriptionId', null)
            ->assertJsonPath('used', 2)
            ->assertJsonPath('canUse', false)
            ->assertJsonMissingPath('_assinaturaId');
    }

    public function test_servico_sem_mapeamento_nao_usa_o_plano_na_filial(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $this->comoTenant($this->filialA);
        $semMapa = $this->servico('Sobrancelha', 15);

        $this->reservar($this->fichaA, $this->filialA, $semMapa, '2026-10-20')
            ->assertStatus(422)->assertJsonPath('errors.formaPagamento.0', 'Este serviço não está incluído no Plano Clube nesta unidade.');
    }

    public function test_sem_pagamento_estornada_ou_inadimplente_bloqueia_novos_usos(): void
    {
        $this->vincular($this->fichaA, $this->filialA);

        $this->assinatura->update(['status' => 'inadimplente']);
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertStatus(422);

        // Estorno: o período pago some (ciclo_pago_ate = ciclo_pago_em).
        $this->assinatura->update(['status' => 'inadimplente', 'ciclo_pago_ate' => '2026-10-01']);
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertStatus(422);

        $this->assinatura->update(['status' => 'ativo', 'ciclo_pago_em' => null, 'ciclo_pago_ate' => null, 'ciclo_pagamento_id' => null]);
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')
            ->assertStatus(422)->assertJsonPath('errors.formaPagamento.0', 'O plano ainda não tem um pagamento confirmado.');
        $this->assertSame(0, Agendamento::withoutGlobalScopes()->where('assinante', true)->count());
    }

    public function test_cancelada_vale_so_no_periodo_pago_e_sem_projetar_ciclo_futuro(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);

        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-30')->assertCreated();
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-11-02')
            ->assertStatus(422)->assertJsonPath('errors.formaPagamento.0', 'O plano da rede vale para horários de 01/10 a 31/10 (período pago).');

        // Ativa também não projeta o próximo ciclo ainda não pago.
        $this->assinatura->update(['status' => 'ativo', 'canceled_at' => null]);
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-11-02')->assertStatus(422);
    }

    public function test_ultimo_dia_do_ciclo_usa_data_e_hora_locais_no_fuso_da_origem(): void
    {
        // Filial em Rio Branco (UTC-5), origem em São Paulo (UTC-3).
        $this->filialA->update(['timezone' => 'America/Rio_Branco']);
        $this->travelTo(Carbon::parse('2026-10-28 12:00:00', 'America/Sao_Paulo'));
        $this->vincular($this->fichaA, $this->filialA);

        // 31/10 21:30 em Rio Branco = 31/10 23:30 em SP: dentro do ciclo.
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-31', 1290)->assertCreated();
        // 31/10 22:30 em Rio Branco = 01/11 00:30 em SP: fora do período pago.
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-31', 1350)->assertStatus(422);

        // A prévia com a hora decide igual à reserva.
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->getJson("/api/assinatura/beneficio?servicoId={$this->corteA->id}&data=2026-10-31&inicioMin=1350")
            ->assertOk()->assertJsonPath('canUse', false);

        // Contagem pela mesma referência: um uso às 22:30 locais do dia 30/09
        // (01/10 00:30 em SP) entra no ciclo de outubro; um às 21:30, não.
        $this->uso($this->filialA, $this->fichaA, $this->corteA, '2026-09-30', [
            'inicio_min' => 1350, 'assinatura_id' => $this->assinatura->id, 'servico_origem_id' => $this->corteOrigem->id,
        ]);
        $this->uso($this->filialA, $this->fichaA, $this->corteA, '2026-09-30', [
            'inicio_min' => 1290, 'assinatura_id' => $this->assinatura->id, 'servico_origem_id' => $this->corteOrigem->id,
        ]);
        $this->assertSame(2, $this->beneficioNaOrigem('2026-10-29')['used']);
    }

    public function test_remarcar_ignora_o_proprio_horario_e_reabrir_sem_saldo_e_recusado(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $id = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertCreated()->json('id');
        $this->reservar($this->titular, $this->tenant, $this->corteOrigem, '2026-10-21')->assertCreated();

        // Remarcar o mesmo horário (sem saldo sobrando) continua valendo: ele não conta duas vezes.
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->patchJson("/api/agendamentos/{$id}", ['data' => '2026-10-22'])->assertOk()->assertJsonPath('id', $id);
        $this->assertSame(2, $this->beneficioNaOrigem()['used']);
        $this->assertSame(2, Agendamento::withoutGlobalScopes()->where('assinante', true)->count());

        // Cancelar devolve o uso; a origem usa; reabrir na filial já não tem saldo.
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'cancelado'])->assertOk();
        $this->reservar($this->titular, $this->tenant, $this->corteOrigem, '2026-10-23')->assertCreated();
        $this->atuarComoDono($this->filialA);
        $this->comoTenant($this->filialA);
        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'confirmado'])->assertStatus(422)->assertJsonValidationErrors('formaPagamento');
        $this->assertSame(2, $this->beneficioNaOrigem()['used']);
    }

    public function test_remarcar_hora_na_filial_revalida_o_dia_na_origem(): void
    {
        $this->filialA->update(['timezone' => 'America/Rio_Branco']);
        $this->travelTo(Carbon::parse('2026-10-28 12:00:00', 'America/Sao_Paulo'));
        $this->vincular($this->fichaA, $this->filialA);
        $id = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-31', 1290)->assertCreated()->json('id');

        $this->comoCliente($this->fichaA, $this->filialA);
        $this->patchJson("/api/agendamentos/{$id}", ['inicioMin' => 1350])->assertStatus(422);
        $this->patchJson("/api/agendamentos/{$id}", ['inicioMin' => 1200])->assertOk();
    }

    public function test_retirar_ou_remapear_depois_do_uso_preserva_a_contagem_e_para_novos_usos(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $id = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertCreated()->json('id');

        // Remapear o corte local para a barba: o uso continua sendo do corte.
        $this->atuarComoDono();
        $this->comoTenant($this->tenant);
        $this->putJson("/api/planos/{$this->plano->id}/rede", ['mapeamentos' => [
            ['unidadeId' => 'filiala', 'servicoOrigemId' => $this->barbaOrigem->id, 'servicoLocalId' => $this->corteA->id],
        ]])->assertOk();
        $this->assertSame(1, $this->beneficioNaOrigem()['used']);
        $this->assertSame(0, $this->beneficioNaOrigem('2026-10-20', $this->barbaOrigem)['used']);

        // Retirar a unidade: o horário reservado fica, a contagem também, novos usos não.
        $this->atuarComoDono();
        $this->putJson("/api/planos/{$this->plano->id}/rede", ['mapeamentos' => []])->assertOk();
        $this->assertSame(1, $this->beneficioNaOrigem()['used']);
        $agendamento = Agendamento::withoutGlobalScopes()->findOrFail($id);
        $this->assertTrue($agendamento->assinante);
        $this->assertSame('plano', $agendamento->forma_pagamento);
        $this->assertSame(1, AssinaturaVinculo::query()->ativos()->count());
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-24')->assertStatus(422);
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->patchJson("/api/agendamentos/{$id}", ['data' => '2026-10-25'])->assertStatus(422);
        $this->getJson('/api/rede/vinculo')->assertJsonPath('vinculo.status', 'bloqueado');
    }

    public function test_usos_legados_sem_assinatura_id_contam_so_para_o_cliente_da_propria_barbearia(): void
    {
        // Legado da origem (antes da rede): continua contando para o titular.
        $this->uso($this->tenant, $this->titular, $this->corteOrigem, '2026-10-05', ['status' => 'concluido']);
        $this->assertSame(1, $this->beneficioNaOrigem()['used']);

        // Legado da filial (de plano local antigo) não vira uso da assinatura da origem.
        $this->uso($this->filialA, $this->fichaA, $this->corteA, '2026-10-06', ['status' => 'concluido']);
        $this->vincular($this->fichaA, $this->filialA);
        $this->assertSame(1, $this->beneficioNaOrigem()['used']);
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->getJson("/api/assinatura/beneficio?servicoId={$this->corteA->id}&data=2026-10-20")->assertJsonPath('used', 1);

        // Plano local da filial B com legado: o saldo dele não muda com a rede.
        $this->comoTenant($this->filialB);
        $planoB = Plano::create(['nome' => 'Plano Sul', 'preco_mensal' => 80, 'ciclo' => 'mensal']);
        $planoB->itens()->create(['servico_id' => $this->corteB->id, 'servico_nome' => 'Corte Sul', 'quantidade' => 3]);
        $local = Cliente::factory()->create();
        $this->assinaturaPaga($local, $planoB);
        $this->uso($this->filialB, $local, $this->corteB, '2026-10-07', ['status' => 'concluido']);
        $this->comoTenant($this->filialB);
        $b = app(MembershipEntitlementService::class)->forService($local, $this->corteB->id, '2026-10-20');
        $this->assertSame('local', $b['origem']);
        $this->assertSame(1, $b['used']);
        $this->assertSame(2, $b['remaining']);
    }

    // ----- exclusividade ---------------------------------------------------

    /** @return array{Plano, CustomerCard} */
    private function checkoutLocal(): array
    {
        $this->comoTenant($this->filialA);
        Mail::fake();
        $account = PaymentAccount::create([
            'provider' => 'asaas', 'access_token' => 'fake-key', 'status' => 'active', 'credit_card_enabled' => true,
        ]);
        $plano = Plano::create(['nome' => 'Plano local', 'preco_mensal' => 70, 'ciclo' => 'mensal']);
        $card = CustomerCard::create([
            'cliente_id' => $this->fichaA->id, 'payment_account_id' => $account->id,
            'provider' => 'asaas', 'provider_token' => 'fake-card', 'last_four' => '1234',
            'holder_name' => 'FICHA CENTRO', 'brand' => 'Visa',
            'expiry_month' => 1, 'expiry_year' => 2030,
        ]);

        return [$plano, $card];
    }

    public function test_intencao_duravel_recusa_resgate_durante_http_mesmo_sem_cache_e_nao_revoga_grant(): void
    {
        $codigo = $this->gerarCodigo($this->filialA);
        [$plano, $card] = $this->checkoutLocal();
        $posts = 0;
        Http::fake(function (Request $request) use ($codigo, &$posts) {
            if ($request->method() === 'GET') {
                return Http::response(['data' => []]);
            }
            if (str_ends_with($request->url(), '/subscriptions')) {
                $posts++;
                Cache::lock(MembershipManager::chaveDaTrava($this->filialA, $this->fichaA))->forceRelease();
                $this->assertNotNull($this->fichaA->fresh()->membership_intent_token);
                try {
                    app(VinculoDoPlano::class)->resgatar($this->fichaA, $codigo);
                    $this->fail('Resgate durante cobrança deve ser recusado.');
                } catch (ValidationException $error) {
                    $this->assertStringContainsString('concluindo a contratação', $error->errors()['codigo'][0]);
                }

                return Http::response(['id' => 'sub_local', 'nextDueDate' => '2026-11-01']);
            }

            return Http::response(['id' => 'cus_local']);
        });
        MembershipManager::for($this->filialA)->subscribe($this->fichaA, $plano, null, '127.0.0.1', $card);
        $this->assertSame(1, $posts);
        $this->assertNull($this->fichaA->fresh()->membership_intent_token);
        $this->assertSame(0, AssinaturaVinculo::whereNotNull('revogado_em')->count());
        $this->assertSame(1, AssinaturaVinculo::pendentes()->count());
        $this->assertSame(1, Assinatura::where('cliente_id', $this->fichaA->id)->count());
    }

    public function test_resultado_incerto_mantem_intencao_sem_ttl_e_retry_recupera_sem_cobrar_novamente(): void
    {
        $codigo = $this->gerarCodigo($this->filialA);
        [$plano, $card] = $this->checkoutLocal();
        $remote = null;
        $posts = 0;
        Http::fake(function (Request $request) use (&$remote, &$posts) {
            if ($request->method() === 'GET') {
                return Http::response(['data' => $remote ? [$remote] : []]);
            }
            if (str_ends_with($request->url(), '/subscriptions')) {
                $posts++;

                return Http::response([], 503);
            }

            return Http::response(['id' => 'cus_local']);
        });
        try {
            MembershipManager::for($this->filialA)->subscribe($this->fichaA, $plano, null, '127.0.0.1', $card);
            $this->fail('503 é resultado incerto.');
        } catch (MembershipBillingException) {
            $this->assertNotNull($this->fichaA->fresh()->membership_intent_token);
        }
        $this->travel(2)->days();
        try {
            app(VinculoDoPlano::class)->resgatar($this->fichaA, $codigo);
        } catch (ValidationException) {
            // Código expirou, mas a intenção durável continua impedindo resgate.
        }
        $this->assertFalse(app(VinculoDoPlano::class)->resumoNaFilial($this->fichaA)['podeVincular']);
        try {
            MembershipManager::for($this->filialA)->subscribe($this->fichaA, $plano, null, '127.0.0.1', $card);
            $this->fail('Ausência remota ainda é inconclusiva.');
        } catch (MembershipBillingException) {
            $this->assertNotNull($this->fichaA->fresh()->membership_intent_token);
        }
        $remote = ['id' => 'sub_recovered', 'nextDueDate' => '2026-11-01'];
        $recovered = MembershipManager::for($this->filialA)->subscribe($this->fichaA, $plano, null, '127.0.0.1', $card);
        $this->assertSame('sub_recovered', $recovered->provider_subscription_id);
        $this->assertSame($card->id, $recovered->customer_card_id);
        $this->assertNull($this->fichaA->fresh()->membership_intent_token);
        $this->assertSame(1, $posts);
    }

    public function test_request_antigo_nao_limpa_intencao_de_retry_mais_novo(): void
    {
        [$plano, $card] = $this->checkoutLocal();
        Http::fake(function (Request $request) use ($plano, $card) {
            if ($request->method() === 'GET') {
                return Http::response(['data' => []]);
            }
            if (str_ends_with($request->url(), '/subscriptions')) {
                Cache::lock(MembershipManager::chaveDaTrava($this->filialA, $this->fichaA))->forceRelease();
                try {
                    MembershipManager::for($this->filialA)->subscribe($this->fichaA, $plano, null, '127.0.0.1', $card);
                    $this->fail('Retry consulta, não cria.');
                } catch (MembershipBillingException) {
                    $this->assertNotNull($this->fichaA->fresh()->membership_intent_token);
                }

                return Http::response(['id' => 'sub_old', 'nextDueDate' => '2026-11-01']);
            }

            return Http::response(['id' => 'cus_local']);
        });
        try {
            MembershipManager::for($this->filialA)->subscribe($this->fichaA, $plano, null, '127.0.0.1', $card);
            $this->fail('Request antigo perdeu ownership.');
        } catch (MembershipBillingException $error) {
            $this->assertStringContainsString('Outra tentativa', $error->getMessage());
        }
        $this->assertNotNull($this->fichaA->fresh()->membership_intent_token);
        $this->assertSame(0, Assinatura::where('cliente_id', $this->fichaA->id)->count());
    }

    public function test_assinaturas_a_b_do_mesmo_cliente_nao_misturam_ids_explicitos_e_preservam_legado(): void
    {
        $outraAssinatura = $this->assinaturaPaga($this->titular, $this->plano);
        $this->uso($this->tenant, $this->titular, $this->corteOrigem, '2026-10-16', ['assinatura_id' => $this->assinatura->id]);
        $this->uso($this->tenant, $this->titular, $this->corteOrigem, '2026-10-17', ['assinatura_id' => $outraAssinatura->id]);
        $this->uso($this->tenant, $this->titular, $this->corteOrigem, '2026-10-18');
        $item = $this->plano->itens()->where('servico_id', $this->corteOrigem->id)->firstOrFail();
        $service = app(MembershipEntitlementService::class);
        $de = Carbon::parse('2026-10-01', 'America/Sao_Paulo');
        $ate = Carbon::parse('2026-11-01', 'America/Sao_Paulo');
        $this->assertSame(2, $service->usosDoItem($this->assinatura, $item, $de, $ate));
        $this->assertSame(2, $service->usosDoItem($outraAssinatura, $item, $de, $ate));
    }

    public function test_patch_so_duracao_da_rede_revalida_mapping_retirado(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $id = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertCreated()->json('id');
        PlanoServicoUnidade::where('plano_id', $this->plano->id)->delete();
        $this->atuarComoDono($this->filialA);
        $this->patchJson("/api/agendamentos/{$id}", ['duracaoMin' => 45])->assertUnprocessable();
        $this->assertSame(30, (int) Agendamento::findOrFail($id)->duracao_min);
    }

    public function test_plano_local_vigente_impede_vincular_e_dois_vinculos_nao_coexistem(): void
    {
        // Ficha da A com plano local em vigor não usa código.
        $this->comoTenant($this->filialA);
        $planoA = Plano::create(['nome' => 'Plano Centro', 'preco_mensal' => 70, 'ciclo' => 'mensal']);
        $comLocal = Cliente::factory()->create();
        $this->assinaturaPaga($comLocal, $planoA);
        $codigo = $this->gerarCodigo($this->filialA);
        $this->comoCliente($comLocal, $this->filialA);
        $this->getJson('/api/rede/vinculo')->assertJsonPath('podeVincular', false);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigo])
            ->assertStatus(422)->assertJsonPath('errors.codigo.0', 'Você já tem um plano desta barbearia. Para usar o plano da rede, ele precisa ter terminado.');

        // A ficha já vinculada não pega o plano de outro titular da rede.
        $this->vincular($this->fichaA, $this->filialA);
        $this->comoTenant($this->tenant);
        $outroTitular = Cliente::factory()->create();
        $this->assinaturaPaga($outroTitular, $this->plano);
        $codigoOutro = $this->gerarCodigo($this->filialA, $outroTitular);
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigoOutro])
            ->assertStatus(422)->assertJsonPath('errors.codigo.0', 'Você já usa o plano de outra unidade da rede. Desfaça esse vínculo antes de usar um novo código.');

        // A mesma assinatura numa ficha nova da unidade substitui a anterior.
        $novaFicha = Cliente::factory()->create();
        $codigoNovo = $this->gerarCodigo($this->filialA);
        $this->comoCliente($novaFicha, $this->filialA);
        $this->postJson('/api/rede/vinculo', ['codigo' => $codigoNovo])->assertOk();
        $this->assertSame(1, AssinaturaVinculo::query()->ativos()->where('tenant_id', 'filiala')->where('assinatura_id', $this->assinatura->id)->count());
        $this->assertSame('nova_ficha', AssinaturaVinculo::where('cliente_id', $this->fichaA->id)->value('revogado_motivo'));
    }

    public function test_desfazer_vinculo_na_filial_e_na_origem(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $this->comoCliente($this->fichaA, $this->filialA);
        $this->deleteJson('/api/rede/vinculo')->assertOk()
            ->assertJsonPath('vinculo', null)->assertJsonPath('podeVincular', true)->assertJsonPath('impedePlanoLocal', false);

        $this->vincular($this->fichaA, $this->filialA);
        $this->comoCliente($this->titular, $this->tenant);
        $this->deleteJson('/api/assinatura/rede/vinculos/filiala')->assertOk()->assertJsonPath('unidades.0.vinculado', false);
        $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-20')->assertStatus(422);
        $this->assertSame(0, AssinaturaVinculo::query()->ativos()->count());
    }

    // ----- cancelamento, comissão, selo e receita --------------------------

    public function test_cancelar_assinatura_libera_horarios_da_filial_fora_do_periodo_pago(): void
    {
        $vinculado = ['assinatura_id' => $this->assinatura->id, 'servico_origem_id' => $this->corteOrigem->id];
        $dentro = $this->uso($this->filialA, $this->fichaA, $this->corteA, '2026-10-20', $vinculado);
        $fora = $this->uso($this->filialA, $this->fichaA, $this->corteA, '2026-11-05', $vinculado);
        $foraOrigem = $this->uso($this->tenant, $this->titular, $this->corteOrigem, '2026-11-06');

        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);
        $liberados = app(MembershipEntitlementService::class)->liberarHorariosForaDoPeriodo($this->assinatura->fresh());

        $this->assertSame(2, $liberados);
        $this->assertTrue(Agendamento::withoutGlobalScopes()->find($dentro->id)->assinante);
        $this->assertSame('local', Agendamento::withoutGlobalScopes()->find($fora->id)->forma_pagamento);
        $this->assertSame('local', Agendamento::withoutGlobalScopes()->find($foraOrigem->id)->forma_pagamento);
        // Repetir não muda mais nada.
        $this->assertSame(0, app(MembershipEntitlementService::class)->liberarHorariosForaDoPeriodo($this->assinatura->fresh()));
    }

    public function test_limpeza_a_nao_libera_horario_reassociado_a_b_entre_lista_e_lock(): void
    {
        $horario = $this->uso($this->tenant, $this->titular, $this->corteOrigem, '2026-11-05', [
            'assinatura_id' => $this->assinatura->id,
        ]);
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);
        $nova = $this->assinaturaPaga($this->titular, $this->plano, [
            'ciclo_pago_em' => '2026-10-15', 'ciclo_pago_ate' => '2026-11-15', 'ciclo_pagamento_id' => 'pay_b',
        ]);
        $intercalou = false;
        DB::listen(function ($query) use (&$intercalou, $horario, $nova) {
            // Resultado da lista já foi lido; a transação por agendamento ainda
            // não começou. Simula o commit do PATCH que muda A → B neste ponto.
            if ($intercalou || ! str_starts_with($query->sql, 'select "id", "tenant_id" from "agendamentos"')) {
                return;
            }
            $intercalou = true;
            DB::table('agendamentos')->where('id', $horario->id)->update([
                'assinatura_id' => $nova->id, 'data' => '2026-11-06',
            ]);
        });
        $this->assertSame(0, app(MembershipEntitlementService::class)->liberarHorariosForaDoPeriodo($this->assinatura));
        $this->assertTrue($intercalou);
        $horario->refresh();
        $this->assertSame($nova->id, $horario->assinatura_id);
        $this->assertSame('2026-11-06', $horario->data->toDateString());
        $this->assertTrue($horario->assinante);
        $this->assertSame('plano', $horario->forma_pagamento);
    }

    public function test_limpeza_rele_ciclo_pago_expandido_por_webhook_entre_lista_e_lock(): void
    {
        $horario = $this->uso($this->filialA, $this->fichaA, $this->corteA, '2026-11-05', [
            'assinatura_id' => $this->assinatura->id, 'servico_origem_id' => $this->corteOrigem->id,
        ]);
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);
        $intercalou = false;
        DB::listen(function ($query) use (&$intercalou) {
            if ($intercalou || ! str_starts_with($query->sql, 'select "id", "tenant_id" from "agendamentos"')) {
                return;
            }
            $intercalou = true;
            app(AsaasWebhookHandler::class)->handle([
                'id' => 'evt_expand_paid_cycle', 'event' => 'PAYMENT_CONFIRMED',
                'payment' => ['id' => 'pay_expand_paid_cycle', 'subscription' => $this->assinatura->provider_subscription_id,
                    'status' => 'CONFIRMED', 'confirmedDate' => '2026-10-15', 'value' => 99, 'billingType' => 'CREDIT_CARD'],
            ]);
        });
        $this->comoTenant($this->filialA);
        $this->assertSame(0, app(MembershipEntitlementService::class)->liberarHorariosForaDoPeriodo($this->assinatura));
        $this->assertTrue($intercalou);
        $this->assertSame($this->filialA->id, app(CurrentTenant::class)->id());
        $this->comoTenant($this->tenant);
        $this->assertSame('2026-11-15', $this->assinatura->fresh()->ciclo_pago_ate->toDateString());
        $this->assertSame('cancelado', $this->assinatura->fresh()->status);
        $this->assertTrue(Agendamento::withoutGlobalScopes()->findOrFail($horario->id)->assinante);
        $this->assertSame('plano', Agendamento::withoutGlobalScopes()->findOrFail($horario->id)->forma_pagamento);
    }

    public function test_filial_paga_comissao_e_selo_pelas_regras_locais_e_receita_fica_na_origem(): void
    {
        $this->vincular($this->fichaA, $this->filialA);
        $id = $this->reservar($this->fichaA, $this->filialA, $this->corteA, '2026-10-16')->assertCreated()->json('id');
        $this->travelTo(Carbon::parse('2026-10-16 15:00:00', 'America/Sao_Paulo'));

        $this->atuarComoDono($this->filialA);
        $this->comoTenant($this->filialA);
        $selosAntes = (int) $this->fichaA->fresh()->fidelidade_selos;
        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'concluido'])->assertOk();
        $this->assertSame($selosAntes + 1, (int) $this->fichaA->fresh()->fidelidade_selos);

        // Comissão da filial: preço e percentual do serviço LOCAL (40 × 40%).
        $linha = collect(Comissoes::porBarbeiro('2026-10-01', '2026-10-31'))->firstWhere('barbeiroId', 'ba');
        $this->assertSame(40.0, $linha['assinatura']);
        $this->assertSame(16.0, $linha['total']);
        $this->comoTenant($this->tenant);
        $this->assertSame(0, collect(Comissoes::porBarbeiro('2026-10-01', '2026-10-31'))->sum('atendimentos'));

        // Receita: a assinatura existe só na origem.
        $this->assertSame(0, Assinatura::withoutGlobalScopes()->where('tenant_id', 'filiala')->count());
        $this->assertSame(1, (new RelatoriosDeAssinaturas($this->tenant, '2026-10-01', '2026-10-31'))->mrrAtual()['ativas']);
        $this->assertSame(0, app(CurrentTenant::class)->run($this->filialA,
            fn () => (new RelatoriosDeAssinaturas($this->filialA, '2026-10-01', '2026-10-31'))->mrrAtual()['ativas']));
    }
}

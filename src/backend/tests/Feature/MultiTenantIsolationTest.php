<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\TenantContextMissingException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Fase B — garantias de isolamento. O TestCase base cria o Tenant A
 * (subdomain "navalhadeouro") e o define como contexto atual.
 */
class MultiTenantIsolationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantB;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        // Funcionário do tenant A autenticado: as tentativas cross-tenant devem
        // dar 404 (fora do escopo), não 401.
        $this->atuarComoDono($this->tenant);
    }

    private function barbeiro(Tenant $tenant, string $id): Barbeiro
    {
        return app(CurrentTenant::class)->run($tenant, fn () => Barbeiro::create([
            'id' => $id, 'nome' => 'Barbeiro '.$id, 'iniciais' => 'BX', 'cor' => '#C9A227',
            'especialidades' => 'Corte', 'nota_media' => 0, 'avaliacoes' => 0,
            'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6],
            'inicio_min' => 540, 'fim_min' => 1140,
        ]));
    }

    private function agendamento(Tenant $tenant, string $id): Agendamento
    {
        return app(CurrentTenant::class)->run($tenant, fn () => Agendamento::create([
            'id' => $id, 'barbeiro_id' => $this->barbeiroId(), 'servico_nome' => 'Corte', 'data' => '2030-01-01',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado',
        ]));
    }

    public function test_tenant_a_nao_lista_registros_de_tenant_b(): void
    {
        $this->barbeiro($this->tenant, 'a1');
        $this->barbeiro($this->tenantB, 'b1');

        $this->assertSame(1, Barbeiro::count());
        $this->assertSame(['a1'], Barbeiro::pluck('id')->all());

        $this->getJson('/api/barbeiros')->assertOk()->assertJsonCount(1)->assertJsonFragment(['id' => 'a1']);
    }

    public function test_tenant_a_nao_encontra_registro_de_b_por_id(): void
    {
        $this->barbeiro($this->tenantB, 'b1');

        $this->assertNull(Barbeiro::find('b1'));
    }

    public function test_tenant_a_nao_edita_registro_de_b(): void
    {
        $this->agendamento($this->tenantB, 'agb');

        $this->patchJson('/api/agendamentos/agb', ['status' => 'cancelado'])->assertNotFound();

        $status = app(CurrentTenant::class)->run($this->tenantB, fn () => Agendamento::find('agb')->status);
        $this->assertSame('agendado', $status);
    }

    public function test_tenant_a_nao_exclui_registro_de_b(): void
    {
        $this->agendamento($this->tenantB, 'agb');

        $this->deleteJson('/api/agendamentos/agb')->assertNotFound();

        $existe = app(CurrentTenant::class)->run($this->tenantB, fn () => Agendamento::whereKey('agb')->exists());
        $this->assertTrue($existe);
    }

    public function test_registro_criado_recebe_tenant_id_automaticamente(): void
    {
        $b = $this->barbeiro($this->tenant, 'a1'); // criado sob contexto A

        $this->assertSame($this->tenant->id, $b->tenant_id);
    }

    public function test_nao_sobrescreve_tenant_id_para_outro_tenant_ao_criar(): void
    {
        // Sob contexto A, tenta injetar o tenant de B — o contexto deve vencer.
        $b = Barbeiro::create([
            'id' => 'inj', 'tenant_id' => $this->tenantB->id, 'nome' => 'X', 'iniciais' => 'XX',
            'cor' => '#C9A227', 'especialidades' => 'Corte', 'nota_media' => 0, 'avaliacoes' => 0,
            'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6],
            'inicio_min' => 540, 'fim_min' => 1140,
        ]);

        $this->assertSame($this->tenant->id, $b->tenant_id);
    }

    public function test_nao_permite_alterar_tenant_id_de_registro_existente(): void
    {
        $b = $this->barbeiro($this->tenant, 'a1');

        $this->expectException(\RuntimeException::class);

        $b->tenant_id = $this->tenantB->id;
        $b->save();
    }

    public function test_operacao_tenant_scoped_sem_contexto_falha(): void
    {
        app(CurrentTenant::class)->forget();

        $this->expectException(TenantContextMissingException::class);

        Barbeiro::create([
            'id' => 'z', 'nome' => 'Z', 'iniciais' => 'ZZ', 'cor' => '#C9A227',
            'especialidades' => 'Corte', 'nota_media' => 0, 'avaliacoes' => 0,
            'horario' => '—', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6],
            'inicio_min' => 540, 'fim_min' => 1140,
        ]);
    }

    public function test_subdominio_resolve_o_tenant_correto(): void
    {
        $this->barbeiro($this->tenant, 'a1');
        $this->barbeiro($this->tenantB, 'b1');

        app(CurrentTenant::class)->forget();

        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/barbeiros')
            ->assertOk()->assertJsonCount(1)->assertJsonFragment(['id' => 'a1']);
    }

    public function test_subdominio_inexistente_nao_usa_tenant_default(): void
    {
        app(CurrentTenant::class)->forget();

        $this->getJson('http://naoexiste.'.config('tenant.domain').'/api/barbeiros')
            ->assertNotFound();
    }

    public function test_tenant_inativo_nao_acessa(): void
    {
        $this->tenant->update(['status' => TenantStatus::Suspended]);
        app(CurrentTenant::class)->forget();

        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/barbeiros')
            ->assertForbidden();
    }

    public function test_bypass_administrativo_apenas_quando_explicito(): void
    {
        $this->barbeiro($this->tenant, 'a1');
        $this->barbeiro($this->tenantB, 'b1');

        // Consulta normal (contexto A): só vê A.
        $this->assertSame(1, Barbeiro::count());

        // Bypass explícito: enxerga os dois tenants.
        $this->assertSame(2, Barbeiro::withoutGlobalScope(TenantScope::class)->count());
    }
}

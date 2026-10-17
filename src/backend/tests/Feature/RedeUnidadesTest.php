<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Models\Cliente;
use App\Models\Organization;
use App\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * "Trocar de unidade": o painel lista só as unidades ativas da mesma rede, com
 * a atual e a matriz marcadas e a URL gerada pelo servidor. Não dá acesso a
 * nada — cada unidade tem o próprio login.
 */
class RedeUnidadesTest extends TestCase
{
    use RefreshDatabase;

    private Organization $rede;

    private Tenant $filial;

    protected function setUp(): void
    {
        parent::setUp();
        // URL por subdomínio, como em produção (sem o SPA único do dev).
        config()->set('tenant.local_subdomain', null);
        config()->set('tenant.domain', 'navalha.test');
        config()->set('tenant.https', true);

        $this->tenant->update(['nome' => 'Navalha Matriz']);
        $this->filial = $this->criarTenant('filial', 'filial', ['nome' => 'Navalha Centro']);
        $this->rede = $this->criarRede('Rede Navalha', [$this->tenant, $this->filial]);
        $this->rede->forceFill(['primary_tenant_id' => $this->tenant->id])->save();
    }

    /** @param  list<Tenant>  $unidades */
    private function criarRede(string $nome, array $unidades): Organization
    {
        $rede = Organization::create(['nome' => $nome, 'status' => Organization::STATUS_ACTIVE]);
        foreach ($unidades as $t) {
            $t->forceFill(['organization_id' => $rede->id])->save();
        }

        return $rede;
    }

    public function test_lista_as_unidades_da_rede_com_a_atual_e_a_matriz_marcadas(): void
    {
        $this->atuarComoDono();

        $this->getJson('/api/rede/unidades')
            ->assertOk()
            ->assertExactJson([
                'rede' => ['id' => $this->rede->id, 'nome' => 'Rede Navalha'],
                'unidades' => [
                    [
                        'id' => 'filial', 'nome' => 'Navalha Centro', 'atual' => false, 'matriz' => false,
                        'url' => 'https://filial.navalha.test/admin',
                        'acesso' => ['podeTrocar' => false, 'perfilDestino' => null, 'motivo' => 'Acesso não vinculado. Fale com a AW Code.', 'iniciarUrl' => null],
                    ],
                    [
                        'id' => $this->tenant->id, 'nome' => 'Navalha Matriz', 'atual' => true, 'matriz' => true,
                        'url' => 'https://navalhadeouro.navalha.test/admin',
                        'acesso' => ['podeTrocar' => false, 'perfilDestino' => null, 'motivo' => 'Acesso não vinculado. Fale com a AW Code.', 'iniciarUrl' => null],
                    ],
                ],
            ]);
    }

    public function test_qualquer_perfil_da_equipe_ve_a_lista(): void
    {
        foreach (['gerente', 'barbeiro', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->getJson('/api/rede/unidades')->assertOk()->assertJsonCount(2, 'unidades');
        }
    }

    public function test_barbearia_independente_recebe_lista_vazia(): void
    {
        $solta = $this->criarTenant('solta', 'solta', ['nome' => 'Barbearia Solta']);
        $this->comoTenant($solta);
        $this->atuarComoDono($solta);

        $this->getJson('/api/rede/unidades')->assertOk()->assertExactJson(['rede' => null, 'unidades' => []]);
    }

    public function test_rede_desativada_recebe_lista_vazia(): void
    {
        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->atuarComoDono();

        $this->getJson('/api/rede/unidades')->assertOk()->assertExactJson(['rede' => null, 'unidades' => []]);
    }

    public function test_unidade_de_outra_rede_e_independente_nunca_aparecem(): void
    {
        $outra = $this->criarTenant('outra', 'outra', ['nome' => 'Outra Rede Unidade']);
        $this->criarRede('Outra Rede', [$outra]);
        $this->criarTenant('solta', 'solta', ['nome' => 'Barbearia Solta']);
        $this->atuarComoDono();

        $ids = collect($this->getJson('/api/rede/unidades')->assertOk()->json('unidades'))->pluck('id')->all();

        $this->assertSame(['filial', $this->tenant->id], $ids);
    }

    public function test_unidade_que_nao_esta_ativa_nao_aparece(): void
    {
        $this->filial->update(['status' => TenantStatus::Suspended]);
        $inativa = $this->criarTenant('inativa', 'inativa', ['nome' => 'Aaa Inativa', 'status' => TenantStatus::Inactive]);
        $inativa->forceFill(['organization_id' => $this->rede->id])->save();
        $this->atuarComoDono();

        $this->getJson('/api/rede/unidades')
            ->assertOk()
            ->assertJsonCount(1, 'unidades')
            ->assertJsonPath('unidades.0.id', $this->tenant->id);
    }

    public function test_cliente_recebe_403(): void
    {
        Sanctum::actingAs(Cliente::factory()->create(), ['*']);

        $this->getJson('/api/rede/unidades')->assertForbidden();
    }

    public function test_sem_login_recebe_401(): void
    {
        $this->getJson('/api/rede/unidades')->assertUnauthorized();
    }
}

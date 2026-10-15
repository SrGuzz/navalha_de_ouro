<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Http\Controllers\Api\Platform\OrganizationController;
use App\Models\Organization;
use App\Models\PlatformAuditLog;
use App\Models\SaasInvoice;
use App\Models\SaasSubscription;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Platform\EnderecoIndisponivel;
use App\Support\Platform\SubdomainValidator;
use App\Support\Platform\TenantProvisioningService;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Redes de barbearias: a plataforma agrupa unidades existentes e escolhe a
 * matriz, sem mudar a operação delas. O endereço da rede divide o espaço de
 * nomes com os subdomínios das barbearias.
 */
class OrganizationsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $admin = new User;
        $admin->forceFill([
            'name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        Mail::fake();
        config()->set('domain_provisioning.enabled', false);
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($admin);
    }

    private function rede(string $nome = 'Rede Premium', ?string $slug = null): string
    {
        return $this->postJson('/api/platform/organizations', array_filter(['nome' => $nome, 'slug' => $slug]))
            ->assertCreated()->json('id');
    }

    public function test_cria_rede_inclui_unidades_e_a_primeira_vira_matriz(): void
    {
        $filial = $this->criarTenant('filial-1', 'filial1');
        $id = $this->rede();

        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk()
            ->assertJsonPath('matrizId', $this->tenant->id);
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $filial->id])->assertOk()
            ->assertJsonPath('unidades', 2)
            ->assertJsonPath('matrizId', $this->tenant->id);

        $this->assertSame($id, $filial->fresh()->organization_id);
        $this->assertTrue(PlatformAuditLog::where('action', 'organization_unit_added')->exists());
        $this->getJson("/api/platform/tenants/{$filial->id}")->assertOk()
            ->assertJsonPath('organization.id', $id)->assertJsonPath('organization.matriz', false);
    }

    public function test_unidade_nao_entra_em_duas_redes(): void
    {
        $a = $this->rede('Rede A');
        $b = $this->rede('Rede B');
        $this->postJson("/api/platform/organizations/{$a}/units", ['tenantId' => $this->tenant->id])->assertOk();

        $this->postJson("/api/platform/organizations/{$b}/units", ['tenantId' => $this->tenant->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('tenantId');
    }

    public function test_matriz_e_da_propria_rede_e_nao_sai_sem_trocar(): void
    {
        $filial = $this->criarTenant('filial-1', 'filial1');
        $outra = $this->criarTenant('fora-1', 'fora1');
        $id = $this->rede();
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk();
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $filial->id])->assertOk();

        $this->patchJson("/api/platform/organizations/{$id}", ['matrizId' => $outra->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('matrizId');
        $this->deleteJson("/api/platform/organizations/{$id}/units/{$this->tenant->id}")
            ->assertUnprocessable()->assertJsonValidationErrorFor('tenantId');

        $this->patchJson("/api/platform/organizations/{$id}", ['matrizId' => $filial->id])->assertOk()->assertJsonPath('matrizId', $filial->id);
        $this->deleteJson("/api/platform/organizations/{$id}/units/{$this->tenant->id}")->assertOk()->assertJsonPath('unidades', 1);
        $this->assertNull($this->tenant->fresh()->organization_id);
    }

    public function test_endereco_da_rede_e_dos_subdominios_nao_colidem(): void
    {
        $this->postJson('/api/platform/organizations', ['nome' => 'Rede', 'slug' => 'navalhadeouro'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('slug');
        $this->postJson('/api/platform/organizations', ['nome' => 'Rede', 'slug' => 'app'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('slug');

        $this->rede('Rede Premium', 'premium');

        // Uma barbearia nova não pode pegar o endereço da rede.
        $this->postJson('/api/onboarding/subdomain/check', ['subdomain' => 'premium'])->assertOk()
            ->assertJsonPath('available', false)->assertJsonPath('reason', 'taken');
    }

    public function test_so_admin_da_plataforma(): void
    {
        $this->atuarComoDono();

        $this->getJson('/api/platform/organizations')->assertStatus(403);
    }

    public function test_rede_desativada_mantem_as_unidades(): void
    {
        $id = $this->rede();
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk();

        $this->patchJson("/api/platform/organizations/{$id}", ['status' => 'disabled'])->assertOk()->assertJsonPath('status', 'disabled');

        $this->assertSame(Organization::STATUS_DISABLED, Organization::find($id)->status);
        $this->assertSame($id, $this->tenant->fresh()->organization_id);
    }

    public function test_rede_mantem_o_proprio_endereco_e_normaliza(): void
    {
        $id = $this->rede('Rede Premium', ' Premium ');
        $this->assertSame('premium', Organization::find($id)->slug);

        // Salvar de novo com o próprio endereço (e só o nome) não é colisão.
        $this->patchJson("/api/platform/organizations/{$id}", ['nome' => 'Rede Premium SP', 'slug' => 'premium'])->assertOk()
            ->assertJsonPath('slug', 'premium')->assertJsonPath('nome', 'Rede Premium SP');
        $this->patchJson("/api/platform/organizations/{$id}", ['nome' => 'Rede Premium'])->assertOk()->assertJsonPath('slug', 'premium');

        // Outra rede não pega o mesmo endereço; nem o subdomínio de uma barbearia.
        $this->postJson('/api/platform/organizations', ['nome' => 'Outra', 'slug' => 'premium'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('slug');
        $outra = $this->rede('Outra Rede', 'outra');
        $this->patchJson("/api/platform/organizations/{$outra}", ['slug' => 'premium'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('slug');
        $this->patchJson("/api/platform/organizations/{$outra}", ['slug' => 'navalhadeouro'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('slug');
        $this->assertSame('outra', Organization::find($outra)->slug);

        // Vazio tira o endereço; formato inválido é recusado.
        $this->patchJson("/api/platform/organizations/{$outra}", ['slug' => ''])->assertOk()->assertJsonPath('slug', null);
        $this->patchJson("/api/platform/organizations/{$outra}", ['slug' => 'a_b'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('slug');
    }

    public function test_barbearia_nao_pega_o_endereco_da_rede_em_nenhum_caminho(): void
    {
        $this->rede('Rede Premium', 'premium');
        $base = ['owner' => ['nome' => 'Dona Nova', 'email' => 'dona@nova.test'], 'nome' => 'Nova Barbearia'];

        // Criação pela plataforma.
        $this->postJson('/api/platform/tenants', $base + ['id' => 'nova', 'subdomain' => 'premium'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('subdomain');
        // Troca de endereço pela plataforma.
        $this->patchJson("/api/platform/tenants/{$this->tenant->id}", ['subdomain' => 'premium'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('subdomain');
        $this->assertSame('navalhadeouro', $this->tenant->fresh()->subdomain);
        $this->assertNull(Tenant::find('nova'));
    }

    public function test_gravacao_confere_o_nome_de_novo_mesmo_se_a_validacao_passou(): void
    {
        // Simula a corrida: a validação já passou e, antes de gravar, a rede
        // pegou o nome. O provisionamento (cadastro público e plataforma) recusa
        // sem criar a barbearia.
        Organization::create(['nome' => 'Rede Corrida', 'slug' => 'corrida', 'status' => 'active']);

        try {
            app(TenantProvisioningService::class)->provision(['id' => 'corrida', 'nome' => 'Corrida', 'subdomain' => 'corrida']);
            $this->fail('Deveria recusar o endereço da rede.');
        } catch (EnderecoIndisponivel) {
        }
        $this->assertNull(Tenant::find('corrida'));

        // E o inverso: subdomínio de barbearia não vira endereço de rede na gravação.
        $gravou = false;
        try {
            SubdomainValidator::reservar('navalhadeouro', function () use (&$gravou) {
                $gravou = true;
            }, ignorarOrganizacao: 'qualquer');
            $this->fail('Deveria recusar o subdomínio da barbearia.');
        } catch (EnderecoIndisponivel) {
        }
        $this->assertFalse($gravou);
    }

    public function test_rede_com_binding_velho_nao_retoma_endereco_que_virou_de_barbearia(): void
    {
        $id = $this->rede('Rede Premium', 'abc');
        // B carregou a rede com "abc"; A trocou para "xyz" e uma barbearia pegou "abc"
        // logo depois de B passar pela validação.
        $velha = Organization::find($id);
        Organization::whereKey($id)->update(['slug' => 'xyz']);
        $criou = false;
        DB::listen(function ($q) use (&$criou) {
            if (! $criou && str_contains($q->sql, 'count(*)') && str_contains($q->sql, '"tenants"') && in_array('abc', $q->bindings, true)) {
                $criou = true;
                $this->criarTenant('abc', 'abc');
            }
        });

        $request = Request::create("/api/platform/organizations/{$id}", 'PATCH', ['slug' => 'abc']);
        $request->setUserResolver(fn () => User::where('email', 'admin@plataforma.com')->first());
        try {
            app(OrganizationController::class)->update($request, $velha);
            $this->fail('Deveria recusar o endereço que já é da barbearia.');
        } catch (ValidationException $e) {
            $this->assertArrayHasKey('slug', $e->errors());
        }

        $this->assertTrue($criou);
        $this->assertSame('xyz', Organization::find($id)->slug);
        $this->assertFalse(PlatformAuditLog::where('action', 'organization_updated')->exists());
    }

    public function test_falha_na_matriz_desfaz_o_endereco_e_a_auditoria(): void
    {
        $id = $this->rede('Rede Premium', 'premium');
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk();
        $fora = $this->criarTenant('fora-1', 'fora1');

        $this->patchJson("/api/platform/organizations/{$id}", ['slug' => 'premium-sp', 'nome' => 'Rede SP', 'matrizId' => $fora->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('matrizId');

        $org = Organization::find($id);
        $this->assertSame(['premium', 'Rede Premium', $this->tenant->id], [$org->slug, $org->nome, $org->primary_tenant_id]);
        $this->assertFalse(PlatformAuditLog::where('action', 'organization_updated')->exists());
        // O nome não ficou preso: outra rede pode usá-lo.
        $this->rede('Rede Nova', 'premium-sp');
    }

    public function test_reservar_ignora_so_o_proprio_registro(): void
    {
        $this->assertTrue(SubdomainValidator::reservar('navalhadeouro', fn () => true, ignorarTenant: $this->tenant->id));
        $this->assertTrue(SubdomainValidator::isTaken('navalhadeouro', ignorarOrganizacao: 'x'));
        $this->assertFalse(SubdomainValidator::isTaken('navalhadeouro', ignorarTenant: $this->tenant->id));
    }

    public function test_inclusao_recusa_sistema_e_inexistente(): void
    {
        $sistema = $this->criarTenant('sys-x', 'sysx', ['is_system' => true]);
        $id = $this->rede();

        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $sistema->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('tenantId');
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => 'nao-existe'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('tenantId');
        $this->postJson("/api/platform/organizations/{$id}/units", [])
            ->assertUnprocessable()->assertJsonValidationErrorFor('tenantId');
        $this->postJson('/api/platform/organizations/nao-existe/units', ['tenantId' => $this->tenant->id])->assertNotFound();
        $this->assertNull($sistema->fresh()->organization_id);
        $this->assertNull($this->tenant->fresh()->organization_id);

        $this->patchJson("/api/platform/organizations/{$id}", ['status' => 'qualquer'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('status');
        $this->postJson('/api/platform/organizations', ['nome' => 'ab'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('nome');
    }

    public function test_entrar_e_sair_da_rede_nao_mexe_na_operacao_nem_na_cobranca(): void
    {
        $plano = $this->planoSaas();
        $this->tenant->forceFill(['saas_plan_id' => $plano->id])->save();
        $sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id,
            'status' => SaasSubscriptionStatus::Active, 'contracted_price' => '79.90',
        ]);
        $antesTenant = $this->tenant->fresh()->only(['subdomain', 'status', 'saas_plan_id', 'is_system']);
        $antesSub = $sub->fresh()->only(['status', 'saas_plan_id', 'contracted_price']);
        $faturas = SaasInvoice::count();

        $id = $this->rede();
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk();
        $this->patchJson("/api/platform/organizations/{$id}", ['status' => 'disabled'])->assertOk();
        $this->patchJson("/api/platform/organizations/{$id}", ['status' => 'active'])->assertOk();
        $this->patchJson("/api/platform/organizations/{$id}", ['matrizId' => null])->assertOk();
        $this->deleteJson("/api/platform/organizations/{$id}/units/{$this->tenant->id}")->assertOk();

        $this->assertSame($antesTenant, $this->tenant->fresh()->only(['subdomain', 'status', 'saas_plan_id', 'is_system']));
        $this->assertSame($antesSub, $sub->fresh()->only(['status', 'saas_plan_id', 'contracted_price']));
        $this->assertSame($faturas, SaasInvoice::count());
        $this->assertSame(1, SaasSubscription::where('tenant_id', $this->tenant->id)->count());
    }

    public function test_rede_desativada_e_so_rotulo(): void
    {
        $filial = $this->criarTenant('filial-1', 'filial1');
        $id = $this->rede();
        $this->patchJson("/api/platform/organizations/{$id}", ['status' => 'disabled'])->assertOk();

        // Desativar não trava a gestão das unidades nesta fase.
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk()
            ->assertJsonPath('status', 'disabled')->assertJsonPath('matrizId', $this->tenant->id);
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $filial->id])->assertOk();
        $this->deleteJson("/api/platform/organizations/{$id}/units/{$filial->id}")->assertOk()->assertJsonPath('unidades', 1);
    }

    public function test_rede_de_uma_unidade_fica_sem_matriz_e_esvazia(): void
    {
        $id = $this->rede();
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk();

        // Única unidade é a matriz: sair direto é recusado; "deixar sem matriz" e depois tirar.
        $this->deleteJson("/api/platform/organizations/{$id}/units/{$this->tenant->id}")
            ->assertUnprocessable()->assertJsonValidationErrorFor('tenantId');
        $this->patchJson("/api/platform/organizations/{$id}", ['matrizId' => null])->assertOk()
            ->assertJsonPath('matrizId', null)->assertJsonPath('unidadesLista.0.matriz', false);
        // Limpar de novo é idempotente (sem nova auditoria).
        $auditorias = PlatformAuditLog::where('action', 'organization_updated')->count();
        $this->patchJson("/api/platform/organizations/{$id}", ['matrizId' => null])->assertOk();
        $this->assertSame($auditorias, PlatformAuditLog::where('action', 'organization_updated')->count());

        $this->deleteJson("/api/platform/organizations/{$id}/units/{$this->tenant->id}")->assertOk()->assertJsonPath('unidades', 0);
        $this->assertNull($this->tenant->fresh()->organization_id);
        // Unidade independente de novo pode entrar em outra rede.
        $outra = $this->rede('Outra Rede');
        $this->postJson("/api/platform/organizations/{$outra}/units", ['tenantId' => $this->tenant->id])->assertOk();
    }

    public function test_tirar_e_matriz_so_com_unidade_desta_rede(): void
    {
        $filial = $this->criarTenant('filial-1', 'filial1');
        $a = $this->rede('Rede A');
        $b = $this->rede('Rede B');
        $this->postJson("/api/platform/organizations/{$a}/units", ['tenantId' => $this->tenant->id])->assertOk();
        $this->postJson("/api/platform/organizations/{$b}/units", ['tenantId' => $filial->id])->assertOk();

        // Unidade de outra rede: nem matriz daqui, nem sai por aqui.
        $this->patchJson("/api/platform/organizations/{$a}", ['matrizId' => $filial->id])
            ->assertUnprocessable()->assertJsonValidationErrorFor('matrizId');
        $this->patchJson("/api/platform/organizations/{$a}", ['matrizId' => 'nao-existe'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('matrizId');
        $this->deleteJson("/api/platform/organizations/{$a}/units/{$filial->id}")->assertNotFound();
        $this->assertSame($b, $filial->fresh()->organization_id);
        $this->assertSame($this->tenant->id, Organization::find($a)->primary_tenant_id);

        // Sem matriz escolhida, a unidade pode sair.
        $this->patchJson("/api/platform/organizations/{$a}", ['matrizId' => null])->assertOk()->assertJsonPath('matrizId', null);
        $this->deleteJson("/api/platform/organizations/{$a}/units/{$this->tenant->id}")->assertOk()->assertJsonPath('unidades', 0);
        $this->assertTrue(PlatformAuditLog::where('action', 'organization_unit_removed')->where('target_id', $a)->exists());
        $this->assertTrue(PlatformAuditLog::where('action', 'organization_updated')->where('target_id', $a)->exists());
    }

    public function test_banco_garante_matriz_da_propria_rede(): void
    {
        $filial = $this->criarTenant('filial-1', 'filial1');
        $id = $this->rede();
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertOk();

        // Mesmo por fora do controller: matriz que não é unidade da rede falha.
        try {
            Organization::whereKey($id)->update(['primary_tenant_id' => $filial->id]);
            $this->fail('A FK composta deveria recusar matriz de fora da rede.');
        } catch (QueryException) {
        }

        // E a matriz não sai da rede enquanto for matriz.
        $this->expectException(QueryException::class);
        Tenant::whereKey($this->tenant->id)->update(['organization_id' => null]);
    }

    public function test_dono_de_barbearia_nao_mexe_em_redes(): void
    {
        $id = $this->rede();
        $this->atuarComoDono();

        $this->postJson('/api/platform/organizations', ['nome' => 'Minha Rede'])->assertStatus(403);
        $this->getJson("/api/platform/organizations/{$id}")->assertStatus(403);
        $this->patchJson("/api/platform/organizations/{$id}", ['nome' => 'Tomada'])->assertStatus(403);
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $this->tenant->id])->assertStatus(403);
        $this->deleteJson("/api/platform/organizations/{$id}/units/{$this->tenant->id}")->assertStatus(403);

        $this->assertSame('Rede Premium', Organization::find($id)->nome);
        $this->assertNull($this->tenant->fresh()->organization_id);
        $this->assertSame(1, Organization::count());
    }

    public function test_lista_de_barbearias_mostra_a_rede_e_filtra_independentes(): void
    {
        $filial = $this->criarTenant('filial-1', 'filial1');
        $id = $this->rede('Rede Premium');
        $this->postJson("/api/platform/organizations/{$id}/units", ['tenantId' => $filial->id])->assertOk();

        $todas = collect($this->getJson('/api/platform/tenants')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame('Rede Premium', $todas[$filial->id]['organization']['nome']);
        $this->assertNull($todas[$this->tenant->id]['organization']);

        $this->getJson('/api/platform/tenants?semRede=1')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->tenant->id);
    }
}

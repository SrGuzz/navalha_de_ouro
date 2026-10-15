<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Models\SaasPlan;
use App\Models\Tenant;
use App\Support\Pwa\WebManifestBuilder;
use App\Support\Tenant\HostContext;
use App\Support\Tenant\TenantHostResolver;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Manifesto da PWA por Host: cada barbearia (subdomínio) recebe o próprio
 * nome, o painel central tem identidade separada, o site institucional não é
 * instalável e nada vaza entre tenants.
 */
class WebManifestTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('tenant.domain', 'awcode.test');
        config()->set('tenant.platform_host', 'app.awcode.test');

        $this->criarTenant('t-navalha', 'navalha', [
            'nome' => 'Barbearia Navalha de Ouro',
            'cnpj' => '12.345.678/0001-90',
            'whatsapp' => '+5531999990000',
            'endereco' => 'Rua Secreta, 42 - Centro',
        ]);
        $this->criarTenant('t-studio', 'studio', ['nome' => 'Studio Corte Fino']);
    }

    private function manifesto(string $host): TestResponse
    {
        return $this->get("https://{$host}/manifest.webmanifest");
    }

    public function test_tema_claro_do_site_pinta_a_barra_do_app_instalado(): void
    {
        $plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-tema', 'preco' => 99, 'billing_interval' => 'monthly', 'trial_days' => 0,
            'allow_online_payments' => true, 'allow_custom_whatsapp' => false, 'features' => ['custom_branding'], 'ativo' => true,
        ]);
        Tenant::find('t-studio')->update(['saas_plan_id' => $plano->id, 'tema_site' => 'claro']);

        $this->manifesto('studio.awcode.test')->assertOk()->assertJson(['theme_color' => '#f7f6f2', 'background_color' => '#f7f6f2']);
        // Sem o recurso no plano (ou tema escuro), fica a cor padrão.
        $this->manifesto('navalha.awcode.test')->assertOk()->assertJsonPath('theme_color', config('pwa.theme_color'));
    }

    public function test_tema_padrao_no_claro_pinta_a_barra_mesmo_sem_o_pro(): void
    {
        // Tema padrão aplicado no modo claro (sem tema personalizado no ar): vale em qualquer plano.
        Tenant::find('t-navalha')->update(['tema_site' => 'claro', 'cor_destaque' => null, 'tema_site_id' => null]);

        $this->manifesto('navalha.awcode.test')->assertOk()->assertJson(['theme_color' => '#f7f6f2', 'background_color' => '#f7f6f2']);
    }

    public function test_tenant_recebe_manifesto_com_o_proprio_nome(): void
    {
        $resp = $this->manifesto('navalha.awcode.test')->assertOk();

        $this->assertStringStartsWith('application/manifest+json', (string) $resp->headers->get('Content-Type'));
        $resp->assertJson([
            'id' => '/',
            'name' => 'Barbearia Navalha de Ouro',
            'short_name' => 'Navalha',
            'lang' => 'pt-BR',
            'dir' => 'ltr',
            'start_url' => '/',
            'scope' => '/',
            'display' => 'standalone',
            'orientation' => 'any',
        ]);
        $this->assertNotEmpty($resp->json('description'));
        $this->assertNotEmpty($resp->json('theme_color'));
        $this->assertNotEmpty($resp->json('background_color'));

        $icones = collect($resp->json('icons'));
        $this->assertTrue($icones->contains(fn ($i) => $i['sizes'] === '192x192' && $i['purpose'] === 'any'));
        $this->assertTrue($icones->contains(fn ($i) => $i['sizes'] === '512x512' && $i['purpose'] === 'any'));
        $this->assertTrue($icones->contains(fn ($i) => $i['sizes'] === '512x512' && $i['purpose'] === 'maskable'));
        foreach ($icones as $icone) {
            $this->assertStringEndsWith('?v=navalha-grade-2', $icone['src']);
        }

        $this->assertSame(['/agendar', '/agendamentos', '/conta'], array_column($resp->json('shortcuts'), 'url'));
        $this->assertSame($resp->json('icons.0.src'), $resp->json('shortcuts.0.icons.0.src'));
    }

    public function test_headers_de_tipo_vary_e_cache_curto(): void
    {
        $resp = $this->manifesto('navalha.awcode.test')->assertOk();

        $this->assertStringContainsString('Host', (string) $resp->headers->get('Vary'));
        $cache = (string) $resp->headers->get('Cache-Control');
        $this->assertStringContainsString('max-age=300', $cache);
        $this->assertStringContainsString('must-revalidate', $cache);
        $this->assertStringNotContainsString('immutable', $cache);
        // Fora do grupo web: nada de sessão nem cookie no manifesto.
        $this->assertEmpty($resp->headers->getCookies());
    }

    public function test_dois_tenants_recebem_manifestos_diferentes_e_isolados(): void
    {
        $navalha = $this->manifesto('navalha.awcode.test')->assertOk();
        $studio = $this->manifesto('studio.awcode.test')->assertOk();

        $this->assertSame('Studio Corte Fino', $studio->json('name'));
        $this->assertNotSame($navalha->json('name'), $studio->json('name'));
        $this->assertStringNotContainsString('Studio Corte Fino', $navalha->getContent());
        $this->assertStringNotContainsString('Navalha de Ouro', $studio->getContent());

        // Nada absoluto: id, start_url, scope e ícones resolvem contra a origem
        // de quem pediu — uma instalação nunca aponta para outro subdomínio.
        $this->assertStringNotContainsString('awcode.test', $navalha->getContent());
        $this->assertStringNotContainsString('awcode.test', $studio->getContent());
    }

    public function test_manifesto_nao_expoe_dados_pessoais_nem_configuracoes(): void
    {
        $corpo = $this->manifesto('navalha.awcode.test')->assertOk()->getContent();

        foreach (['12.345.678/0001-90', '5531999990000', 'Rua Secreta', 't-navalha', 'cnpj', 'whatsapp', 'endereco', 'email', 'token'] as $proibido) {
            $this->assertStringNotContainsStringIgnoringCase($proibido, $corpo);
        }
    }

    public function test_plataforma_tem_manifesto_proprio(): void
    {
        $resp = $this->manifesto('app.awcode.test')->assertOk();

        $resp->assertJson([
            'id' => '/platform',
            'name' => 'AW Code — Administração',
            'short_name' => 'AW Admin',
            'start_url' => '/platform',
            'display' => 'standalone',
        ]);
        $this->assertStringNotContainsString('Navalha de Ouro', $resp->getContent());
    }

    public function test_site_institucional_nao_anuncia_instalacao(): void
    {
        foreach (['awcode.test', 'www.awcode.test'] as $host) {
            $resp = $this->manifesto($host)->assertNotFound();
            $this->assertStringStartsWith('application/json', (string) $resp->headers->get('Content-Type'));
            $this->assertStringNotContainsString('<html', $resp->getContent());
            $this->assertStringContainsString('no-store', (string) $resp->headers->get('Cache-Control'));
        }
    }

    public function test_tenant_inexistente_nao_cai_em_outra_barbearia(): void
    {
        $resp = $this->manifesto('naoexiste.awcode.test')->assertNotFound();

        $this->assertStringNotContainsString('Navalha', $resp->getContent());
        $this->assertStringNotContainsString('<html', $resp->getContent());
    }

    public function test_tenant_indisponivel_responde_403_sem_manifesto(): void
    {
        $this->criarTenant('t-suspensa', 'suspensa', ['nome' => 'Barbearia Suspensa', 'status' => TenantStatus::Suspended]);

        $resp = $this->manifesto('suspensa.awcode.test')->assertForbidden();
        $this->assertNull($resp->json('name'));
    }

    public function test_localhost_fora_de_producao_usa_manifesto_generico(): void
    {
        $resp = $this->manifesto('localhost')->assertOk();

        $resp->assertJson(['name' => 'Navalha de Ouro (local)', 'start_url' => '/']);
        $this->assertStringNotContainsString('Tenant navalhadeouro', $resp->getContent());
    }

    public function test_localhost_em_producao_nao_tem_fallback(): void
    {
        $original = $this->app->environment();
        $this->app['env'] = 'production';

        try {
            $this->manifesto('localhost')->assertNotFound();
        } finally {
            $this->app['env'] = $original;
        }
    }

    public function test_resolvedor_classifica_hosts_com_as_regras_do_resolve_tenant(): void
    {
        $hosts = app(TenantHostResolver::class);

        $this->assertSame(HostContext::Corporate, $hosts->context('awcode.test'));
        $this->assertSame(HostContext::Corporate, $hosts->context('WWW.awcode.test.'));
        $this->assertSame(HostContext::Platform, $hosts->context('app.awcode.test'));
        $this->assertSame(HostContext::Tenant, $hosts->context('navalha.awcode.test'));

        $this->assertSame('navalha', $hosts->subdomain('navalha.awcode.test'));
        $this->assertSame('t-navalha', $hosts->resolve('navalha.awcode.test')->tenant?->id);
        $this->assertSame(404, $hosts->resolve('naoexiste.awcode.test')->status);
    }

    public function test_nome_curto_para_a_tela_inicial(): void
    {
        $builder = app(WebManifestBuilder::class);

        $this->assertSame('Navalha', $builder->shortName('Barbearia Navalha de Ouro'));
        $this->assertSame('Studio Corte', $builder->shortName('Studio Corte Fino'));
        $this->assertSame('Barbearia', $builder->shortName('Barbearia'));
        $this->assertSame('Dom', $builder->shortName('Barbearia Dom'));
        $this->assertSame('Supercalifra', $builder->shortName('Supercalifragilistico'));
    }
}

<?php

namespace Tests\Feature;

use App\Enums\DomainProvisioningStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Enums\TenantStatus;
use App\Models\Barbeiro;
use App\Models\Organization;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Servico;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Site público da rede (<slug-da-rede>.<domínio>): diretório das unidades,
 * resolvido só pelo Host real, sem contexto de tenant, com SEO próprio, o
 * marcador navalha:host-context=network e sem PWA.
 */
class SiteDaRedeTest extends TestCase
{
    use RefreshDatabase;

    private const MARCADOR = '<meta name="navalha:host-context" content="network" />';

    private string $indice;

    private Organization $rede;

    private Tenant $centro;

    private Tenant $savassi;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('tenant.domain', 'awcode.test');
        config()->set('tenant.platform_host', 'app.awcode.test');
        config()->set('tenant.https', true);
        // URLs por subdomínio, como em produção (sem o SPA único do dev).
        config()->set('tenant.local_subdomain', null);
        config()->set('seo.indexar', true);

        $this->indice = tempnam(sys_get_temp_dir(), 'spa');
        file_put_contents($this->indice, "<!doctype html>\n<html lang=\"pt-BR\">\n  <head>\n    <meta charset=\"UTF-8\" />\n    <title>Navalha</title>\n  </head>\n  <body>\n    <div id=\"root\"></div>\n  </body>\n</html>\n");
        config()->set('seo.spa_index', $this->indice);

        $this->rede = Organization::create(['nome' => 'Rede Corte Fino', 'slug' => 'cortefino', 'status' => Organization::STATUS_ACTIVE]);
        $this->centro = $this->unidade('centro', 'Corte Fino Centro', [
            'endereco' => 'Rua da Bahia, 100 - Centro, Belo Horizonte - MG',
            'whatsapp' => '(31) 99866-3666', 'cnpj' => '12.345.678/0001-90',
        ]);
        $this->savassi = $this->unidade('savassi', 'Corte Fino Savassi');
        $this->rede->forceFill(['primary_tenant_id' => $this->centro->id])->save();
        $this->pronta($this->centro);
        $this->pronta($this->savassi);

        // As requisições resolvem o contexto pelo Host, como em produção.
        app(CurrentTenant::class)->forget();
    }

    protected function tearDown(): void
    {
        @unlink($this->indice);
        parent::tearDown();
    }

    private function unidade(string $sub, string $nome, array $o = [], ?Organization $rede = null): Tenant
    {
        $t = $this->criarTenant('t-'.$sub, $sub, ['nome' => $nome, ...$o]);
        $t->forceFill(['organization_id' => ($rede ?? $this->rede)->id])->save();

        return $t->refresh();
    }

    private function pronta(Tenant $t): void
    {
        app(CurrentTenant::class)->run($t, function () {
            Servico::create(['nome' => 'Corte', 'duracao_min' => 45, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
            Barbeiro::create([
                'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#C9A227', 'especialidades' => 'Corte', 'horario' => 'Seg–Sáb',
                'ativo' => true, 'dias_trabalho' => [1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
            ]);
        });
    }

    private function provisionamento(Tenant $t, DomainProvisioningStatus $status): void
    {
        TenantDomainProvisioning::create(['tenant_id' => $t->id, 'public_token_hash' => hash('sha256', $t->id), 'status' => $status]);
    }

    private function diretorio(string $host = 'cortefino.awcode.test', array $headers = []): TestResponse
    {
        return $this->getJson("https://{$host}/api/rede", $headers);
    }

    /** @return list<string> */
    private function nomes(TestResponse $r): array
    {
        return array_column($r->json('unidades'), 'nome');
    }

    /** @return list<array<string, mixed>> */
    private function jsonLd(TestResponse $r): array
    {
        preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', $r->getContent(), $m);

        return array_map(fn ($j) => json_decode($j, true, flags: JSON_THROW_ON_ERROR), $m[1]);
    }

    // -- GET /api/rede -----------------------------------------------------------

    public function test_host_da_rede_lista_as_unidades_so_com_dados_publicos_e_sem_sessao(): void
    {
        $r = $this->diretorio();

        $this->assertContains('Host', array_map('trim', explode(',', (string) $r->headers->get('Vary'))));
        $r->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertExactJson([
                'rede' => ['nome' => 'Rede Corte Fino', 'slug' => 'cortefino'],
                'unidades' => [
                    ['id' => 'centro', 'nome' => 'Corte Fino Centro', 'endereco' => 'Rua da Bahia, 100 - Centro, Belo Horizonte - MG', 'situacao' => 'disponivel', 'url' => 'https://centro.awcode.test/'],
                    ['id' => 'savassi', 'nome' => 'Corte Fino Savassi', 'endereco' => null, 'situacao' => 'disponivel', 'url' => 'https://savassi.awcode.test/'],
                ],
            ]);
        $this->assertEmpty($r->headers->getCookies());
        // Nada privado: nem id interno, telefone, CNPJ, matriz ou status.
        foreach (['t-centro', '99866', '12.345.678', 'primary_tenant', 'active', $this->rede->id] as $privado) {
            $this->assertStringNotContainsString($privado, $r->getContent());
        }
        // A requisição não deixa contexto de tenant para trás.
        $this->assertFalse(app(CurrentTenant::class)->check());
    }

    public function test_situacao_das_unidades_segue_status_readiness_provisionamento_e_gate(): void
    {
        $this->unidade('obra', 'Corte Fino Obra');                       // ativa sem serviço/profissional
        $fila = $this->unidade('fila', 'Corte Fino Fila', ['status' => TenantStatus::Inactive]);
        $this->provisionamento($fila, DomainProvisioningStatus::WaitingTls);
        $falha = $this->unidade('falha', 'Corte Fino Falha', ['status' => TenantStatus::Inactive]);
        $this->provisionamento($falha, DomainProvisioningStatus::Failed);
        $this->unidade('desligada', 'Corte Fino Desligada', ['status' => TenantStatus::Inactive]);
        $manual = $this->unidade('manual', 'Corte Fino Manual', ['status' => TenantStatus::Inactive]);
        $this->provisionamento($manual, DomainProvisioningStatus::Active);
        $this->unidade('suspensa', 'Corte Fino Suspensa', ['status' => TenantStatus::Suspended]);
        $this->unidade('cancelada', 'Corte Fino Cancelada', ['status' => TenantStatus::Canceled]);
        $this->unidade('sistema', 'Corte Fino Sistema', ['is_system' => true]);
        $this->criarTenant('t-solta', 'solta', ['nome' => 'Barbearia Independente']);

        $r = $this->diretorio()->assertOk();

        $this->assertSame(['Corte Fino Centro', 'Corte Fino Savassi', 'Corte Fino Falha', 'Corte Fino Fila', 'Corte Fino Obra'], $this->nomes($r));
        $emBreve = collect($r->json('unidades'))->where('situacao', 'em_breve');
        $this->assertSame(['falha', 'fila', 'obra'], $emBreve->pluck('id')->values()->all());
        $this->assertSame([null, null, null], $emBreve->pluck('url')->values()->all());
        // Nenhum status interno ou erro operacional sai.
        foreach (['waiting_tls', 'failed', 'inactive', 'suspended'] as $interno) {
            $this->assertStringNotContainsString($interno, $r->getContent());
        }
    }

    public function test_unidade_bloqueada_pela_mensalidade_some_inclusive_filial_pela_matriz_atrasada(): void
    {
        $plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-rede', 'preco' => 199, 'billing_interval' => 'monthly', 'trial_days' => 0,
            'allow_online_payments' => false, 'allow_custom_whatsapp' => false, 'features' => [], 'ativo' => true,
        ]);
        $sub = SaasSubscription::create([
            'tenant_id' => $this->centro->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_centro', 'status' => SaasSubscriptionStatus::PastDue,
            'current_period_end' => now()->addMonth(), 'grace_period_ends_at' => now()->addDay(),
        ]);
        $this->savassi->forceFill(['saas_billing_owner_id' => $this->centro->id, 'saas_gerenciado_em' => now()])->save();

        // Ainda na tolerância: as duas aparecem.
        $this->assertSame(['Corte Fino Centro', 'Corte Fino Savassi'], $this->nomes($this->diretorio()));

        // Tolerância acabou: a matriz e a filial coberta saem (o site delas bloqueia).
        $sub->update(['grace_period_ends_at' => now()->subMinute()]);
        $this->assertSame([], $this->diretorio()->assertOk()->json('unidades'));

        // Assinatura própria suspensa também tira a unidade.
        $sub->update(['status' => SaasSubscriptionStatus::Active, 'grace_period_ends_at' => null]);
        $this->savassi->forceFill(['saas_billing_owner_id' => null])->save();
        SaasSubscription::create([
            'tenant_id' => $this->savassi->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_savassi', 'status' => SaasSubscriptionStatus::Suspended,
        ]);
        $this->assertSame(['Corte Fino Centro'], $this->nomes($this->diretorio()));
    }

    public function test_mudancas_valem_no_proximo_pedido_sem_cache(): void
    {
        $this->assertCount(2, $this->diretorio()->json('unidades'));

        $this->savassi->update(['status' => TenantStatus::Suspended]);
        $this->assertSame(['Corte Fino Centro'], $this->nomes($this->diretorio()));

        $this->rede->forceFill(['primary_tenant_id' => null])->save();
        $this->centro->forceFill(['organization_id' => null])->save();
        $this->assertSame([], $this->diretorio()->assertOk()->json('unidades'));

        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->diretorio()->assertNotFound()->assertExactJson(['message' => 'Rede não encontrada.']);
    }

    public function test_duas_redes_nao_misturam_unidades(): void
    {
        $outra = Organization::create(['nome' => 'Rede Navalha', 'slug' => 'navalharede', 'status' => Organization::STATUS_ACTIVE]);
        $this->pronta($this->unidade('pampulha', 'Navalha Pampulha', [], $outra));

        $this->assertSame(['Corte Fino Centro', 'Corte Fino Savassi'], $this->nomes($this->diretorio()));
        $r = $this->diretorio('navalharede.awcode.test')->assertOk();
        $this->assertSame(['nome' => 'Rede Navalha', 'slug' => 'navalharede'], $r->json('rede'));
        $this->assertSame(['Navalha Pampulha'], $this->nomes($r));
    }

    public function test_so_o_host_exato_da_rede_serve_o_diretorio(): void
    {
        foreach ([
            'awcode.test',                    // apex
            'www.awcode.test',                // institucional
            'app.awcode.test',                // plataforma
            'centro.awcode.test',             // unidade (tenant)
            'desconhecida.awcode.test',       // slug sem rede
            'x.cortefino.awcode.test',        // mais de um rótulo
            'cortefino.x.awcode.test',
            'cortefino.outrodominio.test',    // fora do domínio
            'cortefino.awcode.test.evil.test',
            'localhost',                      // sem fallback local
        ] as $host) {
            $this->diretorio($host)->assertNotFound();
        }

        // Nem cabeçalho encaminhado nem query string escolhem a rede.
        $this->diretorio('awcode.test', ['X-Forwarded-Host' => 'cortefino.awcode.test'])->assertNotFound();
        $this->getJson('https://awcode.test/api/rede?rede=cortefino')->assertNotFound();
        config()->set('tenant.local_subdomain', 'cortefino');
        $this->diretorio('localhost')->assertNotFound();
        // Host com maiúsculas é o mesmo host.
        $this->diretorio('CorteFino.AWCode.test')->assertOk();
    }

    public function test_slug_de_rede_igual_ao_subdominio_de_uma_barbearia_legada_continua_sendo_a_barbearia(): void
    {
        $legada = Organization::create(['nome' => 'Rede Legada', 'slug' => 'legado', 'status' => Organization::STATUS_ACTIVE]);
        $this->pronta($this->unidade('legadofilial', 'Legado Filial', [], $legada));
        $this->pronta($this->criarTenant('t-legado', 'legado', ['nome' => 'Barbearia Legado']));

        $this->diretorio('legado.awcode.test')->assertNotFound();
        $this->getJson('https://legado.awcode.test/api/barbearia')->assertOk()->assertJsonPath('nome', 'Barbearia Legado');
        $this->assertStringNotContainsString('navalha:host-context', $this->get('https://legado.awcode.test/')->getContent());
    }

    public function test_host_da_rede_nao_ganha_contexto_de_tenant_nem_acesso_as_apis_protegidas(): void
    {
        foreach (['/api/barbearia', '/api/servicos', '/api/auth/me', '/api/rede/unidades', '/api/rede/consolidado', '/api/rede/vinculo', '/api/billing'] as $rota) {
            $this->assertSame(404, $this->getJson('https://cortefino.awcode.test'.$rota)->status(), $rota);
            $this->assertFalse(app(CurrentTenant::class)->check(), $rota);
        }
        $this->postJson('https://cortefino.awcode.test/api/auth/login', ['email' => 'a@b.c', 'password' => 'x'])->assertNotFound();
        // A plataforma só responde no host dela (o gate de host vale em produção).
        $this->app['env'] = 'production';
        $this->getJson('https://cortefino.awcode.test/api/platform/tenants')->assertNotFound();
        $this->app['env'] = 'testing';
        // Os antigos continuam: a unidade responde no próprio subdomínio.
        $this->getJson('https://centro.awcode.test/api/barbearia')->assertOk()->assertJsonPath('nome', 'Corte Fino Centro');
    }

    // -- HTML, SEO e PWA ----------------------------------------------------------

    public function test_index_html_da_rede_e_404_com_marcador_mesmo_com_query_de_precache(): void
    {
        foreach (['/index.html', '/index.html?__WB_REVISION__=build&raw=1', '/./index.html', '//index.html', '/%69ndex.html'] as $caminho) {
            $r = $this->get('https://cortefino.awcode.test'.$caminho, ['X-Forwarded-Host' => 'centro.awcode.test']);
            $r->assertNotFound()->assertHeader('Cache-Control', 'no-cache, private')->assertHeader('Vary', 'Host')
                ->assertHeader('X-Robots-Tag', 'noindex, follow');
            $this->assertSame(1, substr_count($r->getContent(), self::MARCADOR));
            $this->assertStringNotContainsString('rel="manifest"', $r->getContent());
            $this->assertEmpty($r->headers->getCookies());
            $this->assertFalse(app(CurrentTenant::class)->check());
        }

        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $html = $this->get('https://cortefino.awcode.test/index.html')->assertNotFound()->getContent();
        $this->assertSame(1, substr_count($html, self::MARCADOR));
        $this->assertStringNotContainsString('Corte Fino Centro', $html);
    }

    public function test_index_html_dos_demais_hosts_preserva_shell_neutro_do_precache_sem_seo_ou_sessao(): void
    {
        $shell = (string) file_get_contents($this->indice);
        foreach (['awcode.test', 'www.awcode.test', 'app.awcode.test', 'centro.awcode.test', 'desconhecida.awcode.test', 'x.cortefino.awcode.test', 'cortefino.outrodominio.test', 'localhost'] as $host) {
            $r = $this->get('https://'.$host.'/index.html?__WB_REVISION__=build&rede=cortefino', [
                'X-Forwarded-Host' => 'cortefino.awcode.test',
                'Authorization' => 'Bearer token-ficticio',
                'Cookie' => 'laravel_session=ficticia',
            ]);
            $r->assertOk()->assertHeader('Content-Type', 'text/html; charset=UTF-8')
                ->assertHeader('Cache-Control', 'no-cache, private')->assertHeader('Vary', 'Host');
            $this->assertSame($shell, $r->getContent(), $host);
            $this->assertEmpty($r->headers->getCookies());
            $this->assertFalse(app(CurrentTenant::class)->check());
        }
        // HEAD também pode revalidar o shell, sem sessão ou redirecionamento.
        $this->head('https://centro.awcode.test/index.html')->assertOk()->assertHeaderMissing('Location');
        $this->head('https://cortefino.awcode.test/index.html')->assertNotFound();

        unlink($this->indice);
        $this->get('https://centro.awcode.test/index.html')->assertNotFound();
    }

    public function test_raiz_da_rede_tem_marcador_titulo_canonica_json_ld_e_conteudo(): void
    {
        $this->unidade('obra', 'Corte Fino Obra');
        $r = $this->get('https://cortefino.awcode.test/');

        $r->assertOk()->assertHeader('Vary', 'Host')->assertHeaderMissing('X-Robots-Tag');
        $this->assertEmpty($r->headers->getCookies());
        $html = $r->getContent();
        $this->assertSame(1, substr_count($html, 'navalha:host-context'));
        $this->assertStringContainsString(self::MARCADOR, $html);
        $this->assertStringContainsString('<title>Rede Corte Fino – Unidades</title>', $html);
        $this->assertStringContainsString('<link rel="canonical" href="https://cortefino.awcode.test/" />', $html);
        $this->assertStringContainsString('<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />', $html);
        $this->assertStringContainsString('<a href="https://centro.awcode.test/">Corte Fino Centro</a>', $html);
        $this->assertStringContainsString('Corte Fino Obra — Em breve', $html);
        $this->assertStringNotContainsString('https://obra.awcode.test', $html);

        [$org, $lista] = $this->jsonLd($r);
        $this->assertSame(['@context' => 'https://schema.org', '@type' => 'Organization', '@id' => 'https://cortefino.awcode.test/#rede', 'name' => 'Rede Corte Fino', 'url' => 'https://cortefino.awcode.test/'], $org);
        $this->assertSame('ItemList', $lista['@type']);
        $this->assertSame(['https://centro.awcode.test/', 'https://savassi.awcode.test/'], array_column(array_column($lista['itemListElement'], 'item'), 'url'));
        $this->assertSame([1, 2], array_column($lista['itemListElement'], 'position'));
    }

    public function test_nome_da_rede_e_das_unidades_sai_escapado_no_html_e_no_json_ld(): void
    {
        $this->rede->update(['nome' => 'Rede </script><script>alert(1)</script> & "Cia"']);
        $this->centro->update(['nome' => '<img src=x onerror=alert(1)>']);

        $html = $this->get('https://cortefino.awcode.test/')->assertOk()->getContent();

        $this->assertStringNotContainsString('<script>alert(1)</script>', $html);
        $this->assertStringNotContainsString('<img src=x', $html);
        $this->assertStringContainsString('&lt;img src=x onerror=alert(1)&gt;', $html);
        $this->assertStringContainsString('</script>', $html);
        $this->assertSame(1, substr_count($html, 'navalha:host-context'));
    }

    public function test_caminhos_fora_da_raiz_e_rede_desativada_dao_404_noindex_com_marcador(): void
    {
        foreach (['/agendar', '/termos-de-uso', '/admin', '/platform', '/entrar', '/servicos', '/qualquer'] as $caminho) {
            $r = $this->get('https://cortefino.awcode.test'.$caminho);
            $r->assertNotFound()->assertHeader('X-Robots-Tag', 'noindex, follow');
            $this->assertStringContainsString(self::MARCADOR, $r->getContent(), $caminho);
            $this->assertStringContainsString('<title>Página não encontrada | Rede Corte Fino</title>', $r->getContent());
            $this->assertStringNotContainsString('canonical', $r->getContent());
        }

        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $r = $this->get('https://cortefino.awcode.test/');
        $r->assertNotFound()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $html = $r->getContent();
        $this->assertStringContainsString(self::MARCADOR, $html);
        $this->assertStringContainsString('<title>Rede indisponível</title>', $html);
        foreach (['Rede Corte Fino', 'Corte Fino Centro', 'centro.awcode.test', 'ld+json'] as $dado) {
            $this->assertStringNotContainsString($dado, $html);
        }
    }

    public function test_marcador_so_aparece_no_host_da_rede_e_resto_no_build_e_descartado(): void
    {
        file_put_contents($this->indice, str_replace('</head>', '<meta name="navalha:host-context" content="network" /></head>', (string) file_get_contents($this->indice)));

        foreach (['https://awcode.test/', 'https://app.awcode.test/platform', 'https://centro.awcode.test/', 'https://desconhecida.awcode.test/'] as $url) {
            $this->assertStringNotContainsString('navalha:host-context', $this->get($url)->getContent(), $url);
        }
        $this->assertSame(1, substr_count($this->get('https://cortefino.awcode.test/')->getContent(), 'navalha:host-context'));
    }

    public function test_sem_unidade_disponivel_ou_sem_indexacao_a_raiz_fica_noindex_e_o_sitemap_vazio(): void
    {
        $this->assertStringContainsString('<loc>https://cortefino.awcode.test/</loc>', $this->get('https://cortefino.awcode.test/sitemap.xml')->assertOk()->getContent());

        config()->set('seo.indexar', false);
        $r = $this->get('https://cortefino.awcode.test/');
        $r->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->assertStringContainsString(self::MARCADOR, $r->getContent());
        $this->assertStringNotContainsString('<loc>', $this->get('https://cortefino.awcode.test/sitemap.xml')->assertOk()->getContent());

        config()->set('seo.indexar', true);
        $this->centro->update(['status' => TenantStatus::Suspended]);
        $this->savassi->update(['status' => TenantStatus::Suspended]);
        $this->get('https://cortefino.awcode.test/')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->assertStringNotContainsString('<loc>', $this->get('https://cortefino.awcode.test/sitemap.xml')->assertOk()->getContent());
    }

    public function test_robots_e_sitemap_do_host_da_rede(): void
    {
        $robots = $this->get('https://cortefino.awcode.test/robots.txt')->assertOk()->getContent();
        $this->assertStringContainsString("Allow: /\nDisallow: /api/\n\nSitemap: https://cortefino.awcode.test/sitemap.xml\n", $robots);
        $this->assertStringNotContainsString('Disallow: /admin', $robots);

        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->assertStringNotContainsString('Sitemap:', $this->get('https://cortefino.awcode.test/robots.txt')->assertOk()->getContent());
        $this->get('https://cortefino.awcode.test/sitemap.xml')->assertNotFound();
        $this->get('https://cortefino.awcode.test/llms.txt')->assertNotFound();
    }

    public function test_host_da_rede_nao_tem_manifesto_e_os_demais_hosts_continuam_iguais(): void
    {
        $this->getJson('https://cortefino.awcode.test/manifest.webmanifest')->assertNotFound()->assertHeader('Cache-Control', 'no-store, private');
        $this->rede->update(['status' => Organization::STATUS_DISABLED]);
        $this->getJson('https://cortefino.awcode.test/manifest.webmanifest')->assertNotFound();

        $this->get('https://centro.awcode.test/manifest.webmanifest')->assertOk()->assertJsonPath('name', 'Corte Fino Centro');
        $this->get('https://app.awcode.test/manifest.webmanifest')->assertOk();
        $this->get('https://awcode.test/manifest.webmanifest')->assertNotFound();
    }
}

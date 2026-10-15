<?php

namespace Tests\Feature;

use App\Models\Barbeiro;
use App\Models\SaasPlan;
use App\Models\Servico;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Expediente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SEO por Host: o HTML inicial do SPA (título, canônica, robots, JSON-LD e
 * conteúdo), robots.txt, sitemap.xml e llms.txt para o site institucional, o
 * painel da plataforma e o site de cada barbearia.
 */
class SeoTest extends TestCase
{
    use RefreshDatabase;

    private string $indice;

    private Tenant $barbearia;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('tenant.domain', 'awcode.test');
        config()->set('tenant.platform_host', 'app.awcode.test');
        config()->set('tenant.https', true);

        // index.html como o do build do Vite.
        $this->indice = tempnam(sys_get_temp_dir(), 'spa');
        file_put_contents($this->indice, "<!doctype html>\n<html lang=\"pt-BR\">\n  <head>\n    <meta charset=\"UTF-8\" />\n    <title>Navalha</title>\n    <script type=\"module\" src=\"/assets/index.js\"></script>\n  </head>\n  <body>\n    <div id=\"root\"></div>\n  </body>\n</html>\n");
        config()->set('seo.spa_index', $this->indice);

        SaasPlan::create([
            'nome' => 'Start', 'preco' => 149.9, 'billing_interval' => 'monthly', 'trial_days' => 7,
            'allow_online_payments' => false, 'allow_custom_whatsapp' => false, 'features' => ['agenda', 'clientes'], 'ativo' => true,
        ]);
        SaasPlan::create([
            'nome' => 'Premium', 'preco' => 0, 'price_on_request' => true, 'billing_interval' => 'monthly', 'trial_days' => 0,
            'allow_online_payments' => true, 'allow_custom_whatsapp' => true, 'features' => ['agenda'], 'ativo' => true,
        ]);

        $this->barbearia = $this->criarTenant('t-corte', 'corte', [
            'nome' => 'Barbearia Corte Fino',
            'whatsapp' => '(31) 99866-3666',
            'cep' => '30140071', 'logradouro' => 'Rua da Bahia', 'numero' => '100', 'bairro' => 'Centro',
            'cidade' => 'Belo Horizonte', 'uf' => 'MG', 'endereco' => 'Rua da Bahia, 100 - Centro, Belo Horizonte - MG, 30140-071',
            'horarios' => Expediente::horariosPadrao(),
        ]);
        app(CurrentTenant::class)->run($this->barbearia, function () {
            Servico::create(['nome' => 'Corte', 'duracao_min' => 45, 'preco' => 50, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
            Servico::create(['nome' => 'Barba', 'duracao_min' => 30, 'preco' => 35, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
            Barbeiro::create([
                'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#C9A227', 'especialidades' => 'Corte', 'horario' => 'Ter–Sáb',
                'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
            ]);
        });
    }

    protected function tearDown(): void
    {
        @unlink($this->indice);
        parent::tearDown();
    }

    private function pagina(string $url): TestResponse
    {
        return $this->get($url);
    }

    /** @return list<array<string, mixed>> */
    private function jsonLd(TestResponse $r): array
    {
        preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', $r->getContent(), $m);

        return array_map(fn ($j) => json_decode($j, true, flags: JSON_THROW_ON_ERROR), $m[1]);
    }

    // -- Site institucional ------------------------------------------------------

    public function test_landing_tem_titulo_canonica_dados_estruturados_e_conteudo_sem_criar_sessao(): void
    {
        $r = $this->pagina('https://awcode.test/');

        $r->assertOk()->assertHeader('Vary', 'Host')->assertHeaderMissing('X-Robots-Tag');
        $r->assertCookieMissing('XSRF-TOKEN');
        $this->assertEmpty($r->headers->getCookies());
        $html = $r->getContent();
        $this->assertStringContainsString('<title>Navalha: sistema para barbearia com agenda online | AW Code</title>', $html);
        $this->assertStringContainsString('<link rel="canonical" href="https://awcode.test/" />', $html);
        $this->assertStringContainsString('<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />', $html);
        $this->assertStringContainsString('<meta property="og:image" content="https://awcode.test/pwa-512x512.png?v=navalha-grade-2" />', $html);
        $this->assertStringContainsString('<meta name="twitter:image" content="https://awcode.test/pwa-512x512.png?v=navalha-grade-2" />', $html);
        // Conteúdo essencial no HTML, para quem não roda JavaScript.
        $this->assertStringContainsString('<h1>A tecnologia que coloca sua barbearia no controle.</h1>', $html);
        $this->assertStringContainsString('<h3>Como meus clientes agendam?</h3>', $html);
        $this->assertStringContainsString('R$ 149,90/mês', $html);
        $this->assertStringContainsString('<script type="module" src="/assets/index.js"></script>', $html);

        $grafo = collect($this->jsonLd($r)[0]['@graph'])->keyBy('@type');
        $this->assertSame(['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage'], $grafo->keys()->all());
        $this->assertSame('AW Code', $grafo['Organization']['name']);
        $this->assertSame('Navalha', $grafo['SoftwareApplication']['name']);
        // Só o plano com preço vira oferta; o "sob consulta" não.
        $this->assertSame([['@type' => 'Offer', 'name' => 'Plano Start', 'price' => '149.90', 'priceCurrency' => 'BRL', 'category' => 'subscription', 'url' => 'https://awcode.test/#planos']], $grafo['SoftwareApplication']['offers']);
        $this->assertCount(8, $grafo['FAQPage']['mainEntity']);
    }

    public function test_www_redireciona_para_o_dominio_base(): void
    {
        $this->get('https://www.awcode.test/termos-de-uso?x=1')->assertStatus(301)->assertRedirect('https://awcode.test/termos-de-uso?x=1');
    }

    public function test_paginas_legais_sao_indexaveis_e_rotas_da_barbearia_no_institucional_dao_404(): void
    {
        $legal = $this->pagina('https://awcode.test/termos-de-uso');
        $legal->assertOk();
        $this->assertStringContainsString('<title>Termos de uso | Navalha</title>', $legal->getContent());
        $this->assertStringContainsString('<link rel="canonical" href="https://awcode.test/termos-de-uso" />', $legal->getContent());

        $this->pagina('https://awcode.test/servicos')->assertNotFound()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->pagina('https://awcode.test/qualquer-coisa')->assertNotFound();
        $cadastro = $this->pagina('https://awcode.test/cadastrar-barbearia')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->assertStringContainsString('<meta name="robots" content="noindex, follow" />', $cadastro->getContent());
    }

    // -- Site da barbearia -------------------------------------------------------

    public function test_vitrine_da_barbearia_tem_negocio_local_com_endereco_horario_e_servicos(): void
    {
        $r = $this->pagina('https://corte.awcode.test/');

        $r->assertOk();
        $html = $r->getContent();
        $this->assertStringContainsString('<title>Barbearia Corte Fino em Centro, Belo Horizonte | Agende online</title>', $html);
        $this->assertStringContainsString('<meta name="description" content="Barbearia Corte Fino em Centro, Belo Horizonte: agende online. Corte e Barba, a partir de R$ 35,00. Escolha o profissional e o horário pelo celular." />', $html);
        $this->assertStringContainsString('<link rel="canonical" href="https://corte.awcode.test/" />', $html);
        $this->assertStringContainsString('<h1>Barbearia Corte Fino</h1>', $html);
        $this->assertStringContainsString('Corte — R$ 50,00 · 45 min', $html);
        $this->assertStringContainsString('Ter: 08:00 às 20:00', $html);

        $negocio = $this->jsonLd($r)[0];
        $this->assertSame('HairSalon', $negocio['@type']);
        $this->assertSame('+5531998663666', $negocio['telephone']);
        $this->assertSame(['@type' => 'PostalAddress', 'streetAddress' => 'Rua da Bahia, 100', 'addressLocality' => 'Belo Horizonte', 'addressRegion' => 'MG', 'postalCode' => '30140-071', 'addressCountry' => 'BR'], $negocio['address']);
        $this->assertCount(5, $negocio['openingHoursSpecification']);
        $this->assertSame(['@type' => 'Service', 'name' => 'Corte', 'duration' => 'PT45M'], $negocio['hasOfferCatalog']['itemListElement'][0]['itemOffered']);
        $this->assertSame('R$ 35,00 – R$ 50,00', $negocio['priceRange']);
        $this->assertArrayNotHasKey('aggregateRating', $negocio);
    }

    public function test_servicos_tem_trilha_e_planos_sem_venda_aberta_nao_e_indexado(): void
    {
        $servicos = $this->pagina('https://corte.awcode.test/servicos')->assertOk();
        $this->assertStringContainsString('<title>Serviços e preços | Barbearia Corte Fino</title>', $servicos->getContent());
        $trilha = $this->jsonLd($servicos)[1];
        $this->assertSame('BreadcrumbList', $trilha['@type']);
        $this->assertSame('https://corte.awcode.test/servicos', $trilha['itemListElement'][1]['item']);

        // Sem pagamento online, a barbearia não vende planos: a página não vai para a busca.
        $this->pagina('https://corte.awcode.test/planos')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
    }

    public function test_paginas_privadas_da_barbearia_nao_sao_indexadas_e_desconhecidas_dao_404(): void
    {
        foreach (['/login', '/conta', '/agendar', '/admin', '/admin/agenda', '/assinar/plano-1'] as $caminho) {
            $r = $this->pagina('https://corte.awcode.test'.$caminho);
            $r->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
            $this->assertStringNotContainsString('application/ld+json', $r->getContent());
        }
        $this->pagina('https://corte.awcode.test/nao-existe')->assertNotFound()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->pagina('https://corte.awcode.test/platform')->assertNotFound();
        // A política é a mesma para todas as barbearias: canônica no site institucional.
        $legal = $this->pagina('https://corte.awcode.test/politica-de-privacidade')->assertOk();
        $this->assertStringContainsString('<link rel="canonical" href="https://awcode.test/politica-de-privacidade" />', $legal->getContent());
    }

    public function test_barbearia_em_preparacao_nao_vai_para_a_busca(): void
    {
        $this->criarTenant('t-nova', 'nova', ['nome' => 'Nova', 'horarios' => Expediente::horariosFechados()]);

        $this->pagina('https://nova.awcode.test/')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->get('https://nova.awcode.test/sitemap.xml')->assertOk()->assertDontSee('<url>', false);
    }

    public function test_barbearia_inexistente_responde_404(): void
    {
        $this->pagina('https://sumiu.awcode.test/')->assertNotFound()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->get('https://sumiu.awcode.test/sitemap.xml')->assertNotFound();
    }

    public function test_nome_da_barbearia_e_escapado_no_html_e_no_json_ld(): void
    {
        $this->barbearia->update(['nome' => 'Corte</script><script>alert(1)</script> & Cia']);

        $html = $this->pagina('https://corte.awcode.test/')->assertOk()->getContent();

        $this->assertStringNotContainsString('<script>alert(1)</script>', $html);
        $this->assertStringContainsString('Corte&lt;/script&gt;', $html);
        // No JSON-LD o "<" vira <: o nome não fecha a tag <script>.
        $this->assertStringContainsString(trim(json_encode('Corte</script>', JSON_HEX_TAG | JSON_UNESCAPED_SLASHES), '"'), $html);
    }

    public function test_ambiente_de_teste_pode_desligar_a_indexacao(): void
    {
        config()->set('seo.indexar', false);

        $r = $this->pagina('https://awcode.test/')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->assertStringContainsString('<meta name="robots" content="noindex, follow" />', $r->getContent());
        $this->get('https://awcode.test/sitemap.xml')->assertOk()->assertDontSee('<url>', false);
    }

    // -- Painel da plataforma ------------------------------------------------------

    public function test_painel_da_plataforma_nunca_e_indexado(): void
    {
        $this->pagina('https://app.awcode.test/platform/login')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->pagina('https://app.awcode.test/cadastrar-barbearia')->assertOk()->assertHeader('X-Robots-Tag', 'noindex, follow');
        $this->get('https://app.awcode.test/sitemap.xml')->assertNotFound();
    }

    // -- robots.txt, sitemap.xml e llms.txt -----------------------------------------

    public function test_robots_libera_as_paginas_publicas_e_aponta_o_sitemap(): void
    {
        $institucional = $this->get('https://www.awcode.test/robots.txt')->assertOk()->assertHeader('Content-Type', 'text/plain; charset=UTF-8')->getContent();
        $this->assertStringContainsString("User-agent: *\nAllow: /\n", $institucional);
        $this->assertStringContainsString('Disallow: /admin', $institucional);
        $this->assertStringContainsString('Sitemap: https://awcode.test/sitemap.xml', $institucional);

        $barbearia = $this->get('https://corte.awcode.test/robots.txt')->getContent();
        $this->assertStringContainsString('Sitemap: https://corte.awcode.test/sitemap.xml', $barbearia);
        $this->assertStringNotContainsString('Disallow: /servicos', $barbearia);

        $plataforma = $this->get('https://app.awcode.test/robots.txt')->getContent();
        $this->assertStringContainsString('Disallow: /platform', $plataforma);
        $this->assertStringNotContainsString('Sitemap:', $plataforma);
    }

    public function test_sitemaps_so_tem_as_paginas_canonicas_indexaveis(): void
    {
        $institucional = simplexml_load_string($this->get('https://awcode.test/sitemap.xml')->assertOk()->getContent());
        $this->assertSame(
            ['https://awcode.test/', 'https://awcode.test/termos-de-uso', 'https://awcode.test/politica-de-privacidade', 'https://awcode.test/exclusao-de-dados'],
            array_map('strval', $institucional->xpath('//*[local-name()="loc"]')),
        );

        $r = $this->get('https://corte.awcode.test/sitemap.xml')->assertOk()->assertHeader('Content-Type', 'application/xml; charset=UTF-8');
        $xml = simplexml_load_string($r->getContent());
        $this->assertSame(['https://corte.awcode.test/', 'https://corte.awcode.test/servicos'], array_map('strval', $xml->xpath('//*[local-name()="loc"]')));
        // Data real de mudança: a do serviço alterado por último.
        $this->assertCount(1, $xml->xpath('//*[local-name()="lastmod"]'));
    }

    public function test_llms_txt_so_no_site_institucional(): void
    {
        $md = $this->get('https://awcode.test/llms.txt')->assertOk()->assertHeader('Content-Type', 'text/markdown; charset=UTF-8')->getContent();
        $this->assertStringStartsWith("# Navalha\n", $md);
        $this->assertStringContainsString('- **Start:** R$ 149,90/mês, 7 dias de teste grátis', $md);
        $this->assertStringContainsString('### Como recebo os pagamentos online?', $md);

        $this->get('https://corte.awcode.test/llms.txt')->assertNotFound();
    }

    public function test_api_e_arquivos_internos_continuam_sem_spa(): void
    {
        $this->get('https://corte.awcode.test/api/nao-existe')->assertNotFound()->assertHeader('Content-Type', 'application/json');
        $this->get('https://corte.awcode.test/.env')->assertNotFound();
        $this->assertStringNotContainsString('<div id="root">', (string) $this->get('https://corte.awcode.test/.env')->getContent());
    }
}

<?php

namespace App\Http\Controllers;

use App\Models\Organization;
use App\Support\Auth\LoginRede;
use App\Support\Rede\SiteDaRede;
use App\Support\Seo\ConteudoDaLanding;
use App\Support\Seo\HtmlComSeo;
use App\Support\Seo\SeoDaPagina;
use App\Support\Seo\TextosDaBarbearia;
use App\Support\Tenant\HostContext;
use App\Support\Tenant\TenantHostResolver;
use App\Support\TenantUrlGenerator;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Entrega do SPA com o SEO de cada página, e os arquivos de rastreamento por
 * Host (robots.txt, sitemap.xml e llms.txt). Fora do grupo web: sem sessão nem
 * cookies (a SPA usa token Bearer), então nenhuma visita grava sessão no banco.
 */
class SeoController extends Controller
{
    /** Caminhos de quem já está logado: não há o que rastrear neles. */
    private const PRIVADOS = ['/api/', '/admin', '/platform', '/conta', '/agendamentos', '/agendar', '/assinar', '/cadastro/processando'];

    public function __construct(
        private readonly TenantHostResolver $hosts,
        private readonly SeoDaPagina $seo,
        private readonly SiteDaRede $redes,
    ) {}

    /** Shell neutro do precache; no host de rede, /index.html é uma rota 404. */
    public function shell(Request $request)
    {
        if ($this->redes->organizacaoDoHost($request->getHost()) !== null) {
            return $this->spa($request);
        }

        $spa = config('seo.spa_index') ?? public_path('index.html');
        abort_unless(is_file($spa), 404);

        return response((string) file_get_contents($spa), 200, [
            'Content-Type' => 'text/html; charset=UTF-8',
            'Cache-Control' => 'no-cache',
            'Vary' => 'Host',
        ]);
    }

    public function spa(Request $request)
    {
        // /api/* nunca vira SPA: 404 JSON (o exceptions->shouldRenderJsonWhen cuida).
        if ($request->is('api/*')) {
            abort(404);
        }

        if ($request->is('admin/rede/*')) {
            // Exact dynamic documents only. Network/apex/platform hosts cannot
            // bootstrap a tenant login, and aliases never fall into an SW shell.
            abort_unless(in_array($request->getPathInfo(), [
                '/admin/rede/iniciar.html', '/admin/rede/autorizar.html', '/admin/rede/retorno.html',
            ], true), 404);
            abort_unless($this->redes->organizacaoDoHost($request->getHost()) === null
                && $this->hosts->context($request->getHost()) === HostContext::Tenant, 404);
            $resolution = $this->hosts->resolve($request->getHost());
            abort_unless($resolution->tenant !== null, 404);
            abort_unless($request->getSchemeAndHttpHost() === app(LoginRede::class)->origin($resolution->tenant), 404);
            $spa = config('seo.spa_index') ?? public_path('index.html');
            abort_unless(is_file($spa), 404);

            return response((string) file_get_contents($spa), 200, [
                'Content-Type' => 'text/html; charset=UTF-8', 'Cache-Control' => 'no-store, private',
                'X-Robots-Tag' => 'noindex, nofollow', 'Referrer-Policy' => 'no-referrer', 'Vary' => 'Host',
            ]);
        }

        // Não transforme probes de arquivos internos em uma resposta 200 do SPA.
        // Além de evitar falso positivo em scanners, reduz fingerprinting.
        if ($request->is('.env', '.env.*', '.git/*', 'composer.*', 'artisan', 'storage/*', 'vendor/*', 'server-status')) {
            abort(404);
        }

        // www.<domínio> → <domínio>: um endereço só para o site institucional.
        if (str_starts_with(strtolower($request->getHost()), 'www.') && $this->hosts->context($request->getHost()) === HostContext::Corporate) {
            $destino = SeoDaPagina::urlInstitucional($request->path() === '/' ? '' : $request->path());
            $query = $request->getQueryString();

            return redirect()->away($destino.($query ? '?'.$query : ''), 301);
        }

        $spa = config('seo.spa_index') ?? public_path('index.html');

        // Sem build do SPA (dev/testes, onde o front roda no Vite) → 404 normal.
        abort_unless(is_file($spa), 404);

        $pagina = $this->seo->para($request);
        if (! config('seo.indexar')) {
            $pagina = $pagina->semIndexacao();
        }
        $html = HtmlComSeo::aplicar((string) file_get_contents($spa), $pagina);

        $cabecalhos = [
            'Content-Type' => 'text/html; charset=UTF-8',
            // O shell sempre revalida: depois de um deploy o navegador pega o
            // index.html novo (que aponta para os assets novos).
            'Cache-Control' => 'no-cache',
            'Vary' => 'Host',
        ];
        if (! $pagina->indexavel) {
            $cabecalhos['X-Robots-Tag'] = 'noindex, follow';
        }

        return response($html, $pagina->status, $cabecalhos);
    }

    public function robots(Request $request): Response
    {
        $base = $request->getSchemeAndHttpHost();
        $linhas = [
            '# Navalha - '.$request->getHost(),
            '# Buscadores e rastreadores de busca com IA (Googlebot, Bingbot, OAI-SearchBot,',
            '# PerplexityBot e outros) podem ler as paginas publicas. Login, conta e painel',
            '# nao sao indexados (noindex); aqui so se poupa o rastreamento.',
            'User-agent: *',
        ];

        $rede = $this->redes->organizacaoDoHost($request->getHost());
        if ($rede !== null) {
            // Site da rede: só a raiz existe; sem sitemap enquanto desativada.
            $linhas[] = 'Allow: /';
            $linhas[] = 'Disallow: /api/';
            if ($rede->ativa()) {
                $linhas[] = '';
                $linhas[] = 'Sitemap: '.$this->redes->url($rede).'sitemap.xml';
            }
        } elseif ($this->hosts->context($request->getHost()) === HostContext::Platform) {
            // Painel da plataforma: nada para indexar (todas as páginas são noindex).
            $linhas[] = 'Disallow: /api/';
            $linhas[] = 'Disallow: /platform';
        } else {
            $linhas[] = 'Allow: /';
            foreach (self::PRIVADOS as $caminho) {
                $linhas[] = 'Disallow: '.$caminho;
            }
            $linhas[] = '';
            $linhas[] = 'Sitemap: '.$this->baseCanonica($request).'/sitemap.xml';
        }

        return response(implode("\n", $linhas)."\n", 200, [
            'Content-Type' => 'text/plain; charset=UTF-8',
            'Cache-Control' => 'public, max-age=3600',
            'Vary' => 'Host',
        ]);
    }

    public function sitemap(Request $request): Response
    {
        $rede = $this->redes->organizacaoDoHost($request->getHost());
        $urls = $rede !== null ? $this->urlsDaRede($rede) : match ($this->hosts->context($request->getHost())) {
            HostContext::Corporate => array_map(fn ($c) => ['loc' => SeoDaPagina::urlInstitucional($c)], ['', ...array_keys(SeoDaPagina::LEGAIS)]),
            HostContext::Platform => null,
            HostContext::Tenant => $this->urlsDaBarbearia($request),
        };
        abort_if($urls === null, 404);
        // Sem indexação (ambiente de teste): sitemap vazio, sem conflito com o noindex.
        if (! config('seo.indexar')) {
            $urls = [];
        }

        $xml = '<?xml version="1.0" encoding="UTF-8"?>'."\n".'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'."\n";
        foreach ($urls as $url) {
            $xml .= '  <url><loc>'.htmlspecialchars($url['loc'], ENT_XML1).'</loc>'
                .(isset($url['lastmod']) ? '<lastmod>'.$url['lastmod'].'</lastmod>' : '')
                ."</url>\n";
        }
        $xml .= "</urlset>\n";

        return response($xml, 200, [
            'Content-Type' => 'application/xml; charset=UTF-8',
            'Cache-Control' => 'public, max-age=3600',
            'Vary' => 'Host',
        ]);
    }

    /**
     * llms.txt (proposta experimental, llmstxt.org): resumo em Markdown do
     * produto para ferramentas de IA. Só no site institucional.
     */
    public function llms(Request $request): Response
    {
        abort_unless($this->hosts->context($request->getHost()) === HostContext::Corporate, 404);

        $l = ConteudoDaLanding::dados();
        $url = SeoDaPagina::urlInstitucional();
        $md = ["# {$l['produto']}", '', "> {$l['descricao']}", '',
            "{$l['produto']} é o sistema de gestão para barbearias da {$l['empresa']}. {$l['apoio']}", '', '## Recursos', ''];
        foreach ($l['recursos'] as $r) {
            $md[] = "- **{$r['titulo']}:** {$r['texto']}";
        }
        $md = [...$md, '', '## Como funciona', ''];
        foreach ($l['passos'] as $i => $p) {
            $md[] = ($i + 1).". **{$p['titulo']}:** {$p['texto']}";
        }
        $planos = $this->seo->planosDaPlataforma();
        if ($planos !== []) {
            $md = [...$md, '', '## Planos', ''];
            foreach ($planos as $p) {
                $preco = $p['sobConsulta'] ? 'sob consulta' : TextosDaBarbearia::reais($p['preco']).($p['intervalo'] === 'yearly' ? '/ano' : '/mês');
                $teste = $p['testeDias'] > 0 ? ", {$p['testeDias']} dias de teste grátis" : '';
                $md[] = "- **{$p['nome']}:** {$preco}{$teste}".($p['recursos'] !== [] ? '. Inclui: '.implode('; ', $p['recursos']).'.' : '');
            }
        }
        $md = [...$md, '', '## Perguntas frequentes', ''];
        foreach ($l['perguntas'] as $q) {
            $md[] = "### {$q['pergunta']}";
            $md[] = '';
            $md[] = $q['resposta'];
            $md[] = '';
        }
        $md = [...$md, '## Links', '',
            "- [Site do {$l['produto']}]({$url})",
            '- [Cadastrar uma barbearia]('.app(TenantUrlGenerator::class)->platform('/cadastrar-barbearia').')',
            '- [Termos de uso]('.SeoDaPagina::urlInstitucional('termos-de-uso').')',
            '- [Política de privacidade]('.SeoDaPagina::urlInstitucional('politica-de-privacidade').')',
            '- Contato: '.config('seo.contato_email'),
        ];

        return response(implode("\n", $md)."\n", 200, [
            'Content-Type' => 'text/markdown; charset=UTF-8',
            'Cache-Control' => 'public, max-age=3600',
        ]);
    }

    /** Origem canônica do Host (www vira o domínio-base). */
    private function baseCanonica(Request $request): string
    {
        return $this->hosts->context($request->getHost()) === HostContext::Corporate
            ? rtrim(SeoDaPagina::urlInstitucional(), '/')
            : $request->getSchemeAndHttpHost();
    }

    /** @return list<array{loc: string}>|null */
    private function urlsDaRede(Organization $rede): ?array
    {
        if (! $rede->ativa()) {
            return null;
        }
        $temDisponivel = collect($this->redes->unidades($rede))->contains('situacao', SiteDaRede::DISPONIVEL);

        // Sem unidade disponível a raiz é noindex: ainda nada para indexar.
        return $temDisponivel ? [['loc' => $this->redes->url($rede)]] : [];
    }

    /** @return list<array{loc: string, lastmod?: string}>|null */
    private function urlsDaBarbearia(Request $request): ?array
    {
        $resolucao = $this->hosts->resolve($request->getHost());
        if (! $resolucao->ok()) {
            return null;
        }
        $d = $this->seo->dadosDaBarbearia($resolucao->tenant);
        if (! $d['pronto']) {
            return []; // em preparação: ainda nada para indexar
        }

        $base = $request->getSchemeAndHttpHost();
        $urls = [['loc' => $base.'/'], array_filter(['loc' => $base.'/servicos', 'lastmod' => $d['servicosAtualizadosEm']])];
        if ($d['planos'] !== []) {
            $urls[] = ['loc' => $base.'/planos'];
        }

        return $urls;
    }
}

<?php

namespace App\Support\Seo;

/**
 * Coloca o SEO da página no index.html do build do SPA: título, metatags,
 * canônica, Open Graph, JSON-LD e o conteúdo essencial dentro de #root (que o
 * React troca pela página ao montar).
 */
final class HtmlComSeo
{
    /**
     * Layout simples do HTML inicial; as cores vêm do CSS do app (body). Ele só
     * aparece se o app não montar em 2,5 s (sem JavaScript ou rede muito lenta):
     * quem tem JavaScript vê direto a página do React, sem "piscar" texto cru. O
     * conteúdo é o mesmo que o app mostra.
     */
    private const ESTILO = '<style>@keyframes seo-aparece{to{opacity:1}}'
        .'.seo-pre{opacity:0;animation:seo-aparece .2s 2.5s forwards;box-sizing:border-box;max-width:960px;margin:0 auto;padding:32px 20px 48px;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'
        .'.seo-pre h1{font-size:2rem;line-height:1.2;margin:8px 0 12px}.seo-pre h2{font-size:1.25rem;margin:32px 0 8px}'
        .'.seo-pre h3{font-size:1rem;margin:12px 0 2px}.seo-pre p{margin:0 0 8px}.seo-pre ul,.seo-pre ol{margin:0;padding-left:20px;list-style:disc}'
        .'.seo-pre ol{list-style:decimal}.seo-pre a{color:inherit;text-decoration:underline}'
        .'.seo-pre nav{display:flex;flex-wrap:wrap;gap:8px 20px;margin-bottom:24px}</style>';

    public static function aplicar(string $html, PaginaSeo $p): string
    {
        $e = fn (?string $v) => htmlspecialchars((string) $v, ENT_QUOTES | ENT_HTML5, 'UTF-8');

        $head = ['<meta name="robots" content="'.$e($p->robots()).'" />'];
        if ($p->contextoDoHost !== null) {
            // Contexto decidido pelo servidor a partir do Host real; o SPA não
            // deduz a rede pelo nome, query string nem X-Forwarded-Host.
            $head[] = '<meta name="navalha:host-context" content="'.$e($p->contextoDoHost).'" />';
        }
        if ($p->descricao !== '') {
            $head[] = '<meta name="description" content="'.$e($p->descricao).'" />';
        }
        if ($p->canonica) {
            $head[] = '<link rel="canonical" href="'.$e($p->canonica).'" />';
        }
        if ($p->indexavel) {
            $og = [
                'og:type' => 'website',
                'og:locale' => 'pt_BR',
                'og:site_name' => $p->siteNome,
                'og:title' => $p->titulo,
                'og:description' => $p->descricao,
                'og:url' => $p->canonica,
                'og:image' => $p->imagem,
            ];
            foreach (array_filter($og) as $nome => $valor) {
                $head[] = '<meta property="'.$nome.'" content="'.$e($valor).'" />';
            }
            $head[] = '<meta name="twitter:card" content="summary" />';
            $head[] = '<meta name="twitter:title" content="'.$e($p->titulo).'" />';
            $head[] = '<meta name="twitter:description" content="'.$e($p->descricao).'" />';
            if ($p->imagem) {
                $head[] = '<meta name="twitter:image" content="'.$e($p->imagem).'" />';
            }
        }
        foreach ($p->verificacoes as $nome => $valor) {
            $head[] = '<meta name="'.$e($nome).'" content="'.$e((string) $valor).'" />';
        }
        foreach ($p->jsonLd as $bloco) {
            $head[] = '<script type="application/ld+json">'.DadosEstruturados::json($bloco).'</script>';
        }
        if ($p->conteudo) {
            $head[] = self::ESTILO;
        }

        // O marcador só vem daqui: nenhum resto no index.html do build vale.
        $html = (string) preg_replace('#[ \t]*<meta\b[^>]*\bname\s*=\s*["\']?navalha:host-context\b[^>]*>\s*#i', '', $html);

        $titulo = '<title>'.$e($p->titulo).'</title>';
        $html = preg_match('#<title>.*?</title>#s', $html) === 1
            ? (string) preg_replace_callback('#<title>.*?</title>#s', fn () => $titulo, $html, 1)
            : str_replace('</head>', $titulo.'</head>', $html);
        $html = str_replace('</head>', '    '.implode("\n    ", $head)."\n  </head>", $html);

        if ($p->conteudo) {
            $html = str_replace('<div id="root"></div>', '<div id="root">'.$p->conteudo.'</div>', $html);
        }

        return $html;
    }
}

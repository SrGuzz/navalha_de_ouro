<?php

namespace App\Support\Seo;

/**
 * JSON-LD (schema.org) só com o que é verificável: o que a página mostra e o
 * que a barbearia cadastrou. Nada de avaliações, notas ou preços inventados —
 * as avaliações do próprio site não entram (o Google não aceita autoavaliação
 * de negócio local).
 */
final class DadosEstruturados
{
    /**
     * Landing: a empresa (AW Code), o site, o produto (Navalha) com os planos
     * reais e as perguntas frequentes que aparecem na página.
     *
     * @param  array<string, mixed>  $landing
     * @param  list<array<string, mixed>>  $planos
     * @return list<array<string, mixed>>
     */
    public static function daLanding(array $landing, array $planos, string $url, string $email): array
    {
        $organizacao = ['@id' => $url.'#organizacao'];
        $ofertas = array_values(array_map(fn ($p) => array_filter([
            '@type' => 'Offer',
            'name' => 'Plano '.$p['nome'],
            'price' => number_format((float) $p['preco'], 2, '.', ''),
            'priceCurrency' => 'BRL',
            'category' => 'subscription',
            'url' => $url.'#planos',
        ]), array_filter($planos, fn ($p) => ! $p['sobConsulta'] && $p['preco'] !== null)));

        return [
            [
                '@context' => 'https://schema.org',
                '@graph' => [
                    [
                        '@type' => 'Organization',
                        ...$organizacao,
                        'name' => $landing['empresa'],
                        'url' => $url,
                        'email' => $email,
                        'contactPoint' => [
                            '@type' => 'ContactPoint',
                            'contactType' => 'customer support',
                            'email' => $email,
                            'availableLanguage' => 'pt-BR',
                        ],
                    ],
                    [
                        '@type' => 'WebSite',
                        '@id' => $url.'#site',
                        'name' => $landing['produto'],
                        'url' => $url,
                        'inLanguage' => 'pt-BR',
                        'publisher' => $organizacao,
                    ],
                    array_filter([
                        '@type' => 'SoftwareApplication',
                        '@id' => $url.'#produto',
                        'name' => $landing['produto'],
                        'description' => $landing['descricao'],
                        'url' => $url,
                        'applicationCategory' => 'BusinessApplication',
                        'applicationSubCategory' => 'Sistema de gestão para barbearias',
                        'operatingSystem' => 'Web',
                        'inLanguage' => 'pt-BR',
                        'featureList' => array_column($landing['recursos'], 'titulo'),
                        'publisher' => $organizacao,
                        'offers' => $ofertas ?: null,
                    ]),
                    [
                        '@type' => 'FAQPage',
                        '@id' => $url.'#perguntas',
                        'mainEntity' => array_map(fn ($q) => [
                            '@type' => 'Question',
                            'name' => $q['pergunta'],
                            'acceptedAnswer' => ['@type' => 'Answer', 'text' => $q['resposta']],
                        ], $landing['perguntas']),
                    ],
                ],
            ],
        ];
    }

    /**
     * Site da barbearia: o negócio local (HairSalon, o tipo do schema.org para
     * barbearias e salões) com endereço, horário e serviços cadastrados; nas
     * subpáginas, a trilha (BreadcrumbList).
     *
     * @param  array<string, mixed>  $d
     * @return list<array<string, mixed>>
     */
    public static function daBarbearia(array $d, string $base, string $caminho): array
    {
        $inicio = $base.'/';
        $precos = array_filter(array_column($d['servicos'], 'preco'), fn ($p) => $p > 0);

        $negocio = array_filter([
            '@context' => 'https://schema.org',
            '@type' => 'HairSalon',
            '@id' => $inicio.'#barbearia',
            'name' => $d['nome'],
            'url' => $inicio,
            'telephone' => $d['telefone'],
            'address' => self::endereco($d),
            'geo' => $d['geo'] ? ['@type' => 'GeoCoordinates', 'latitude' => $d['geo']['lat'], 'longitude' => $d['geo']['lng']] : null,
            'openingHoursSpecification' => array_map(fn ($h) => [
                '@type' => 'OpeningHoursSpecification',
                'dayOfWeek' => 'https://schema.org/'.$h['schema'],
                'opens' => $h['abre'],
                'closes' => $h['fecha'],
            ], $d['horarios']) ?: null,
            'priceRange' => $precos === [] ? null
                : (min($precos) === max($precos) ? TextosDaBarbearia::reais(min($precos)) : TextosDaBarbearia::reais(min($precos)).' – '.TextosDaBarbearia::reais(max($precos))),
            'currenciesAccepted' => 'BRL',
            'hasOfferCatalog' => $d['servicos'] === [] ? null : [
                '@type' => 'OfferCatalog',
                'name' => 'Serviços',
                'url' => $base.'/servicos',
                'itemListElement' => array_map(fn ($s) => [
                    '@type' => 'Offer',
                    'price' => number_format($s['preco'], 2, '.', ''),
                    'priceCurrency' => 'BRL',
                    'itemOffered' => array_filter([
                        '@type' => 'Service',
                        'name' => $s['nome'],
                        // ISO 8601: PT45M.
                        'duration' => $s['duracaoMin'] > 0 ? 'PT'.$s['duracaoMin'].'M' : null,
                    ]),
                ], $d['servicos']),
            ],
        ], fn ($v) => $v !== null);

        if ($caminho === '') {
            return [$negocio];
        }

        $nomeDaPagina = $caminho === 'servicos' ? 'Serviços' : 'Planos de assinatura';

        return [$negocio, [
            '@context' => 'https://schema.org',
            '@type' => 'BreadcrumbList',
            'itemListElement' => [
                ['@type' => 'ListItem', 'position' => 1, 'name' => $d['nome'], 'item' => $inicio],
                ['@type' => 'ListItem', 'position' => 2, 'name' => $nomeDaPagina, 'item' => $base.'/'.$caminho],
            ],
        ]];
    }

    /**
     * Site da rede: a organização e a lista das unidades disponíveis, cada uma
     * com o link do servidor (as "em breve" ainda não têm página para indexar).
     *
     * @param  list<array{nome: string, endereco: ?string, url: ?string}>  $disponiveis
     * @return list<array<string, mixed>>
     */
    public static function daRede(string $nome, string $url, array $disponiveis): array
    {
        $blocos = [[
            '@context' => 'https://schema.org',
            '@type' => 'Organization',
            '@id' => $url.'#rede',
            'name' => $nome,
            'url' => $url,
        ]];
        if ($disponiveis !== []) {
            $blocos[] = [
                '@context' => 'https://schema.org',
                '@type' => 'ItemList',
                'name' => "Unidades da {$nome}",
                'itemListElement' => array_map(fn ($u, $i) => [
                    '@type' => 'ListItem',
                    'position' => $i + 1,
                    'item' => array_filter([
                        '@type' => 'HairSalon',
                        'name' => $u['nome'],
                        'url' => $u['url'],
                        'address' => $u['endereco'] ? ['@type' => 'PostalAddress', 'streetAddress' => $u['endereco'], 'addressCountry' => 'BR'] : null,
                        'parentOrganization' => ['@id' => $url.'#rede'],
                    ]),
                ], $disponiveis, array_keys($disponiveis)),
            ];
        }

        return $blocos;
    }

    /** @return array<string, string>|null */
    private static function endereco(array $d): ?array
    {
        $p = $d['partes'];
        if ($p) {
            return array_filter([
                '@type' => 'PostalAddress',
                'streetAddress' => trim($p['logradouro'].', '.$p['numero'].(filled($p['complemento'] ?? null) ? ' - '.$p['complemento'] : '')),
                'addressLocality' => $p['cidade'],
                'addressRegion' => $p['uf'],
                'postalCode' => $p['cep'],
                'addressCountry' => 'BR',
            ]);
        }

        return $d['endereco'] ? ['@type' => 'PostalAddress', 'streetAddress' => $d['endereco'], 'addressCountry' => 'BR'] : null;
    }

    /** JSON seguro para <script type="application/ld+json"> (sem fechar a tag). */
    public static function json(array $dados): string
    {
        return (string) json_encode($dados, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP);
    }
}

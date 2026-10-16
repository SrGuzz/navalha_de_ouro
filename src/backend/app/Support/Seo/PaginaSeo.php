<?php

namespace App\Support\Seo;

/**
 * O que o HTML inicial de uma rota do SPA leva para buscadores e IAs: título,
 * descrição, canônica, se pode ser indexada, dados estruturados (JSON-LD) e o
 * conteúdo essencial em HTML (o React substitui ao montar a página).
 */
final class PaginaSeo
{
    /**
     * @param  list<array<string, mixed>>  $jsonLd
     */
    public function __construct(
        public readonly string $titulo,
        public readonly string $descricao,
        public readonly ?string $canonica,
        public readonly bool $indexavel,
        public readonly int $status = 200,
        public readonly string $siteNome = 'Navalha',
        public readonly ?string $imagem = null,
        public readonly array $jsonLd = [],
        public readonly ?string $conteudo = null,
        /** Metas de verificação de propriedade (Search Console, Bing), só no site institucional. */
        public readonly array $verificacoes = [],
        /** Marcador confiável para o SPA (meta navalha:host-context); só 'network' no site da rede. */
        public readonly ?string $contextoDoHost = null,
    ) {}

    public function robots(): string
    {
        return $this->indexavel ? 'index, follow, max-image-preview:large, max-snippet:-1' : 'noindex, follow';
    }

    /** A mesma página, sem ir para a busca (ambiente de teste). */
    public function semIndexacao(): self
    {
        return new self($this->titulo, $this->descricao, $this->canonica, false, $this->status, $this->siteNome, $this->imagem, $this->jsonLd, $this->conteudo, $this->verificacoes, $this->contextoDoHost);
    }

    /** A mesma página, marcada como servida no site da rede. */
    public function noSiteDaRede(): self
    {
        return new self($this->titulo, $this->descricao, $this->canonica, $this->indexavel, $this->status, $this->siteNome, $this->imagem, $this->jsonLd, $this->conteudo, $this->verificacoes, 'network');
    }

    /** Página que não deve ser indexada: título genérico, sem conteúdo nem dados estruturados. */
    public static function privada(string $titulo, int $status = 200, string $siteNome = 'Navalha'): self
    {
        return new self($titulo, '', null, false, $status, $siteNome);
    }
}

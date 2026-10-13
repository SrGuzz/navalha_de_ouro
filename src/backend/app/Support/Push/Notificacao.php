<?php

namespace App\Support\Push;

/** Conteúdo de uma notificação do app. `url` é o caminho aberto ao tocar nela. */
final class Notificacao
{
    public function __construct(
        public readonly string $titulo,
        public readonly string $corpo,
        public readonly string $url,
        /** Notificações com a mesma tag se substituem no aparelho (ex.: o mesmo horário). */
        public readonly ?string $tag = null,
    ) {}

    public function payload(): string
    {
        return (string) json_encode([
            'title' => $this->titulo,
            'body' => $this->corpo,
            'url' => $this->url,
            'tag' => $this->tag,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}

<?php

namespace App\Support\Seo;

/**
 * Texto da landing (resources/seo/landing.json), o mesmo do front — um teste
 * do frontend confere. Usado no HTML inicial, no JSON-LD e no llms.txt.
 */
final class ConteudoDaLanding
{
    /** @var array<string, mixed>|null */
    private static ?array $dados = null;

    /** @return array<string, mixed> */
    public static function dados(): array
    {
        return self::$dados ??= json_decode((string) file_get_contents(resource_path('seo/landing.json')), true, flags: JSON_THROW_ON_ERROR);
    }
}

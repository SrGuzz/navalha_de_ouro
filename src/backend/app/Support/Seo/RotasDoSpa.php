<?php

namespace App\Support\Seo;

/**
 * Rotas que o SPA atende (resources/seo/rotas.json, conferido com o router do
 * front por um teste). '*' casa um segmento; '**' casa qualquer coisa abaixo.
 */
final class RotasDoSpa
{
    /** @var array{todas: list<string>, institucional: list<string>}|null */
    private static ?array $rotas = null;

    public static function conhece(string $caminho): bool
    {
        return self::casa($caminho, self::rotas()['todas']);
    }

    public static function conheceNoInstitucional(string $caminho): bool
    {
        return self::casa($caminho, self::rotas()['institucional']);
    }

    /** @param list<string> $padroes */
    private static function casa(string $caminho, array $padroes): bool
    {
        $caminho = trim($caminho, '/');
        foreach ($padroes as $padrao) {
            if ($padrao === $caminho) {
                return true;
            }
            $regex = '#^'.str_replace(['\*\*', '\*'], ['.+', '[^/]+'], preg_quote($padrao, '#')).'$#';
            if (str_contains($padrao, '*') && preg_match($regex, $caminho)) {
                return true;
            }
        }

        return false;
    }

    /** @return array{todas: list<string>, institucional: list<string>} */
    private static function rotas(): array
    {
        return self::$rotas ??= json_decode((string) file_get_contents(resource_path('seo/rotas.json')), true, flags: JSON_THROW_ON_ERROR);
    }
}

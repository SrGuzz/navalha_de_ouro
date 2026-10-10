<?php

namespace App\Support\Endereco;

/**
 * Endereço brasileiro em partes e a linha completa montada a partir delas —
 * a mesma usada no site, no mapa e nos lembretes.
 */
class Endereco
{
    public const UFS = [
        'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
        'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
    ];

    /** 8 dígitos → "01001-000". */
    public static function formatarCep(string $cep): string
    {
        $d = preg_replace('/\D/', '', $cep) ?? '';

        return strlen($d) === 8 ? substr($d, 0, 5).'-'.substr($d, 5) : $d;
    }

    /**
     * "Rua X, 123 - Sala 4 - Centro, São Paulo - SP, 01001-000".
     *
     * @param  array{cep?: ?string, logradouro?: ?string, numero?: ?string, complemento?: ?string, bairro?: ?string, cidade?: ?string, uf?: ?string}  $p
     */
    public static function linha(array $p): string
    {
        $rua = trim(implode(', ', array_filter([trim((string) ($p['logradouro'] ?? '')), trim((string) ($p['numero'] ?? ''))], 'strlen')));
        $complemento = trim((string) ($p['complemento'] ?? ''));
        $cidade = trim(implode(' - ', array_filter([trim((string) ($p['cidade'] ?? '')), strtoupper(trim((string) ($p['uf'] ?? '')))], 'strlen')));
        $local = implode(', ', array_filter([trim((string) ($p['bairro'] ?? '')), $cidade], 'strlen'));
        $inicio = implode(' - ', array_filter([$rua, $complemento, $local], 'strlen'));
        $cep = filled($p['cep'] ?? null) ? self::formatarCep((string) $p['cep']) : '';

        return implode(', ', array_filter([$inicio, $cep], 'strlen'));
    }
}

<?php

namespace App\Support\WhatsApp;

/**
 * Normalização única de telefone (E.164 sem "+"). Garante que envio e
 * verificação usem exatamente a mesma chave para o mesmo número.
 */
class PhoneNumber
{
    /** @var list<string> */
    private const VALID_AREA_CODES = [
        '11', '12', '13', '14', '15', '16', '17', '18', '19',
        '21', '22', '24', '27', '28',
        '31', '32', '33', '34', '35', '37', '38',
        '41', '42', '43', '44', '45', '46', '47', '48', '49',
        '51', '53', '54', '55',
        '61', '62', '63', '64', '65', '66', '67', '68', '69',
        '71', '73', '74', '75', '77', '79',
        '81', '82', '83', '84', '85', '86', '87', '88', '89',
        '91', '92', '93', '94', '95', '96', '97', '98', '99',
    ];

    /** Retorna os 10/11 dígitos nacionais, removendo +55 quando informado. */
    public static function nationalDigits(?string $telefone): string
    {
        $digitos = preg_replace('/\D/', '', (string) $telefone) ?? '';

        // Só interpreta 55 como país quando o tamanho também é de E.164. Isso
        // preserva corretamente números nacionais cujo DDD é 55.
        if (str_starts_with($digitos, '55') && in_array(strlen($digitos), [12, 13], true)) {
            return substr($digitos, 2);
        }

        return $digitos;
    }

    public static function isValid(?string $telefone): bool
    {
        $numero = self::nationalDigits($telefone);

        if (! in_array(strlen($numero), [10, 11], true)
            || preg_match('/^(\d)\1+$/', $numero)
            || ! in_array(substr($numero, 0, 2), self::VALID_AREA_CODES, true)) {
            return false;
        }

        $primeiroAssinante = $numero[2];

        // Celular brasileiro atual: DDD + 9 dígitos, começando por 9.
        // Telefones fixos: DDD + 8 dígitos, começando de 2 a 5.
        return strlen($numero) === 11
            ? $primeiroAssinante === '9'
            : in_array($primeiroAssinante, ['2', '3', '4', '5'], true);
    }

    /** Formato canônico salvo e exibido pela aplicação. */
    public static function format(?string $telefone): ?string
    {
        if (! self::isValid($telefone)) {
            return $telefone === null || trim($telefone) === '' ? null : trim($telefone);
        }

        $numero = self::nationalDigits($telefone);
        $ddd = substr($numero, 0, 2);

        if (strlen($numero) === 11) {
            return sprintf('(%s) %s-%s', $ddd, substr($numero, 2, 5), substr($numero, 7, 4));
        }

        return sprintf('(%s) %s-%s', $ddd, substr($numero, 2, 4), substr($numero, 6, 4));
    }

    public static function normalize(?string $telefone): ?string
    {
        if (! self::isValid($telefone)) {
            return null;
        }

        $digitos = self::nationalDigits($telefone);

        return '55'.$digitos;
    }
}

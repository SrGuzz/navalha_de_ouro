<?php

namespace App\Support\Platform;

use App\Models\Tenant;

/**
 * Validação/normalização CENTRALIZADA de subdomínio de tenant. Regras de formato,
 * lista de reservados (config) e disponibilidade num só lugar — reutilizado pelo
 * onboarding público, pelo painel admin e pela verificação de disponibilidade.
 */
class SubdomainValidator
{
    public static function normalize(string $raw): string
    {
        $s = strtolower(trim($raw));
        $s = preg_replace('/[^a-z0-9-]+/', '-', $s); // caracteres inválidos → hífen
        $s = preg_replace('/-+/', '-', (string) $s);  // colapsa hifens
        $s = preg_replace('/-+$/', '', (string) $s);  // remove sufixo hífen (comum ao normalizar)

        return preg_replace('/^-+/', '', (string) $s) ?? '';
    }

    public static function isValidFormat(string $s): bool
    {
        return strlen($s) >= 3 && strlen($s) <= 60
            && (bool) preg_match('/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])?$/', $s);
    }

    public static function isReserved(string $s): bool
    {
        return in_array($s, config('onboarding.reserved_subdomains', []), true);
    }

    public static function isTaken(string $s): bool
    {
        return Tenant::where('subdomain', $s)->exists();
    }

    /** Disponível = formato válido, não reservado e não existente. */
    public static function isAvailable(string $s): bool
    {
        return self::isValidFormat($s) && ! self::isReserved($s) && ! self::isTaken($s);
    }

    /** Motivo da indisponibilidade (para UX), ou null se disponível. */
    public static function unavailableReason(string $s): ?string
    {
        if (! self::isValidFormat($s)) {
            return 'invalid_format';
        }
        if (self::isReserved($s)) {
            return 'reserved';
        }
        if (self::isTaken($s)) {
            return 'taken';
        }

        return null;
    }
}

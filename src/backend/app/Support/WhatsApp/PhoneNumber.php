<?php

namespace App\Support\WhatsApp;

/**
 * Normalização única de telefone (E.164 sem "+"). Garante que envio e
 * verificação usem exatamente a mesma chave para o mesmo número.
 */
class PhoneNumber
{
    public static function normalize(?string $telefone): ?string
    {
        $digitos = preg_replace('/\D/', '', (string) $telefone);
        if ($digitos === '') {
            return null;
        }

        // Assume Brasil quando não vier com código do país.
        return str_starts_with($digitos, '55') ? $digitos : '55'.$digitos;
    }
}

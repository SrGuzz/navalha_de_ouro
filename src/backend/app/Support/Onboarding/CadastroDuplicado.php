<?php

namespace App\Support\Onboarding;

use App\Models\SaasBillingProfile;
use App\Models\Tenant;
use App\Models\User;
use App\Support\WhatsApp\PhoneNumber;

/**
 * Quem já tem barbearia na plataforma pode abrir outra unidade pelo cadastro
 * público, mas sem um novo teste grátis: o e-mail, o celular ou o CPF/CNPJ do
 * responsável identificam a pessoa. Consultas globais (sem tenant).
 */
class CadastroDuplicado
{
    public static function responsavelJaTemBarbearia(string $email, string $telefone, ?string $documento): bool
    {
        return self::emailEmUso($email)
            || self::telefoneEmUso($telefone)
            || (filled($documento) && self::documentoEmUso((string) $documento));
    }

    public static function emailEmUso(string $email): bool
    {
        return User::withoutGlobalScopes()
            ->whereNotNull('tenant_id')
            ->whereRaw('LOWER(email) = ?', [mb_strtolower(trim($email))])
            ->exists();
    }

    public static function telefoneEmUso(string $telefone): bool
    {
        if (! PhoneNumber::isValid($telefone)) {
            return false;
        }
        $formatado = PhoneNumber::format($telefone);

        return User::withoutGlobalScopes()->whereNotNull('tenant_id')->where('telefone', $formatado)->exists()
            || Tenant::where('whatsapp', $formatado)->exists();
    }

    public static function documentoEmUso(string $documento): bool
    {
        $digitos = preg_replace('/\D/', '', $documento);
        if ($digitos === '') {
            return false;
        }

        if (SaasBillingProfile::withoutGlobalScopes()->where('billing_document_hash', SaasBillingProfile::hashDocumento($digitos))->exists()) {
            return true;
        }

        // CNPJ informado no cadastro da barbearia (texto, com ou sem máscara).
        return Tenant::whereNotNull('cnpj')->get(['id', 'cnpj'])
            ->contains(fn (Tenant $t) => preg_replace('/\D/', '', (string) $t->cnpj) === $digitos);
    }
}

<?php

namespace App\Support\Onboarding;

use App\Models\SaasBillingProfile;
use App\Models\Tenant;
use App\Models\User;
use App\Support\WhatsApp\PhoneNumber;

/**
 * Um mesmo responsável não abre várias barbearias pelo cadastro público: o
 * e-mail, o celular e o CPF/CNPJ de quem já tem uma barbearia não são aceitos
 * de novo (evita contas duplicadas e testes grátis repetidos). Uma nova
 * unidade é aberta com a equipe da AW Code. Consultas globais (sem tenant).
 */
class CadastroDuplicado
{
    public const MENSAGEM_EMAIL = 'Este e-mail já está cadastrado em outra barbearia. Entre no painel dela ou fale com a AW Code para abrir uma nova unidade.';

    public const MENSAGEM_TELEFONE = 'Este celular já está cadastrado em outra barbearia. Entre no painel dela ou fale com a AW Code para abrir uma nova unidade.';

    public const MENSAGEM_DOCUMENTO = 'Este CPF/CNPJ já é responsável por outra barbearia. Fale com a AW Code para abrir uma nova unidade.';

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

<?php

namespace App\Support\PhoneVerification;

use InvalidArgumentException;

/**
 * Ponto ÚNICO de decisão do provider de verificação de telefone — o análogo do
 * WhatsAppManager/PaymentManager. Todo o resto do sistema depende da interface
 * PhoneVerificationProvider (injetada via container), nunca de uma implementação
 * concreta nem de um "if provider == firebase/whatsapp" espalhado.
 *
 * Trocar de provider = mudar SÓ PHONE_VERIFICATION_PROVIDER no ambiente.
 * Hoje o padrão é 'firebase' (temporário, até a integração oficial do WhatsApp
 * ficar pronta); depois basta 'whatsapp'.
 */
class PhoneVerificationManager
{
    /** @var array<string, class-string<PhoneVerificationProvider>> */
    private const PROVIDERS = [
        'firebase' => FirebasePhoneVerification::class,
        'whatsapp' => WhatsAppPhoneVerification::class,
    ];

    public function provider(?string $nome = null): PhoneVerificationProvider
    {
        $nome = $nome ?? (string) config('phone_verification.provider', 'firebase');

        $classe = self::PROVIDERS[$nome]
            ?? throw new InvalidArgumentException("Provider de verificação de telefone desconhecido: {$nome}");

        return app($classe);
    }
}

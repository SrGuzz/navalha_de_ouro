<?php

namespace App\Support\PhoneVerification;

use App\Models\Tenant;
use App\Support\WhatsApp\OtpService;

/**
 * Estratégia WhatsApp: reaproveita 100% do OtpService já existente (geração e
 * validação de OTP pela conta central — código só em hash, validade curta,
 * limites de tentativas/reenvios, token de uso único). Ficar pronta para virar
 * o provider padrão bastando trocar PHONE_VERIFICATION_PROVIDER=whatsapp e
 * configurar as credenciais da API oficial do WhatsApp.
 */
class WhatsAppPhoneVerification implements PhoneVerificationProvider
{
    public function __construct(private readonly OtpService $otp) {}

    public function canal(): string
    {
        return 'whatsapp';
    }

    public function iniciar(Tenant $tenant, string $phone): void
    {
        $this->otp->request($tenant, $phone);
    }

    public function confirmar(Tenant $tenant, string $phone, array $credenciais): PhoneVerificationResult
    {
        $codigo = trim((string) ($credenciais['code'] ?? ''));

        if ($codigo === '') {
            return PhoneVerificationResult::fail();
        }

        return $this->otp->verify($tenant, $phone, $codigo);
    }

    public function consumir(Tenant $tenant, string $phone, string $token): bool
    {
        return $this->otp->consume($tenant, $phone, $token);
    }
}

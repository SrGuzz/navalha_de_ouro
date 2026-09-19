<?php

namespace App\Support\PhoneVerification;

use App\Models\Tenant;
use App\Support\WhatsApp\OtpService;
use App\Support\WhatsApp\PhoneNumber;

/**
 * Estratégia Firebase Phone Authentication. O envio do SMS e a coleta do código
 * acontecem no SDK do Firebase, no cliente (com reCAPTCHA) — por isso iniciar()
 * é no-op no backend. Na confirmação, validamos o ID token do Firebase de forma
 * confiável (FirebaseIdTokenVerifier) e só então emitimos o NOSSO token de uso
 * único, reaproveitando a mesma infraestrutura de consumo do cadastro. Assim o
 * cadastro/tela não mudam ao trocar de provider.
 */
class FirebasePhoneVerification implements PhoneVerificationProvider
{
    public function __construct(
        private readonly FirebaseIdTokenVerifier $verifier,
        private readonly OtpService $otp,
    ) {}

    public function canal(): string
    {
        // O Firebase Phone Auth entrega o código por SMS.
        return 'sms';
    }

    public function iniciar(Tenant $tenant, string $phone): void
    {
        // No-op: o SMS é disparado pelo SDK do Firebase no cliente. O backend só
        // participa da confirmação (validação do ID token).
    }

    public function confirmar(Tenant $tenant, string $phone, array $credenciais): PhoneVerificationResult
    {
        $idToken = trim((string) ($credenciais['idToken'] ?? $credenciais['firebaseIdToken'] ?? ''));
        if ($idToken === '') {
            return PhoneVerificationResult::fail();
        }

        $telefoneVerificado = $this->verifier->verify($idToken);
        if ($telefoneVerificado === null) {
            return PhoneVerificationResult::fail();
        }

        // O telefone confirmado pelo Firebase precisa ser EXATAMENTE o informado.
        $esperado = '+'.(PhoneNumber::normalize($phone) ?? '');
        if (! hash_equals($esperado, $telefoneVerificado)) {
            return PhoneVerificationResult::fail();
        }

        // Reaproveita o token de uso único: o cadastro consome igual, sem saber
        // que quem verificou foi o Firebase.
        return $this->otp->issueVerifiedToken($tenant, $phone);
    }

    public function consumir(Tenant $tenant, string $phone, string $token): bool
    {
        return $this->otp->consume($tenant, $phone, $token);
    }
}

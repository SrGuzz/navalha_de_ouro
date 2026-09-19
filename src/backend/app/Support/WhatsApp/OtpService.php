<?php

namespace App\Support\WhatsApp;

use App\Models\PhoneVerification;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\PhoneVerification\PhoneVerificationResult;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Geração e validação de OTP de telefone, via conta central. Uma única
 * infraestrutura atende o cliente autenticado e o pré-cadastro:
 *   request() → verify() (emite token de uso único) → consume() (no cadastro).
 * Código e token só são guardados como hash. O telefone é normalizado antes de
 * qualquer comparação.
 */
class OtpService
{
    public function request(Tenant $tenant, string $phone): PhoneVerification
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($tenant, $phone) {
            $cfg = config('whatsapp.otp');
            $phone = PhoneNumber::normalize($phone) ?? $phone;

            $otp = PhoneVerification::where('phone', $phone)
                ->whereNull('verified_at')->whereNull('consumed_at')
                ->latest()->first();

            if ($otp) {
                if ($otp->last_sent_at && $otp->last_sent_at->diffInSeconds(now()) < $cfg['resend_cooldown_seconds']) {
                    throw ValidationException::withMessages(['phone' => 'Aguarde para reenviar o código.']);
                }
                if ($otp->resends >= $cfg['max_resends']) {
                    throw ValidationException::withMessages(['phone' => 'Limite de reenvios atingido. Tente mais tarde.']);
                }
            }

            $codigo = str_pad((string) random_int(0, (10 ** $cfg['length']) - 1), $cfg['length'], '0', STR_PAD_LEFT);

            $otp = $otp
                ? tap($otp)->update([
                    'code_hash' => Hash::make($codigo),
                    'expires_at' => now()->addMinutes($cfg['ttl_minutes']),
                    'attempts' => 0,
                    'resends' => $otp->resends + 1,
                    'last_sent_at' => now(),
                ])
                : PhoneVerification::create([
                    'phone' => $phone,
                    'code_hash' => Hash::make($codigo),
                    'expires_at' => now()->addMinutes($cfg['ttl_minutes']),
                    'attempts' => 0,
                    'resends' => 0,
                    'last_sent_at' => now(),
                ]);

            WhatsAppManager::for($tenant)->sendPhoneVerification($phone, $codigo);

            return $otp;
        });
    }

    /**
     * Valida o código. Em caso de sucesso, marca a verificação e emite um token
     * de uso único (texto puro só aqui) usável no cadastro. O código fica
     * inválido para reuso (verified_at preenchido).
     */
    public function verify(Tenant $tenant, string $phone, string $codigo): PhoneVerificationResult
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($phone, $codigo) {
            $cfg = config('whatsapp.otp');
            $phone = PhoneNumber::normalize($phone) ?? $phone;

            $otp = PhoneVerification::where('phone', $phone)
                ->whereNull('verified_at')->whereNull('consumed_at')
                ->latest()->first();

            if (! $otp || $otp->expires_at->isPast() || $otp->attempts >= $cfg['max_attempts']) {
                return PhoneVerificationResult::fail();
            }

            $otp->increment('attempts');

            if (! Hash::check($codigo, $otp->code_hash)) {
                return PhoneVerificationResult::fail();
            }

            return PhoneVerificationResult::ok($this->emitirToken($otp));
        });
    }

    /**
     * Emite o token de uso único para um telefone JÁ verificado por OUTRO
     * provider (ex.: Firebase, que valida o próprio ID token). Reaproveita a
     * mesma tabela e o mesmo consumo do cadastro, sem code_hash (o OTP não é
     * nosso). Reusa/atualiza o registro pendente do telefone para evitar mais de
     * um token válido ao mesmo tempo.
     */
    public function issueVerifiedToken(Tenant $tenant, string $phone): PhoneVerificationResult
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($phone) {
            $phone = PhoneNumber::normalize($phone) ?? $phone;

            $otp = PhoneVerification::where('phone', $phone)
                ->whereNull('consumed_at')
                ->latest()->first()
                ?? PhoneVerification::create([
                    'phone' => $phone,
                    'code_hash' => null, // Firebase é dono do OTP — não guardamos código nosso.
                    'attempts' => 0,
                    'resends' => 0,
                    'expires_at' => now(), // sobrescrito por emitirToken() com a janela do token
                ]);

            return PhoneVerificationResult::ok($this->emitirToken($otp));
        });
    }

    /** Marca o registro como verificado e devolve o token de uso único (texto puro só aqui). */
    private function emitirToken(PhoneVerification $otp): string
    {
        $token = Str::random(64);

        $otp->update([
            'verified_at' => now(),
            'token_hash' => Hash::make($token),
            // Janela para concluir o cadastro com o token.
            'expires_at' => now()->addMinutes(config('whatsapp.otp.verification_ttl_minutes')),
        ]);

        return $token;
    }

    /**
     * Consome, no cadastro, a verificação de um telefone. Exige token válido
     * (uso único), não expirado, para EXATAMENTE aquele telefone (normalizado).
     * Impede replay (consumed_at) e troca de telefone após validar.
     */
    public function consume(Tenant $tenant, string $phone, string $token): bool
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($phone, $token) {
            $phone = PhoneNumber::normalize($phone) ?? $phone;

            $otp = PhoneVerification::where('phone', $phone)
                ->whereNotNull('verified_at')->whereNull('consumed_at')
                ->latest()->first();

            if (! $otp || $otp->expires_at->isPast() || ! $otp->token_hash) {
                return false;
            }

            if (! Hash::check($token, $otp->token_hash)) {
                return false;
            }

            $otp->update(['consumed_at' => now()]);

            return true;
        });
    }
}

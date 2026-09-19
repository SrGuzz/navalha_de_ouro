<?php

namespace App\Support\PhoneVerification;

use App\Models\Tenant;

/**
 * Contrato (Strategy) da verificação de telefone. O provider concreto é
 * escolhido em UM único lugar (PhoneVerificationManager, por
 * config('phone_verification.provider')). Controllers, cadastro e telas dependem
 * SEMPRE desta interface — nunca de "if provider == firebase/whatsapp".
 *
 * O fluxo visto pelo resto do sistema é sempre o mesmo:
 *   iniciar() → confirmar() (emite token de uso único) → consumir() (no cadastro)
 *
 * As diferenças de cada provider (o WhatsApp gera/valida um código nosso; o
 * Firebase valida um ID token gerado pelo próprio Firebase) ficam encapsuladas
 * na implementação, não vazam para quem chama.
 */
interface PhoneVerificationProvider
{
    /**
     * Canal por onde o código chega ao usuário ('whatsapp' | 'sms'). Usado só
     * para o rótulo dinâmico da tela — nunca para desviar regra de negócio.
     */
    public function canal(): string;

    /**
     * Prepara/dispara a verificação para o telefone (E.164 normalizado).
     *
     * - WhatsApp: gera e envia o OTP pela conta central.
     * - Firebase: no-op no backend (o SMS é enviado pelo SDK no cliente, com
     *   reCAPTCHA); a verificação real acontece em confirmar().
     *
     * Pode lançar WhatsAppNotConfiguredException (serviço indisponível) ou
     * ValidationException (cooldown/limite de reenvios) — quem chama traduz.
     */
    public function iniciar(Tenant $tenant, string $phone): void;

    /**
     * Confirma a posse do telefone e, em caso de sucesso, emite o token de uso
     * único. `$credenciais` traz o que o provider precisa (WhatsApp: 'code';
     * Firebase: 'idToken'); o provider valida internamente e NUNCA confia num
     * "verified=true" vindo do frontend.
     */
    public function confirmar(Tenant $tenant, string $phone, array $credenciais): PhoneVerificationResult;

    /**
     * Consome, no cadastro, o token de uso único emitido por confirmar(). Uso
     * único, vinculado ao telefone, com validade — impede replay e troca de
     * número. Idêntico para todos os providers.
     */
    public function consumir(Tenant $tenant, string $phone, string $token): bool;
}

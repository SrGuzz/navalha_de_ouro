<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Rules\BrazilianPhone;
use App\Support\CurrentTenant;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use App\Support\PhoneVerification\PhoneVerificationDiagnostics;
use App\Support\WhatsApp\PhoneNumber;
use App\Support\WhatsApp\WhatsAppNotConfiguredException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

/**
 * Verificação de telefone por OTP via conta CENTRAL da plataforma. Respostas
 * genéricas (não revelam se o telefone existe/é de um cliente). Camadas de
 * proteção: rate limit por IP (aqui) + limites persistentes por telefone
 * (cooldown, reenvios, tentativas) no provider. O provider concreto (WhatsApp
 * OTP ou Firebase) é resolvido pelo container — este controller não sabe qual é.
 */
class PhoneVerificationController extends Controller
{
    private const IP_MAX_SEND = 20;      // por hora, por IP

    private const IP_MAX_VERIFY = 30;    // por hora, por IP

    public function __construct(
        private readonly PhoneVerificationProvider $phoneVerification,
        private readonly PhoneVerificationDiagnostics $diagnostics,
    ) {}

    /** Provider ativo + canal para o frontend montar o fluxo correto. */
    public function config(): JsonResponse
    {
        return response()->json([
            'provider' => config('phone_verification.provider'),
            'channel' => $this->phoneVerification->canal(),
        ]);
    }

    public function diagnostic(Request $request): JsonResponse
    {
        return $this->diagnostics->record($request, 'tenant');
    }

    public function send(Request $request): JsonResponse
    {
        $data = $request->validate(['phone' => ['required', 'string', 'max:20', new BrazilianPhone]]);

        if ($resposta = $this->limitarPorIp('otp-send:'.$request->ip(), self::IP_MAX_SEND)) {
            return $resposta;
        }

        $phone = PhoneNumber::normalize($data['phone']);
        $tenant = app(CurrentTenant::class)->getOrFail();

        // Resposta genérica sempre (mesmo para número inválido) — anti-enumeração.
        $generica = response()->json(['message' => $this->mensagemEnvio()]);

        if ($phone === null) {
            return $generica;
        }

        try {
            $this->phoneVerification->iniciar($tenant, $phone);
        } catch (WhatsAppNotConfiguredException) {
            return response()->json(['message' => 'Serviço de verificação indisponível no momento.'], 503);
        } catch (ValidationException) {
            // Cooldown / limite de reenvios (limite persistente por telefone).
            return response()->json(['message' => 'Aguarde antes de solicitar um novo código.'], 429);
        }

        return $generica;
    }

    public function verify(Request $request): JsonResponse
    {
        // Só o telefone é obrigatório aqui; cada provider valida internamente a
        // sua credencial (WhatsApp: 'code'; Firebase: 'idToken'), sem condicional
        // de provider neste controller.
        $data = $request->validate(['phone' => ['required', 'string', 'max:20', new BrazilianPhone]]);

        if ($resposta = $this->limitarPorIp('otp-verify:'.$request->ip(), self::IP_MAX_VERIFY)) {
            return $resposta;
        }

        $phone = PhoneNumber::normalize($data['phone']);
        $tenant = app(CurrentTenant::class)->getOrFail();

        $resultado = $phone !== null
            ? $this->phoneVerification->confirmar($tenant, $phone, $request->all())
            : null;

        if ($resultado === null || ! $resultado->ok) {
            // Mesma resposta para credencial errada / expirada / excedida — sem vazar estado.
            return response()->json(['message' => 'Código inválido ou expirado.'], 422);
        }

        // Fluxo autenticado: só persiste direto quando o número confirmado é o
        // mesmo que já pertence ao cliente. Ao incluir/trocar o número, o token
        // retornado precisa ser consumido atomicamente na atualização do perfil.
        $usuario = $request->user('sanctum');
        if ($usuario instanceof Cliente
            && PhoneNumber::nationalDigits($usuario->telefone) === PhoneNumber::nationalDigits($phone)) {
            $usuario->update(['telefone_verificado_em' => now()]);
        }

        // Fluxo pré-cadastro: devolve o token de uso único p/ o cadastro consumir.
        return response()->json([
            'message' => 'Telefone verificado com sucesso.',
            'verified' => true,
            'verificationToken' => $resultado->token,
        ]);
    }

    /** Mensagem genérica de envio, ajustada ao canal do provider (anti-enumeração). */
    private function mensagemEnvio(): string
    {
        $canal = $this->phoneVerification->canal() === 'whatsapp' ? 'WhatsApp' : 'SMS';

        return "Se o número for válido, enviaremos um código por {$canal}.";
    }

    /** Rate limit por IP; devolve a resposta 429 genérica quando estourado, ou null. */
    private function limitarPorIp(string $chave, int $max): ?JsonResponse
    {
        if (RateLimiter::tooManyAttempts($chave, $max)) {
            return response()->json(['message' => 'Muitas solicitações. Tente novamente mais tarde.'], 429);
        }

        RateLimiter::hit($chave, 3600);

        return null;
    }
}

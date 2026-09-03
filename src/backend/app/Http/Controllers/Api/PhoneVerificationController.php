<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Rules\BrazilianPhone;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\OtpService;
use App\Support\WhatsApp\PhoneNumber;
use App\Support\WhatsApp\PhoneVerificationResult;
use App\Support\WhatsApp\WhatsAppNotConfiguredException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

/**
 * Verificação de telefone por OTP via conta CENTRAL da plataforma. Respostas
 * genéricas (não revelam se o telefone existe/é de um cliente). Camadas de
 * proteção: rate limit por IP (aqui) + limites persistentes por telefone
 * (cooldown, reenvios, tentativas) no OtpService.
 */
class PhoneVerificationController extends Controller
{
    private const IP_MAX_SEND = 20;      // por hora, por IP

    private const IP_MAX_VERIFY = 30;    // por hora, por IP

    public function __construct(private readonly OtpService $otp) {}

    public function send(Request $request): JsonResponse
    {
        $data = $request->validate(['phone' => ['required', 'string', 'max:20', new BrazilianPhone]]);

        if ($resposta = $this->limitarPorIp('otp-send:'.$request->ip(), self::IP_MAX_SEND)) {
            return $resposta;
        }

        $phone = PhoneNumber::normalize($data['phone']);
        $tenant = app(CurrentTenant::class)->getOrFail();

        // Resposta genérica sempre (mesmo para número inválido) — anti-enumeração.
        $generica = response()->json(['message' => 'Se o número for válido, enviaremos um código por WhatsApp.']);

        if ($phone === null) {
            return $generica;
        }

        try {
            $this->otp->request($tenant, $phone);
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
        $data = $request->validate([
            'phone' => ['required', 'string', 'max:20', new BrazilianPhone],
            'code' => ['required', 'string', 'max:10'],
        ]);

        if ($resposta = $this->limitarPorIp('otp-verify:'.$request->ip(), self::IP_MAX_VERIFY)) {
            return $resposta;
        }

        $phone = PhoneNumber::normalize($data['phone']);
        $tenant = app(CurrentTenant::class)->getOrFail();

        $resultado = $phone !== null
            ? $this->otp->verify($tenant, $phone, $data['code'])
            : PhoneVerificationResult::fail();

        if (! $resultado->ok) {
            // Mesma resposta para código errado / expirado / excedido — sem vazar estado.
            return response()->json(['message' => 'Código inválido ou expirado.'], 422);
        }

        // Fluxo autenticado: persiste direto no cliente logado (preservado).
        $usuario = $request->user('sanctum');
        if ($usuario instanceof Cliente) {
            $usuario->update(['telefone_verificado_em' => now()]);
        }

        // Fluxo pré-cadastro: devolve o token de uso único p/ o cadastro consumir.
        return response()->json([
            'message' => 'Telefone verificado com sucesso.',
            'verified' => true,
            'verificationToken' => $resultado->token,
        ]);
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

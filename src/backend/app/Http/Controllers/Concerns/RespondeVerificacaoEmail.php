<?php

namespace App\Http\Controllers\Concerns;

use App\Support\Onboarding\EmailVerification;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;

/** Respostas HTTP comuns do envio/conferência do código de e-mail. */
trait RespondeVerificacaoEmail
{
    protected function responderEnvioCodigo(EmailVerification $verificacao, string $email): JsonResponse
    {
        try {
            $espera = $verificacao->enviar($email);
        } catch (\Throwable $e) {
            report($e);

            return response()->json(['message' => 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.'], 503);
        }

        if ($espera > 0) {
            return response()->json([
                'message' => "Aguarde {$espera} segundos para pedir outro código.",
                'retryAfter' => $espera,
            ], 429);
        }

        return response()->json([
            'message' => 'Enviamos um código para o seu e-mail.',
            'resendAfter' => EmailVerification::ESPERA_REENVIO,
        ]);
    }

    protected function responderConfirmacaoCodigo(EmailVerification $verificacao, string $email, string $codigo): JsonResponse
    {
        $resultado = $verificacao->confirmar($email, $codigo);
        if ($resultado['token'] === null) {
            throw ValidationException::withMessages(['code' => match ($resultado['erro']) {
                'expirado' => 'O código expirou. Peça um novo código.',
                'tentativas' => 'Muitas tentativas erradas. Peça um novo código.',
                default => 'Código incorreto. Confira e digite novamente.',
            }]);
        }

        return response()->json(['verified' => true, 'verificationToken' => $resultado['token']]);
    }
}

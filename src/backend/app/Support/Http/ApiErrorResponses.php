<?php

namespace App\Support\Http;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

/**
 * Respostas de erro da API em português. Substitui só os textos padrão do
 * framework ("Unauthenticated.", "Server Error", "No query results for
 * model [...]"), que chegavam crus ao usuário e ainda expunham nomes internos;
 * mensagens próprias (abort(403, 'Você só pode...')) continuam como estão.
 */
class ApiErrorResponses
{
    public const SESSAO_EXPIRADA = 'Sua sessão expirou. Entre novamente.';

    public const NAO_ENCONTRADO = 'Não encontramos o que você procurou. Ele pode ter sido removido.';

    public const SEM_PERMISSAO = 'Você não tem permissão para fazer isso.';

    public const METODO = 'Esta ação não está disponível.';

    public const INESPERADO = 'Algo deu errado do nosso lado. Tente de novo em instantes.';

    /** Textos padrão do framework que nunca devem chegar à tela. */
    private const PADROES_EM_INGLES = ['', 'Not Found', 'Forbidden', 'This action is unauthorized.', 'Too Many Attempts.', 'Method Not Allowed', 'Server Error'];

    public static function register(Exceptions $exceptions): void
    {
        $exceptions->render(function (AuthenticationException $e, Request $request) {
            return self::api($request) ? self::json(self::SESSAO_EXPIRADA, 401) : null;
        });

        $exceptions->render(function (NotFoundHttpException $e, Request $request) {
            if (! self::api($request)) {
                return null;
            }
            $modelo = $e->getPrevious() instanceof ModelNotFoundException;

            return $modelo || self::padrao($e->getMessage()) || str_starts_with($e->getMessage(), 'The route ')
                ? self::json(self::NAO_ENCONTRADO, 404)
                : null;
        });

        $exceptions->render(function (AccessDeniedHttpException $e, Request $request) {
            return self::api($request) && self::padrao($e->getMessage()) ? self::json(self::SEM_PERMISSAO, 403) : null;
        });

        $exceptions->render(function (MethodNotAllowedHttpException $e, Request $request) {
            return self::api($request) ? self::json(self::METODO, 405, $e->getHeaders()) : null;
        });

        $exceptions->render(function (ThrottleRequestsException $e, Request $request) {
            if (! self::api($request) || ! self::padrao($e->getMessage())) {
                return null;
            }
            $segundos = (int) ($e->getHeaders()['Retry-After'] ?? 0);
            $mensagem = $segundos > 0
                ? "Muitas tentativas em pouco tempo. Aguarde {$segundos} segundos e tente de novo."
                : 'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.';

            return self::json($mensagem, 429, $e->getHeaders());
        });

        // Erro não previsto (500): sem detalhes técnicos fora do modo debug.
        $exceptions->render(function (Throwable $e, Request $request) {
            if (! self::api($request) || config('app.debug')
                || $e instanceof HttpExceptionInterface
                || $e instanceof HttpResponseException
                || $e instanceof ValidationException
                || $e instanceof AuthenticationException) {
                return null;
            }

            return self::json(self::INESPERADO, 500);
        });
    }

    private static function api(Request $request): bool
    {
        return $request->is('api/*');
    }

    private static function padrao(string $mensagem): bool
    {
        return in_array(trim($mensagem), self::PADROES_EM_INGLES, true);
    }

    /** @param array<string, mixed> $headers */
    private static function json(string $mensagem, int $status, array $headers = []): JsonResponse
    {
        return response()->json(['message' => $mensagem], $status, $headers);
    }
}

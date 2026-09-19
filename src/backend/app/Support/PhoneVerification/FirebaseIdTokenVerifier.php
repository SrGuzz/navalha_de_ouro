<?php

namespace App\Support\PhoneVerification;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Validação server-side do ID token do Firebase Phone Authentication.
 *
 * O Firebase é o dono do OTP: o app cliente conclui a verificação pelo SDK
 * (com reCAPTCHA) e recebe um ID token — um JWT RS256 assinado pelo Google.
 * Aqui validamos esse token de forma confiável (assinatura contra as chaves
 * públicas do Google, emissor, audiência, validade e provedor de login) e
 * extraímos o telefone JÁ verificado. NUNCA confiamos num "verified=true" vindo
 * do frontend. Não guardamos o OTP do Firebase.
 *
 * Falhas são registradas SEM dados sensíveis (sem o token, sem o telefone).
 *
 * @see https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library
 */
class FirebaseIdTokenVerifier
{
    private const ISSUER_PREFIX = 'https://securetoken.google.com/';

    private const CERTS_CACHE_KEY = 'firebase:securetoken:certs';

    /**
     * Retorna o telefone em E.164 (+55...) se o token for válido; caso contrário
     * null (com log do motivo, sem dados sensíveis).
     */
    public function verify(string $idToken): ?string
    {
        $projectId = trim((string) config('phone_verification.firebase.project_id'));
        if ($projectId === '') {
            Log::warning('Firebase phone verification: FIREBASE_PROJECT_ID ausente.');

            return null;
        }

        $partes = explode('.', $idToken);
        if (count($partes) !== 3) {
            return $this->rejeitar('formato de token inválido');
        }

        [$rawHeader, $rawPayload, $rawSignature] = $partes;
        $header = $this->decodeJson($rawHeader);
        $payload = $this->decodeJson($rawPayload);

        if ($header === null || $payload === null) {
            return $this->rejeitar('cabeçalho/payload ilegível');
        }
        if (($header['alg'] ?? null) !== 'RS256' || empty($header['kid'])) {
            return $this->rejeitar('algoritmo/kid inválido');
        }

        $cert = $this->chavePublica((string) $header['kid']);
        if ($cert === null) {
            return $this->rejeitar('chave pública não encontrada para o kid');
        }

        $publicKey = openssl_pkey_get_public($cert);
        $assinaturaOk = $publicKey
            && openssl_verify($rawHeader.'.'.$rawPayload, $this->base64UrlDecode($rawSignature), $publicKey, OPENSSL_ALGO_SHA256) === 1;

        if (! $assinaturaOk) {
            return $this->rejeitar('assinatura inválida');
        }

        return $this->validarClaims($payload, $projectId);
    }

    /**
     * Regras de claims do Firebase/Google. Em qualquer divergência, rejeita.
     *
     * @param  array<string, mixed>  $payload
     */
    private function validarClaims(array $payload, string $projectId): ?string
    {
        $agora = time();

        if (($payload['aud'] ?? null) !== $projectId) {
            return $this->rejeitar('audiência (aud) divergente');
        }
        if (($payload['iss'] ?? null) !== self::ISSUER_PREFIX.$projectId) {
            return $this->rejeitar('emissor (iss) divergente');
        }
        if ((int) ($payload['exp'] ?? 0) <= $agora) {
            return $this->rejeitar('token expirado');
        }
        // Tolerância de 60s para desvio de relógio.
        $iat = (int) ($payload['iat'] ?? 0);
        if ($iat <= 0 || $iat > $agora + 60) {
            return $this->rejeitar('emitido no futuro (iat)');
        }
        $authTime = (int) ($payload['auth_time'] ?? 0);
        if ($authTime <= 0 || $authTime > $agora + 60) {
            return $this->rejeitar('horário de autenticação inválido (auth_time)');
        }
        $subject = (string) ($payload['sub'] ?? '');
        if ($subject === '' || strlen($subject) > 128) {
            return $this->rejeitar('sub ausente');
        }
        if (($payload['firebase']['sign_in_provider'] ?? null) !== 'phone') {
            return $this->rejeitar('provedor de login não é phone');
        }

        $telefone = (string) ($payload['phone_number'] ?? '');
        if ($telefone === '' || ! str_starts_with($telefone, '+')) {
            return $this->rejeitar('phone_number ausente ou fora de E.164');
        }

        return $telefone;
    }

    /**
     * Certificado x509 (PEM) do Google para o `kid`, cacheado. Se o kid não
     * estiver no cache (rotação de chave), recarrega uma vez.
     */
    private function chavePublica(string $kid): ?string
    {
        $certs = Cache::remember(self::CERTS_CACHE_KEY, now()->addHour(), fn () => $this->baixarCerts());

        if (! isset($certs[$kid])) {
            $certs = $this->baixarCerts();
            Cache::put(self::CERTS_CACHE_KEY, $certs, now()->addHour());
        }

        $cert = $certs[$kid] ?? null;

        return is_string($cert) ? $cert : null;
    }

    /**
     * @return array<string, string>
     */
    private function baixarCerts(): array
    {
        $url = (string) config('phone_verification.firebase.certs_url');
        $resp = Http::acceptJson()->get($url);

        return $resp->successful() ? (array) $resp->json() : [];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function decodeJson(string $b64): ?array
    {
        $data = json_decode($this->base64UrlDecode($b64), true);

        return is_array($data) ? $data : null;
    }

    private function base64UrlDecode(string $data): string
    {
        return (string) base64_decode(strtr($data, '-_', '+/'), true);
    }

    private function rejeitar(string $motivo): ?string
    {
        Log::info('Firebase ID token rejeitado', ['motivo' => $motivo]);

        return null;
    }
}

<?php

namespace App\Support\DomainProvisioning;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Inclui o host da barbearia em "Authorized domains" do Firebase Auth (o
 * Firebase não aceita curinga e recusa o reCAPTCHA do SMS em host fora da
 * lista). Usa uma conta de serviço própria para isso: JWT assinado → token
 * OAuth → Identity Toolkit Admin API (GET/PATCH da config do projeto).
 *
 * Sem credencial configurada, `ensure()` devolve false e nada é feito.
 * Nunca registra a credencial, o token ou os payloads.
 */
class FirebaseAuthorizedDomainsClient
{
    private const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

    public function configured(): bool
    {
        return $this->credenciais() !== null && $this->projectId() !== '';
    }

    /**
     * Garante o host na lista. true = já estava ou foi incluído; false = sem
     * configuração (etapa ignorada).
     */
    public function ensure(string $host): bool
    {
        if (! $this->configured()) {
            return false;
        }

        $host = mb_strtolower(trim($host));
        if ($host === '' || str_contains($host, '/') || str_contains($host, '*')) {
            throw new RuntimeException('Host inválido para o Firebase.');
        }

        // Ler-alterar-gravar da lista inteira: o lock evita que dois cadastros
        // simultâneos apaguem a inclusão um do outro.
        return Cache::lock('firebase-authorized-domains', 30)->block(20, function () use ($host) {
            $url = $this->configUrl();
            $atual = $this->http()->get($url);
            $this->ensureSuccess($atual, 'consultar os domínios autorizados do Firebase');

            $dominios = array_values(array_filter((array) $atual->json('authorizedDomains', []), 'is_string'));
            if (in_array($host, array_map('mb_strtolower', $dominios), true)) {
                return true;
            }

            $resposta = $this->http()->patch($url.'?updateMask=authorizedDomains', [
                'authorizedDomains' => [...$dominios, $host],
            ]);
            $this->ensureSuccess($resposta, 'incluir o domínio no Firebase');

            return true;
        });
    }

    private function http()
    {
        return Http::withToken($this->accessToken())->acceptJson()->asJson()->timeout(15);
    }

    private function configUrl(): string
    {
        $base = rtrim((string) config('domain_provisioning.firebase.api_url'), '/');

        return $base.'/projects/'.rawurlencode($this->projectId()).'/config';
    }

    private function projectId(): string
    {
        return (string) (config('domain_provisioning.firebase.project_id') ?: ($this->credenciais()['project_id'] ?? ''));
    }

    /** Token OAuth da conta de serviço (cacheado por ~50 min, nunca logado). */
    private function accessToken(): string
    {
        $cred = $this->credenciais();
        $chave = 'firebase-admin-token:'.hash('sha256', (string) ($cred['client_email'] ?? ''));

        return Cache::remember($chave, now()->addMinutes(50), function () use ($cred) {
            $tokenUrl = (string) config('domain_provisioning.firebase.token_url');
            $agora = time();
            $jwt = $this->assinarJwt([
                'iss' => $cred['client_email'],
                'scope' => self::SCOPE,
                'aud' => $tokenUrl,
                'iat' => $agora,
                'exp' => $agora + 3600,
            ], (string) $cred['private_key']);

            $resposta = Http::asForm()->acceptJson()->timeout(15)->post($tokenUrl, [
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                'assertion' => $jwt,
            ]);
            $this->ensureSuccess($resposta, 'autenticar a conta de serviço do Firebase');

            $token = (string) $resposta->json('access_token');
            if ($token === '') {
                throw new RuntimeException('O Google não retornou o token da conta de serviço.');
            }

            return $token;
        });
    }

    /** @param array<string, mixed> $claims */
    private function assinarJwt(array $claims, string $chavePrivada): string
    {
        $b64 = fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
        $dados = $b64((string) json_encode(['alg' => 'RS256', 'typ' => 'JWT'])).'.'.$b64((string) json_encode($claims));

        $chave = openssl_pkey_get_private($chavePrivada);
        if ($chave === false || ! openssl_sign($dados, $assinatura, $chave, OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Chave privada da conta de serviço do Firebase inválida.');
        }

        return $dados.'.'.$b64($assinatura);
    }

    /**
     * Credencial em FIREBASE_ADMIN_CREDENTIALS: JSON da conta de serviço, puro
     * ou em base64 (mais fácil de colar como secret de uma linha).
     *
     * @return array{client_email: string, private_key: string, project_id?: string}|null
     */
    private function credenciais(): ?array
    {
        $bruto = trim((string) config('domain_provisioning.firebase.credentials', ''));
        if ($bruto === '') {
            return null;
        }
        $json = str_starts_with($bruto, '{') ? $bruto : (string) base64_decode($bruto, true);
        $dados = json_decode($json, true);

        if (! is_array($dados) || blank($dados['client_email'] ?? null) || blank($dados['private_key'] ?? null)) {
            throw new RuntimeException('FIREBASE_ADMIN_CREDENTIALS não contém uma conta de serviço válida.');
        }

        return $dados;
    }

    private function ensureSuccess(Response $response, string $operacao): void
    {
        if (! $response->successful()) {
            throw new RuntimeException("Não foi possível {$operacao} (HTTP {$response->status()}).");
        }
    }
}

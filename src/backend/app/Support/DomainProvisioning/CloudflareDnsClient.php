<?php

namespace App\Support\DomainProvisioning;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class CloudflareDnsClient
{
    public function ensureCname(string $name, string $content): string
    {
        $path = '/zones/'.rawurlencode($this->required('zone_id')).'/dns_records';
        $listed = $this->client()->get($path, ['type' => 'CNAME', 'name' => $name]);
        $this->ensureSuccess($listed, 'consultar o DNS no Cloudflare');

        $record = $listed->json('result.0');
        $payload = [
            'type' => 'CNAME',
            'name' => $name,
            'content' => $content,
            'ttl' => 1,
            'proxied' => false,
            'comment' => 'Provisionado automaticamente pelo onboarding AW Code',
        ];

        if (is_array($record) && filled($record['id'] ?? null)) {
            $id = (string) $record['id'];
            if (($record['content'] ?? null) === $content && ($record['proxied'] ?? false) === false) {
                return $id;
            }

            $response = $this->client()->put($path.'/'.rawurlencode($id), $payload);
        } else {
            $response = $this->client()->post($path, $payload);
        }

        $this->ensureSuccess($response, 'gravar o CNAME no Cloudflare');
        $id = (string) $response->json('result.id');
        if ($id === '') {
            throw new RuntimeException('Cloudflare não retornou o identificador do registro DNS.');
        }

        return $id;
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl(rtrim($this->required('api_url'), '/'))
            ->withToken($this->required('token'))
            ->acceptJson()
            ->asJson()
            ->timeout(15);
    }

    private function required(string $key): string
    {
        $value = (string) config('domain_provisioning.cloudflare.'.$key, '');
        if ($value === '') {
            throw new RuntimeException('Configuração de provisionamento ausente: cloudflare.'.$key.'.');
        }

        return $value;
    }

    private function ensureSuccess(Response $response, string $operation): void
    {
        if (! $response->successful() || $response->json('success') !== true) {
            throw new RuntimeException("Não foi possível {$operation} (HTTP {$response->status()}).");
        }
    }
}

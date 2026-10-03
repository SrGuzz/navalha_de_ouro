<?php

namespace App\Support\DomainProvisioning;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class NorthflankClient
{
    /** @return array{content:string, verified:bool} */
    public function ensureSubdomain(string $subdomain): array
    {
        $response = $this->client()->get($this->subdomainPath($subdomain));

        if ($response->status() === 404) {
            $response = $this->client()->post($this->subdomainsPath(), [
                'subdomain' => $subdomain,
                'routingMode' => 'paths',
                'cdn' => ['northflank' => ['enabled' => false]],
            ]);
        }

        $this->ensureSuccess($response, 'criar ou consultar o subdomínio no Northflank');

        $content = (string) $response->json('data.content');
        if ($content === '') {
            throw new RuntimeException('Northflank não retornou o destino CNAME do subdomínio.');
        }

        return [
            'content' => $content,
            'verified' => (bool) $response->json('data.verified', false),
        ];
    }

    public function verify(string $subdomain): void
    {
        $current = $this->client()->get($this->subdomainPath($subdomain));
        $this->ensureSuccess($current, 'consultar a verificação do subdomínio');
        if ((bool) $current->json('data.verified', false)) {
            return;
        }

        $response = $this->client()->post($this->subdomainPath($subdomain).'/verify');
        $this->ensureSuccess($response, 'verificar o subdomínio no Northflank');

        $confirmed = $this->client()->get($this->subdomainPath($subdomain));
        $this->ensureSuccess($confirmed, 'confirmar a verificação do subdomínio');
        if (! (bool) $confirmed->json('data.verified', false)) {
            throw new RuntimeException('O DNS ainda não foi reconhecido pelo Northflank.');
        }
    }

    public function assignService(string $subdomain): void
    {
        $response = $this->client()->post($this->subdomainPath($subdomain).'/assign', [
            'projectId' => $this->required('northflank.project_id'),
            'serviceId' => $this->required('northflank.service_id'),
            'portName' => $this->required('northflank.port_name'),
        ]);
        $this->ensureSuccess($response, 'vincular o subdomínio ao serviço no Northflank');
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl(rtrim($this->required('northflank.api_url'), '/'))
            ->withToken($this->required('northflank.token'))
            ->acceptJson()
            ->asJson()
            ->timeout(15);
    }

    private function subdomainsPath(): string
    {
        return '/teams/'.rawurlencode($this->required('northflank.team_id'))
            .'/domains/'.rawurlencode($this->required('northflank.domain')).'/subdomains';
    }

    private function subdomainPath(string $subdomain): string
    {
        return $this->subdomainsPath().'/'.rawurlencode($subdomain);
    }

    private function required(string $key): string
    {
        $value = (string) config('domain_provisioning.'.$key, '');
        if ($value === '') {
            throw new RuntimeException('Configuração de provisionamento ausente: '.$key.'.');
        }

        return $value;
    }

    private function ensureSuccess(Response $response, string $operation): void
    {
        if (! $response->successful()) {
            throw new RuntimeException("Não foi possível {$operation} (HTTP {$response->status()}).");
        }
    }
}

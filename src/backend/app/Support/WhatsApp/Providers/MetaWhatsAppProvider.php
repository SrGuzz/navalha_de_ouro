<?php

namespace App\Support\WhatsApp\Providers;

use App\Support\WhatsApp\Contracts\WhatsAppProvider;
use App\Support\WhatsApp\WhatsAppCredentials;
use App\Support\WhatsApp\WhatsAppResult;
use Illuminate\Support\Facades\Http;

/** Meta Cloud API (WhatsApp Business). */
class MetaWhatsAppProvider implements WhatsAppProvider
{
    public function sendTemplate(WhatsAppCredentials $creds, string $to, string $template, array $params = []): WhatsAppResult
    {
        return $this->send($creds, [
            'messaging_product' => 'whatsapp',
            'to' => $to,
            'type' => 'template',
            'template' => [
                'name' => $template,
                'language' => ['code' => config('whatsapp.language')],
                'components' => $this->components($params),
            ],
        ]);
    }

    public function sendText(WhatsAppCredentials $creds, string $to, string $text): WhatsAppResult
    {
        return $this->send($creds, [
            'messaging_product' => 'whatsapp',
            'to' => $to,
            'type' => 'text',
            'text' => ['body' => $text],
        ]);
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function send(WhatsAppCredentials $creds, array $payload): WhatsAppResult
    {
        $url = rtrim(config('whatsapp.meta.base_url'), '/')
            .'/'.config('whatsapp.meta.api_version')
            .'/'.$creds->phoneNumberId.'/messages';

        try {
            $resp = Http::withToken($creds->accessToken)->asJson()->post($url, $payload);
        } catch (\Throwable $e) {
            return WhatsAppResult::fail('http_exception', $e->getMessage());
        }

        if ($resp->successful()) {
            return WhatsAppResult::ok((string) data_get($resp->json(), 'messages.0.id'));
        }

        return WhatsAppResult::fail(
            (string) data_get($resp->json(), 'error.code', (string) $resp->status()),
            (string) data_get($resp->json(), 'error.message'),
        );
    }

    /**
     * @param  array<int, string>  $params
     * @return array<int, array<string, mixed>>
     */
    private function components(array $params): array
    {
        if ($params === []) {
            return [];
        }

        return [[
            'type' => 'body',
            'parameters' => array_map(fn ($p) => ['type' => 'text', 'text' => (string) $p], $params),
        ]];
    }
}

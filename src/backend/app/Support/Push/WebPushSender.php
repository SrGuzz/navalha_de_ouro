<?php

namespace App\Support\Push;

use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;

/**
 * Envio real (padrão Web Push com VAPID). A notificação é cifrada para cada
 * aparelho: o serviço de entrega não lê o conteúdo.
 */
class WebPushSender implements PushSender
{
    /** @param array<string, mixed> $opcoesHttp repassadas ao Guzzle (os testes injetam um handler) */
    public function __construct(private array $opcoesHttp = []) {}

    public function enviar(iterable $inscricoes, Notificacao $notificacao): array
    {
        $vapid = config('webpush.vapid');
        $webPush = new WebPush(
            ['VAPID' => [
                'subject' => $vapid['subject'],
                'publicKey' => $vapid['public_key'],
                'privateKey' => $vapid['private_key'],
            ]],
            ['TTL' => config('webpush.ttl_seconds'), 'urgency' => 'high', 'topic' => $this->topico($notificacao->tag)],
            config('webpush.timeout_seconds'),
            $this->opcoesHttp,
        );

        $porEndpoint = [];
        foreach ($inscricoes as $inscricao) {
            $porEndpoint[$inscricao->endpoint] = $inscricao->id;
            $webPush->queueNotification(Subscription::create([
                'endpoint' => $inscricao->endpoint,
                'publicKey' => $inscricao->chave_p256dh,
                'authToken' => $inscricao->chave_auth,
                'contentEncoding' => 'aes128gcm',
            ]), $notificacao->payload());
        }

        $resultado = [];
        foreach ($webPush->flush() as $relatorio) {
            $id = $porEndpoint[$relatorio->getEndpoint()] ?? null;
            if ($id === null) {
                continue;
            }
            $resultado[$id] = match (true) {
                $relatorio->isSuccess() => self::ENVIADA,
                $relatorio->isSubscriptionExpired() => self::EXPIRADA,
                default => self::FALHOU,
            };
        }

        return $resultado;
    }

    /** O "Topic" do padrão aceita até 32 caracteres de base64url: substitui a pendente do mesmo horário. */
    private function topico(?string $tag): ?string
    {
        return $tag === null ? null : substr(rtrim(strtr(base64_encode(hash('sha256', $tag, true)), '+/', '-_'), '='), 0, 32);
    }
}

<?php

namespace Tests\Feature;

use App\Enums\WhatsAppMessageStatus;
use App\Models\Scopes\TenantScope;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Fase D.1 — validação obrigatória de X-Hub-Signature-256 no webhook POST.
 * A criptografia fica no middleware VerifyWhatsAppSignature; aqui provamos o
 * comportamento observável (processa só com assinatura válida).
 */
class WhatsAppWebhookSignatureTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'APP_SECRET_TEST';

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('whatsapp.app_secret', self::SECRET);
    }

    /** Uma mensagem enviada, aguardando confirmação de entrega. */
    private function mensagemEnviada(string $providerId): WhatsAppMessage
    {
        return app(CurrentTenant::class)->run($this->tenant, fn () => WhatsAppMessage::create([
            'provider' => 'meta',
            'account_type' => 'platform',
            'provider_message_id' => $providerId,
            'direction' => 'outbound',
            'message_type' => 'template',
            'recipient' => '5511999998888',
            'status' => WhatsAppMessageStatus::Sent,
        ]));
    }

    /**
     * @return array<string, mixed>
     */
    private function payloadStatus(string $id, string $status): array
    {
        return ['entry' => [['changes' => [['value' => [
            'metadata' => ['phone_number_id' => 'PLATFORM_PN'],
            'statuses' => [['id' => $id, 'status' => $status]],
        ]]]]]];
    }

    private function assinar(array $payload, string $secret = self::SECRET): string
    {
        return 'sha256='.hash_hmac('sha256', json_encode($payload), $secret);
    }

    public function test_assinatura_valida_webhook_processado(): void
    {
        $this->mensagemEnviada('wamid.OK');
        $payload = $this->payloadStatus('wamid.OK', 'delivered');

        $this->postJson('/api/webhooks/whatsapp', $payload, [
            'X-Hub-Signature-256' => $this->assinar($payload),
        ])->assertOk();

        $msg = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('provider_message_id', 'wamid.OK')->first();
        $this->assertSame(WhatsAppMessageStatus::Delivered, $msg->status);
        $this->assertNotNull($msg->delivered_at);
    }

    public function test_assinatura_invalida_rejeitada(): void
    {
        $this->mensagemEnviada('wamid.INV');
        $payload = $this->payloadStatus('wamid.INV', 'delivered');

        $this->postJson('/api/webhooks/whatsapp', $payload, [
            'X-Hub-Signature-256' => 'sha256='.hash_hmac('sha256', json_encode($payload), 'segredo-errado'),
        ])->assertForbidden();

        $this->assertNaoProcessado('wamid.INV');
    }

    public function test_assinatura_ausente_rejeitada(): void
    {
        $this->mensagemEnviada('wamid.SEM');
        $payload = $this->payloadStatus('wamid.SEM', 'delivered');

        $this->postJson('/api/webhooks/whatsapp', $payload)->assertForbidden();

        $this->assertNaoProcessado('wamid.SEM');
    }

    public function test_payload_alterado_rejeitado(): void
    {
        $this->mensagemEnviada('wamid.TAMPER');
        $original = $this->payloadStatus('wamid.TAMPER', 'delivered');
        $assinatura = $this->assinar($original);

        // Assinatura do payload original, corpo adulterado depois de assinar.
        $adulterado = $this->payloadStatus('wamid.TAMPER', 'read');

        $this->postJson('/api/webhooks/whatsapp', $adulterado, [
            'X-Hub-Signature-256' => $assinatura,
        ])->assertForbidden();

        $this->assertNaoProcessado('wamid.TAMPER');
    }

    private function assertNaoProcessado(string $providerId): void
    {
        $msg = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('provider_message_id', $providerId)->first();
        $this->assertSame(WhatsAppMessageStatus::Sent, $msg->status);
        $this->assertNull($msg->delivered_at);
        $this->assertNull($msg->read_at);
    }
}

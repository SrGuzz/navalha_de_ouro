<?php

namespace App\Support\WhatsApp;

use App\Enums\WhatsAppMessageStatus;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;

/**
 * Processa o payload do webhook da Meta. Fora do ResolveTenant: o tenant é
 * resolvido AQUI — por phone_number_id (conta própria) ou pela conversa
 * (conta central). Mensagens recebidas são apenas registradas; NUNCA alteram
 * agendamentos (o texto "Cancelar" não cancela nada só pelo telefone).
 */
class WhatsAppWebhookHandler
{
    /**
     * @param  array<string, mixed>  $payload
     */
    public function handle(array $payload): void
    {
        foreach (data_get($payload, 'entry', []) as $entry) {
            foreach (data_get($entry, 'changes', []) as $change) {
                $value = data_get($change, 'value', []);
                $phoneNumberId = data_get($value, 'metadata.phone_number_id');

                foreach (data_get($value, 'statuses', []) as $status) {
                    $this->atualizarStatus($status);
                }

                foreach (data_get($value, 'messages', []) as $mensagem) {
                    $this->registrarRecebida($mensagem, $phoneNumberId);
                }
            }
        }
    }

    /**
     * @param  array<string, mixed>  $status
     */
    private function atualizarStatus(array $status): void
    {
        $id = data_get($status, 'id');
        if (! $id) {
            return;
        }

        // Bypass explícito: procura entre todos os tenants pelo id do provider.
        $mensagem = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('provider_message_id', $id)->first();

        if (! $mensagem) {
            return;
        }

        $novo = match (data_get($status, 'status')) {
            'sent' => WhatsAppMessageStatus::Sent,
            'delivered' => WhatsAppMessageStatus::Delivered,
            'read' => WhatsAppMessageStatus::Read,
            'failed' => WhatsAppMessageStatus::Failed,
            default => null,
        };

        if ($novo === null) {
            return;
        }

        $campos = ['status' => $novo];
        $campos += match ($novo) {
            WhatsAppMessageStatus::Delivered => ['delivered_at' => now()],
            WhatsAppMessageStatus::Read => ['read_at' => now()],
            WhatsAppMessageStatus::Failed => ['failed_at' => now(), 'error_code' => (string) data_get($status, 'errors.0.code')],
            default => [],
        };

        $mensagem->update($campos); // idempotente: reprocessar não gera efeito colateral
    }

    /**
     * @param  array<string, mixed>  $mensagem
     */
    private function registrarRecebida(array $mensagem, ?string $phoneNumberId): void
    {
        $providerId = data_get($mensagem, 'id');
        if (! $providerId) {
            return;
        }

        // Idempotência: mesma mensagem recebida não entra duas vezes.
        $jaExiste = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('provider_message_id', $providerId)->exists();
        if ($jaExiste) {
            return;
        }

        [$tenantId, $accountType] = $this->resolverTenant($mensagem, $phoneNumberId);
        if ($tenantId === null) {
            return; // não atribuível com segurança
        }

        $tenant = Tenant::find($tenantId);
        if (! $tenant) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($mensagem, $providerId, $accountType) {
            WhatsAppMessage::create([
                'provider' => 'meta',
                'account_type' => $accountType,
                'provider_message_id' => $providerId,
                'direction' => 'inbound',
                'message_type' => data_get($mensagem, 'type', 'text'),
                'recipient' => (string) data_get($mensagem, 'from'),
                'status' => WhatsAppMessageStatus::Received,
            ]);
        });
    }

    /**
     * @param  array<string, mixed>  $mensagem
     * @return array{0: ?string, 1: string}
     */
    private function resolverTenant(array $mensagem, ?string $phoneNumberId): array
    {
        // Conta PRÓPRIA: phone_number_id → conta → tenant.
        $conta = WhatsAppAccount::withoutGlobalScope(TenantScope::class)
            ->where('phone_number_id', $phoneNumberId)->first();
        if ($conta) {
            return [$conta->tenant_id, 'tenant'];
        }

        // Conta CENTRAL: usa a conversa mais recente do telefone (contexto).
        $conversa = WhatsAppConversation::withoutGlobalScope(TenantScope::class)
            ->where('phone_number', (string) data_get($mensagem, 'from'))
            ->latest('last_message_at')->first();

        return $conversa ? [$conversa->tenant_id, 'platform'] : [null, 'platform'];
    }
}

<?php

namespace Tests\Feature;

use App\Enums\WhatsAppMessageStatus;
use App\Enums\WhatsAppMode;
use App\Enums\WhatsAppTemplate;
use App\Jobs\SendAppointmentWhatsApp;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Fase D — WhatsApp multi-tenant. O TestCase base cria o Tenant A
 * ("navalhadeouro") e o define como contexto. Tenant B é criado aqui para as
 * garantias de isolamento. Nenhuma chamada real sai: Http::fake intercepta a
 * Meta Cloud API.
 */
class WhatsAppMultiTenantTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantB;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantB = $this->criarTenant('tenant-b', 'tenant-b');

        // Conta central da plataforma (usada no modo padrão "platform").
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        // App Secret para a validação de assinatura do webhook.
        config()->set('whatsapp.app_secret', 'APP_SECRET_TEST');
    }

    /** POST de webhook com assinatura X-Hub-Signature-256 válida. */
    private function postWebhook(string $url, array $payload)
    {
        $assinatura = 'sha256='.hash_hmac('sha256', json_encode($payload), 'APP_SECRET_TEST');

        return $this->postJson($url, $payload, ['X-Hub-Signature-256' => $assinatura]);
    }

    /** Cada envio devolve um id distinto — o índice único (provider, id) proíbe repetição. */
    private function fakeMetaSuccess(): void
    {
        $i = 0;
        Http::fake(function () use (&$i) {
            return Http::response(['messages' => [['id' => 'wamid.'.(++$i)]]], 200);
        });
    }

    private function agendamentoComCliente(Tenant $tenant, string $telefone): Agendamento
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($telefone) {
            $cliente = Cliente::factory()->create(['telefone' => $telefone]);

            return Agendamento::factory()->create([
                'cliente_id' => $cliente->id,
                'cliente_nome' => $cliente->nome,
                'data' => '2030-01-02',
            ]);
        });
    }

    private function contaTenant(Tenant $tenant, string $phoneNumberId, string $token): WhatsAppAccount
    {
        return app(CurrentTenant::class)->run($tenant, fn () => WhatsAppAccount::create([
            'provider' => 'meta',
            'phone_number_id' => $phoneNumberId,
            'access_token' => $token,
            'status' => 'active',
        ]));
    }

    // 1 — Modo platform usa a conta CENTRAL (config), não uma conta de tenant.
    public function test_modo_platform_usa_conta_central(): void
    {
        $this->fakeMetaSuccess();
        $agendamento = $this->agendamentoComCliente($this->tenant, '11999990001');

        $msg = WhatsAppManager::for($this->tenant)
            ->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $agendamento);

        $this->assertSame(WhatsAppMessageStatus::Sent, $msg->status);
        $this->assertSame('platform', $msg->account_type);
        Http::assertSent(fn ($req) => str_contains($req->url(), 'PLATFORM_PN')
            && $req->hasHeader('Authorization', 'Bearer PLATFORM_TOKEN'));
    }

    // 2 — Modo tenant usa a conta PRÓPRIA (whatsapp_accounts), não a central.
    public function test_modo_tenant_usa_conta_propria(): void
    {
        $this->fakeMetaSuccess();
        $this->tenant->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        $this->contaTenant($this->tenant, 'PN_A', 'TOK_A');
        $agendamento = $this->agendamentoComCliente($this->tenant, '11999990002');

        $msg = WhatsAppManager::for($this->tenant)
            ->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $agendamento);

        $this->assertSame('tenant', $msg->account_type);
        Http::assertSent(fn ($req) => str_contains($req->url(), 'PN_A')
            && $req->hasHeader('Authorization', 'Bearer TOK_A'));
        Http::assertNotSent(fn ($req) => str_contains($req->url(), 'PLATFORM_PN'));
    }

    // 3 — Tenant A NUNCA usa a conta do Tenant B.
    public function test_tenant_a_nunca_usa_conta_de_b(): void
    {
        $this->fakeMetaSuccess();
        $this->tenant->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        $this->tenantB->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        $this->contaTenant($this->tenant, 'PN_A', 'TOK_A');
        $this->contaTenant($this->tenantB, 'PN_B', 'TOK_B');

        $agendamento = $this->agendamentoComCliente($this->tenant, '11999990003');
        WhatsAppManager::for($this->tenant)
            ->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $agendamento);

        Http::assertSent(fn ($req) => str_contains($req->url(), 'PN_A'));
        Http::assertNotSent(fn ($req) => str_contains($req->url(), 'PN_B')
            || $req->hasHeader('Authorization', 'Bearer TOK_B'));
    }

    // 4 — O Job restabelece o tenant explicitamente (sem Request/subdomínio).
    public function test_job_preserva_o_tenant(): void
    {
        $this->fakeMetaSuccess();
        $agendamento = $this->agendamentoComCliente($this->tenant, '11999990004');

        // Sem contexto ambiente: o Job precisa restabelecer o do tenant.
        app(CurrentTenant::class)->forget();
        (new SendAppointmentWhatsApp($this->tenant->id, $agendamento->id, WhatsAppTemplate::AppointmentConfirmation))->handle();

        $msg = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('agendamento_id', $agendamento->id)->first();
        $this->assertNotNull($msg);
        $this->assertSame($this->tenant->id, $msg->tenant_id);
        $this->assertSame(WhatsAppMessageStatus::Sent, $msg->status);
    }

    // 5 — Na conta compartilhada, cada mensagem registra o tenant que a originou.
    public function test_conta_compartilhada_registra_tenant_de_origem(): void
    {
        $this->fakeMetaSuccess();
        $agA = $this->agendamentoComCliente($this->tenant, '11999990005');
        $agB = $this->agendamentoComCliente($this->tenantB, '11999990006');

        WhatsAppManager::for($this->tenant)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentReminder, $agA);
        WhatsAppManager::for($this->tenantB)->sendAppointmentTemplate(WhatsAppTemplate::AppointmentReminder, $agB);

        $msgA = WhatsAppMessage::withoutGlobalScope(TenantScope::class)->where('agendamento_id', $agA->id)->first();
        $msgB = WhatsAppMessage::withoutGlobalScope(TenantScope::class)->where('agendamento_id', $agB->id)->first();

        $this->assertSame($this->tenant->id, $msgA->tenant_id);
        $this->assertSame($this->tenantB->id, $msgB->tenant_id);
        $this->assertSame('platform', $msgA->account_type);
        $this->assertSame('platform', $msgB->account_type);
    }

    // 6 — Webhook de conta própria resolve o tenant pelo phone_number_id.
    public function test_webhook_conta_propria_resolve_tenant(): void
    {
        $this->tenantB->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        $this->contaTenant($this->tenantB, 'PN_B', 'TOK_B');

        $this->postWebhook('/api/webhooks/whatsapp', $this->payloadRecebida('PN_B', 'wamid.IN6', '5511988887777'))
            ->assertOk();

        $msg = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('provider_message_id', 'wamid.IN6')->first();
        $this->assertNotNull($msg);
        $this->assertSame($this->tenantB->id, $msg->tenant_id);
        $this->assertSame('inbound', $msg->direction);
    }

    // 7 — Webhook central NÃO passa pelo ResolveTenant (subdomínio inexistente responde 200).
    public function test_webhook_central_independe_de_resolve_tenant(): void
    {
        app(CurrentTenant::class)->forget();

        $this->postWebhook(
            'http://naoexiste.'.config('tenant.domain').'/api/webhooks/whatsapp',
            $this->payloadStatus('wamid.SEM', 'delivered'),
        )->assertOk();
    }

    // 8 — Mensagem recebida NUNCA altera agendamento (nem do próprio tenant).
    public function test_mensagem_recebida_nao_altera_agendamento(): void
    {
        $this->tenantB->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        $this->contaTenant($this->tenantB, 'PN_B', 'TOK_B');

        $agendamento = app(CurrentTenant::class)->run($this->tenantB, fn () => Agendamento::create([
            'id' => 'agb', 'barbeiro_id' => $this->barbeiroId(), 'servico_nome' => 'Corte', 'data' => '2030-01-01',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado',
        ]));

        // Texto "Cancelar" não deve cancelar nada.
        $payload = $this->payloadRecebida('PN_B', 'wamid.IN8', '5511977776666');
        $payload['entry'][0]['changes'][0]['value']['messages'][0]['text']['body'] = 'Cancelar';

        $this->postWebhook('/api/webhooks/whatsapp', $payload)->assertOk();

        $status = app(CurrentTenant::class)->run($this->tenantB, fn () => Agendamento::find('agb')->status);
        $this->assertSame('agendado', $status);
    }

    // 9 — O access_token nunca é serializado (respostas/logs) e fica cifrado em repouso.
    public function test_access_token_nao_e_serializado(): void
    {
        $conta = $this->contaTenant($this->tenant, 'PN_SEC', 'SECRET_TOKEN');

        $this->assertArrayNotHasKey('access_token', $conta->toArray());
        $this->assertStringNotContainsString('SECRET_TOKEN', $conta->toJson());

        // Cifrado no banco...
        $raw = DB::table('whatsapp_accounts')->where('id', $conta->id)->value('access_token');
        $this->assertNotSame('SECRET_TOKEN', $raw);
        // ...mas utilizável pela aplicação.
        $this->assertSame('SECRET_TOKEN', $conta->fresh()->access_token);
    }

    // 10 — Falha da Meta é registrada (status Failed + error_code).
    public function test_falha_da_meta_e_registrada(): void
    {
        Http::fake(fn () => Http::response(['error' => ['code' => 131047, 'message' => 'Re-engagement']], 400));
        $agendamento = $this->agendamentoComCliente($this->tenant, '11999990010');

        $msg = WhatsAppManager::for($this->tenant)
            ->sendAppointmentTemplate(WhatsAppTemplate::AppointmentConfirmation, $agendamento);

        $this->assertSame(WhatsAppMessageStatus::Failed, $msg->status);
        $this->assertSame('131047', $msg->error_code);
        $this->assertNull($msg->provider_message_id);
    }

    // 11 — Webhook idempotente: a mesma mensagem recebida não entra duas vezes.
    public function test_webhook_duplicado_e_idempotente(): void
    {
        $this->tenantB->update(['whatsapp_mode' => WhatsAppMode::Tenant]);
        $this->contaTenant($this->tenantB, 'PN_B', 'TOK_B');

        $payload = $this->payloadRecebida('PN_B', 'wamid.DUP', '5511966665555');
        $this->postWebhook('/api/webhooks/whatsapp', $payload)->assertOk();
        $this->postWebhook('/api/webhooks/whatsapp', $payload)->assertOk();

        $total = WhatsAppMessage::withoutGlobalScope(TenantScope::class)
            ->where('provider_message_id', 'wamid.DUP')->count();
        $this->assertSame(1, $total);
    }

    /**
     * @return array<string, mixed>
     */
    private function payloadRecebida(string $phoneNumberId, string $id, string $from): array
    {
        return ['entry' => [['changes' => [['value' => [
            'metadata' => ['phone_number_id' => $phoneNumberId],
            'messages' => [[
                'id' => $id, 'from' => $from, 'type' => 'text', 'text' => ['body' => 'Oi'],
            ]],
        ]]]]]];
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
}

<?php

use App\Http\Controllers\Api\GoogleAuthController;
use App\Http\Controllers\Api\PaymentWebhookController;
use App\Http\Controllers\Api\SaasBillingWebhookController;
use App\Http\Controllers\Api\WhatsAppWebhookController;
use App\Http\Middleware\VerifyAsaasAccountWebhook;
use App\Http\Middleware\VerifyAsaasSaasWebhook;
use App\Http\Middleware\VerifyAsaasWebhook;
use App\Http\Middleware\VerifyWhatsAppSignature;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Rotas GLOBAIS (webhooks / callbacks) — SEM ResolveTenant.
|--------------------------------------------------------------------------
| O redirect_uri do Google é único; o tenant viaja no `state` assinado e é
| resolvido dentro do próprio controller. Futuros webhooks de pagamento
| (que trazem o tenant no payload/assinatura) entram aqui.
*/
Route::get('/auth/google/callback', [GoogleAuthController::class, 'callback']);

// Webhook da Meta (WhatsApp Cloud API): conta central única, tenant resolvido
// no payload. GET = handshake de verificação (hub.verify_token); POST = status +
// mensagens, protegido pela validação obrigatória de X-Hub-Signature-256.
Route::get('/webhooks/whatsapp', [WhatsAppWebhookController::class, 'verify']);
Route::post('/webhooks/whatsapp', [WhatsAppWebhookController::class, 'handle'])
    ->middleware([VerifyWhatsAppSignature::class, 'throttle:webhook']);

// Webhook de pagamentos (Asaas): global, tenant resolvido pelo próprio pagamento.
// Autenticado pelo header asaas-access-token (fonte da verdade do status).
Route::post('/webhooks/payments/asaas', [PaymentWebhookController::class, 'asaas'])
    ->middleware([VerifyAsaasWebhook::class, 'throttle:webhook']);

// Conta Asaas conectada pelo dono: URL e token próprios da conta, cadastrados
// automaticamente na conexão (AsaasAccountConnector). O evento só alcança a
// barbearia dona da conta.
Route::post('/webhooks/payments/asaas/{conta}', [PaymentWebhookController::class, 'asaasConta'])
    ->middleware([VerifyAsaasAccountWebhook::class, 'throttle:webhook']);

// Webhook de BILLING SaaS (conta Asaas da plataforma) — domínio SEPARADO do
// webhook de pagamentos das barbearias. Entidade resolvida pelo payload.
Route::post('/webhooks/saas-billing/asaas', [SaasBillingWebhookController::class, 'asaas'])
    ->middleware([VerifyAsaasSaasWebhook::class, 'throttle:webhook']);

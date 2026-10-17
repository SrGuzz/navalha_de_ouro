<?php

use App\Http\Controllers\Api\Platform\DashboardController;
use App\Http\Controllers\Api\Platform\OrganizationConfigCopyController;
use App\Http\Controllers\Api\Platform\OrganizationController;
use App\Http\Controllers\Api\Platform\OrganizationLoginController;
use App\Http\Controllers\Api\Platform\OrganizationReportAccessController;
use App\Http\Controllers\Api\Platform\PaymentObservabilityController;
use App\Http\Controllers\Api\Platform\PlatformAdminController;
use App\Http\Controllers\Api\Platform\PlatformAuditController;
use App\Http\Controllers\Api\Platform\PlatformAuthController;
use App\Http\Controllers\Api\Platform\SaasInvoiceController;
use App\Http\Controllers\Api\Platform\SaasPlanController;
use App\Http\Controllers\Api\Platform\SaasSubscriptionController;
use App\Http\Controllers\Api\Platform\TenantController;
use App\Http\Controllers\Api\Platform\WhatsAppMonitorController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Rotas da PLATAFORMA (app.meudominio.com.br) — SEM ResolveTenant.
|--------------------------------------------------------------------------
| Contexto global (CurrentTenant vazio). Login exige platform_admin; as demais
| exigem Sanctum + EnsurePlatformAdmin. Prefixo aplicado no bootstrap: /api/platform.
*/
Route::post('/auth/login', [PlatformAuthController::class, 'login'])
    ->middleware('throttle:platform-login');

Route::middleware(['auth:sanctum', 'platform_admin'])->group(function () {
    Route::get('/auth/me', [PlatformAuthController::class, 'me']);
    Route::post('/auth/logout', [PlatformAuthController::class, 'logout']);

    Route::get('/dashboard', [DashboardController::class, 'index']);
    Route::get('/dashboard/series', [DashboardController::class, 'series']);

    // Gestão de tenants (sem DELETE — ciclo de vida por status).
    Route::get('/tenants', [TenantController::class, 'index']);
    Route::post('/tenants', [TenantController::class, 'store']);
    Route::get('/tenants/{tenant}', [TenantController::class, 'show']);
    Route::patch('/tenants/{tenant}', [TenantController::class, 'update']);
    Route::post('/tenants/{tenant}/activate', [TenantController::class, 'activate']);
    Route::post('/tenants/{tenant}/suspend', [TenantController::class, 'suspend']);
    Route::post('/tenants/{tenant}/provisioning/retry', [TenantController::class, 'retryProvisioning']);

    // Billing SaaS por tenant (usa o SaasBillingManager — regra + Asaas + auditoria).
    Route::get('/tenants/{tenant}/billing', [SaasSubscriptionController::class, 'tenant']);
    Route::post('/tenants/{tenant}/subscription', [SaasSubscriptionController::class, 'subscribe']);
    Route::post('/tenants/{tenant}/subscription/change-plan', [SaasSubscriptionController::class, 'changePlan']);
    Route::post('/tenants/{tenant}/subscription/contracted-price', [SaasSubscriptionController::class, 'precoCombinado']);
    Route::post('/tenants/{tenant}/extra-invoices', [SaasSubscriptionController::class, 'cobrancaExtra']);
    Route::post('/saas-invoices/{saasInvoice}/cancel-extra', [SaasSubscriptionController::class, 'cancelarCobrancaExtra']);
    Route::post('/tenants/{tenant}/subscription/grant-trial', [SaasSubscriptionController::class, 'grantTrial']);
    Route::post('/tenants/{tenant}/subscription/suspend', [SaasSubscriptionController::class, 'suspend']);
    Route::post('/tenants/{tenant}/subscription/reactivate', [SaasSubscriptionController::class, 'reactivate']);

    // Redes de barbearias (organização → unidades). Sem exclusão física.
    Route::get('/organizations', [OrganizationController::class, 'index']);
    Route::post('/organizations', [OrganizationController::class, 'store']);
    Route::get('/organizations/{organization}', [OrganizationController::class, 'show']);
    Route::patch('/organizations/{organization}', [OrganizationController::class, 'update']);
    Route::post('/organizations/{organization}/units', [OrganizationController::class, 'attach']);
    Route::delete('/organizations/{organization}/units/{tenant}', [OrganizationController::class, 'detach']);
    Route::post('/organizations/{organization}/units/{tenant}/cobertura', [OrganizationController::class, 'cobertura']);
    Route::get('/organizations/{organization}/login-gestores', [OrganizationLoginController::class, 'index']);
    Route::post('/organizations/{organization}/login-gestores', [OrganizationLoginController::class, 'store']);
    Route::get('/organizations/{organization}/login-gestores/usuarios', [OrganizationLoginController::class, 'usuarios']);
    Route::get('/organizations/{organization}/login-gestores/{gestor}', [OrganizationLoginController::class, 'show']);
    Route::post('/organizations/{organization}/login-gestores/{gestor}/vinculos', [OrganizationLoginController::class, 'vincular']);
    Route::delete('/organizations/{organization}/login-gestores/{gestor}/vinculos/{vinculo}', [OrganizationLoginController::class, 'revogar']);
    // Copiar configurações da matriz para filiais (prévia ou aplicar) e acesso ao consolidado.
    Route::post('/organizations/{organization}/copiar-configuracoes', [OrganizationConfigCopyController::class, 'store'])->middleware('throttle:30,1');
    Route::get('/organizations/{organization}/acessos-consolidado', [OrganizationReportAccessController::class, 'index']);
    Route::post('/organizations/{organization}/acessos-consolidado', [OrganizationReportAccessController::class, 'store']);
    Route::delete('/organizations/{organization}/acessos-consolidado/{user}', [OrganizationReportAccessController::class, 'destroy']);

    // Planos SaaS (CRUD sem exclusão física).
    Route::get('/saas-plans', [SaasPlanController::class, 'index']);
    Route::post('/saas-plans', [SaasPlanController::class, 'store']);
    Route::get('/saas-plans/{saasPlan}', [SaasPlanController::class, 'show']);
    Route::patch('/saas-plans/{saasPlan}', [SaasPlanController::class, 'update']);
    Route::post('/saas-plans/{saasPlan}/toggle', [SaasPlanController::class, 'toggle']);

    // Assinaturas + faturas (leitura; status financeiro vem do provider).
    Route::get('/saas-subscriptions', [SaasSubscriptionController::class, 'index']);
    Route::get('/saas-subscriptions/delinquentes', [SaasSubscriptionController::class, 'delinquentes']);
    Route::get('/saas-invoices', [SaasInvoiceController::class, 'index']);
    Route::get('/saas-invoices/{saasInvoice}', [SaasInvoiceController::class, 'show']);
    // Disponibilizar PIX/boleto numa fatura em aberto (mesma cobrança; cartão só pelo dono).
    Route::post('/saas-invoices/{saasInvoice}/payment-method', [SaasInvoiceController::class, 'paymentMethod'])->middleware('throttle:10,1');

    // Observabilidade dos pagamentos dos clientes (Fase E) — separado de faturas SaaS.
    Route::get('/payments', [PaymentObservabilityController::class, 'index']);

    // Monitoramento de WhatsApp (sem expor tokens).
    Route::get('/whatsapp/overview', [WhatsAppMonitorController::class, 'overview']);
    Route::get('/whatsapp/messages', [WhatsAppMonitorController::class, 'messages']);

    // Platform admins.
    Route::get('/platform-admins', [PlatformAdminController::class, 'index']);
    Route::post('/platform-admins', [PlatformAdminController::class, 'store']);
    Route::post('/platform-admins/{user}/toggle', [PlatformAdminController::class, 'toggle']);

    // Auditoria administrativa.
    Route::get('/audit-logs', [PlatformAuditController::class, 'index']);
});

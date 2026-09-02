<?php

use App\Http\Controllers\Api\AgendamentoController;
use App\Http\Controllers\Api\AssinanteController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\AvaliacaoController;
use App\Http\Controllers\Api\BarbeariaController;
use App\Http\Controllers\Api\BarbeiroController;
use App\Http\Controllers\Api\BillingController;
use App\Http\Controllers\Api\ClienteAuthController;
use App\Http\Controllers\Api\ClienteController;
use App\Http\Controllers\Api\ComandaController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\GoogleAuthController;
use App\Http\Controllers\Api\PaymentController;
use App\Http\Controllers\Api\PhoneVerificationController;
use App\Http\Controllers\Api\PlanoController;
use App\Http\Controllers\Api\ProdutoController;
use App\Http\Controllers\Api\ScheduleExceptionController;
use App\Http\Controllers\Api\ServicoController;
use App\Http\Controllers\Api\TenantReadinessController;
use App\Http\Controllers\Api\TenantSettingsController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Rotas TENANT (subdomínio) — resolvidas pelo ResolveTenant (ver bootstrap).
|--------------------------------------------------------------------------
| Tudo aqui roda no contexto de um tenant (barbearia). O SPA consome estes
| endpoints (contrato em src/frontend).
*/
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:login');

// "Esqueci a senha" do painel (equipe/dono) — link por e-mail, escopado ao tenant.
Route::post('/auth/password/forgot', [AuthController::class, 'forgotPassword'])->middleware('throttle:login');
Route::post('/auth/password/reset', [AuthController::class, 'resetPassword'])->middleware('throttle:login');

// Login e auto-cadastro da área do cliente (e-mail ou telefone + senha).
Route::post('/auth/cliente/login', [ClienteAuthController::class, 'login'])->middleware('throttle:login');
Route::post('/auth/cliente/registrar', [ClienteAuthController::class, 'registrar'])->middleware('throttle:login');

// "Esqueci a senha" da área do cliente — link por e-mail, escopado ao tenant.
Route::post('/auth/cliente/password/forgot', [ClienteAuthController::class, 'forgotPassword'])->middleware('throttle:login');
Route::post('/auth/cliente/password/reset', [ClienteAuthController::class, 'resetPassword'])->middleware('throttle:login');

// Verificação de telefone por OTP (conta central da plataforma).
Route::post('/phone-verification/send', [PhoneVerificationController::class, 'send'])->middleware('throttle:otp');
Route::post('/phone-verification/verify', [PhoneVerificationController::class, 'verify'])->middleware('throttle:otp');

// Billing do tenant (self-service). Acessível mesmo com assinatura suspensa
// (whitelist do CheckTenantSubscription), para o tenant poder se regularizar.
Route::get('/billing', [BillingController::class, 'show']);

// Google OAuth: status e início ficam no contexto do tenant (subdomínio).
// O CALLBACK é global (routes/webhooks.php), pois o redirect_uri é único.
Route::get('/auth/google/status', [GoogleAuthController::class, 'status']);
Route::get('/auth/google/redirect', [GoogleAuthController::class, 'redirect']);

// Dados e expediente da unidade.
Route::get('/barbearia', [BarbeariaController::class, 'show']);
Route::get('/barbeiros', [BarbeiroController::class, 'index']);
Route::get('/servicos', [ServicoController::class, 'index']);
Route::get('/planos', [PlanoController::class, 'index']);

// Fluxo de agendamento público.
Route::get('/agendamentos', [AgendamentoController::class, 'index']);
// Horários disponíveis calculados no backend (fonte da verdade).
Route::get('/agendamentos/disponibilidade', [AgendamentoController::class, 'disponibilidade'])
    ->middleware('throttle:availability');
Route::post('/agendamentos', [AgendamentoController::class, 'store'])->middleware('throttle:booking');
Route::patch('/agendamentos/{agendamento}', [AgendamentoController::class, 'update']);
Route::delete('/agendamentos/{agendamento}', [AgendamentoController::class, 'destroy']);

// Pagamentos (cliente → barbearia): cobrança PIX de um agendamento e status.
// O status só muda por webhook; o show é polling do "aguardando pagamento".
Route::post('/agendamentos/{agendamento}/pagamentos', [PaymentController::class, 'store']);
Route::get('/pagamentos/{payment}', [PaymentController::class, 'show']);

// Conta do cliente: perfil, assinatura e avaliação.
Route::get('/clientes/{cliente}', [ClienteController::class, 'show']);
Route::patch('/clientes/{cliente}', [ClienteController::class, 'update']);
Route::get('/assinantes', [AssinanteController::class, 'index']);
Route::get('/avaliacoes/destaques', [AvaliacaoController::class, 'destaques']);
Route::get('/avaliacoes', [AvaliacaoController::class, 'index']);
Route::post('/avaliacoes', [AvaliacaoController::class, 'store']);

/*
|--------------------------------------------------------------------------
| Autenticadas (Sanctum) — contexto do tenant
|--------------------------------------------------------------------------
*/
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/auth/cliente/me', [ClienteAuthController::class, 'me']);
    Route::patch('/auth/cliente/me', [ClienteAuthController::class, 'atualizarPerfil']);
    Route::post('/auth/cliente/logout', [ClienteAuthController::class, 'logout']);
});

/*
| Operação do painel do tenant — abertas nesta demo para o SPA consumir sem
| login; em produção, proteger por auth:sanctum + role.
*/
Route::patch('/barbearia', [BarbeariaController::class, 'update']);

// Prontidão do tenant (deriva dos dados) — alimenta "Primeiros passos".
Route::get('/tenant/readiness', [TenantReadinessController::class, 'index']);

// Configurações do tenant: regras de agendamento, pagamento e WhatsApp.
Route::get('/configuracoes/agendamento', [TenantSettingsController::class, 'agendamento']);
Route::patch('/configuracoes/agendamento', [TenantSettingsController::class, 'atualizarAgendamento']);
Route::get('/configuracoes/pagamento', [TenantSettingsController::class, 'pagamento']);
Route::patch('/configuracoes/pagamento', [TenantSettingsController::class, 'atualizarPagamento']);
Route::get('/configuracoes/whatsapp', [TenantSettingsController::class, 'whatsapp']);
Route::patch('/configuracoes/whatsapp', [TenantSettingsController::class, 'atualizarWhatsapp']);

// Exceções de agenda (folga/férias/feriado/bloqueio/ausência).
Route::get('/schedule-exceptions', [ScheduleExceptionController::class, 'index']);
Route::post('/schedule-exceptions', [ScheduleExceptionController::class, 'store']);
Route::delete('/schedule-exceptions/{scheduleException}', [ScheduleExceptionController::class, 'destroy']);

Route::get('/dashboard', [DashboardController::class, 'index']);
Route::get('/clientes', [ClienteController::class, 'index']);
Route::post('/clientes', [ClienteController::class, 'store']);

Route::post('/servicos', [ServicoController::class, 'store']);
Route::patch('/servicos/{servico}', [ServicoController::class, 'update']);

Route::post('/barbeiros', [BarbeiroController::class, 'store']);
Route::patch('/barbeiros/{barbeiro}', [BarbeiroController::class, 'update']);

Route::post('/planos', [PlanoController::class, 'store']);
Route::patch('/planos/{plano}', [PlanoController::class, 'update']);

Route::patch('/assinantes/{assinante}', [AssinanteController::class, 'update']);

Route::get('/produtos', [ProdutoController::class, 'index']);
Route::patch('/produtos/{produto}', [ProdutoController::class, 'update']);

Route::get('/usuarios', [UserController::class, 'index']);
Route::post('/usuarios', [UserController::class, 'store']);
Route::patch('/usuarios/{user}', [UserController::class, 'update']);

Route::get('/comandas', [ComandaController::class, 'index']);
Route::patch('/comandas/{comanda}', [ComandaController::class, 'update']);

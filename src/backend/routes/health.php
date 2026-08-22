<?php

use App\Http\Controllers\Api\HealthController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Health checks — globais (sem ResolveTenant, sem auth).
|--------------------------------------------------------------------------
| liveness: o processo responde. readiness: dependências (banco/cache) ok.
| Não expõem dados sensíveis. Usados por proxy/monitoração.
*/
Route::get('/health', [HealthController::class, 'live']);
Route::get('/health/ready', [HealthController::class, 'ready']);

// Diagnóstico de proxy/headers (validação no Koyeb real). Desabilitado a menos
// que DIAGNOSTICS_TOKEN esteja setado; exige header X-Diagnostics-Token.
Route::get('/diagnostics/request', [HealthController::class, 'requestInfo']);

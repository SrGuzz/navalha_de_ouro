<?php

use App\Http\Controllers\Api\GoogleAuthController;
use App\Http\Controllers\Api\Onboarding\AcessoBarbeariaController;
use App\Http\Controllers\Api\Onboarding\OnboardingController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Onboarding PÚBLICO — SEM ResolveTenant (o cadastro ocorre antes do tenant).
|--------------------------------------------------------------------------
| CurrentTenant vazio é o esperado. Rate limiting protege as rotas públicas
| contra abuso; a etapa mais sensível (register/OTP) tem limites mais estritos.
*/
Route::middleware('throttle:30,1')->group(function () {
    Route::get('/onboarding/plans', [OnboardingController::class, 'plans']);
    Route::get('/onboarding/terms', [OnboardingController::class, 'terms']);
    Route::post('/onboarding/subdomain/check', [OnboardingController::class, 'checkSubdomain']);

    // Provider ativo de verificação (fonte única para o frontend saber se usa o
    // SDK do Firebase ou o OTP do backend, e qual o canal a exibir).
    Route::get('/onboarding/phone/config', [OnboardingController::class, 'phoneConfig']);
    Route::post('/onboarding/phone/diagnostic', [OnboardingController::class, 'phoneDiagnostic'])->middleware('throttle:30,1');
    Route::post('/onboarding/phone/send', [OnboardingController::class, 'phoneSend'])->middleware('throttle:8,1');
    Route::post('/onboarding/phone/verify', [OnboardingController::class, 'phoneVerify'])->middleware('throttle:15,1');

    // Confirmação do e-mail do dono: checagem RFC/DNS, envio e conferência do código.
    Route::post('/onboarding/email/check', [OnboardingController::class, 'emailCheck'])->middleware('throttle:20,1');
    Route::post('/onboarding/phone/check', [OnboardingController::class, 'phoneCheck'])->middleware('throttle:20,1');
    Route::post('/onboarding/document/check', [OnboardingController::class, 'documentCheck'])->middleware('throttle:20,1');
    Route::post('/onboarding/email/send', [OnboardingController::class, 'emailSend'])->middleware('throttle:6,1');
    Route::post('/onboarding/email/verify', [OnboardingController::class, 'emailVerify'])->middleware('throttle:15,1');

    Route::post('/onboarding/register', [OnboardingController::class, 'register'])->middleware('throttle:10,1');
    Route::get('/onboarding/provisioning/{token}', [OnboardingController::class, 'provisioningStatus'])
        ->where('token', '[A-Za-z0-9]{64}');
    Route::post('/onboarding/handoff', [OnboardingController::class, 'handoff'])->middleware('throttle:15,1');

    // Cadastro com o Google: preenche nome e e-mail já confirmado.
    Route::get('/onboarding/google/status', [GoogleAuthController::class, 'status']);
    Route::get('/onboarding/google/redirect', [GoogleAuthController::class, 'redirectCadastro'])->middleware('throttle:20,1');
    Route::post('/onboarding/google/handoff', [GoogleAuthController::class, 'handoffCadastro'])->middleware('throttle:20,1');

    // Dono entrando pelo site da AW Code: encontra o painel da barbearia dele.
    Route::get('/onboarding/barbearias/{subdomain}', [AcessoBarbeariaController::class, 'buscar'])
        ->where('subdomain', '[A-Za-z0-9-]{1,63}')->middleware('throttle:20,1');
    Route::post('/onboarding/lembrar-acesso', [AcessoBarbeariaController::class, 'lembrar'])->middleware('throttle:5,1');
});

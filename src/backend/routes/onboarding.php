<?php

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

    Route::post('/onboarding/phone/send', [OnboardingController::class, 'phoneSend'])->middleware('throttle:8,1');
    Route::post('/onboarding/phone/verify', [OnboardingController::class, 'phoneVerify'])->middleware('throttle:15,1');

    Route::post('/onboarding/register', [OnboardingController::class, 'register'])->middleware('throttle:10,1');
    Route::post('/onboarding/handoff', [OnboardingController::class, 'handoff'])->middleware('throttle:15,1');
});

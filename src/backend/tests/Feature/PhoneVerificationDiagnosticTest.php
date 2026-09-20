<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Mockery;
use Tests\TestCase;

class PhoneVerificationDiagnosticTest extends TestCase
{
    use RefreshDatabase;

    public function test_registra_diagnostico_sanitizado_sem_telefone_completo(): void
    {
        Log::spy();

        $this->postJson('/api/onboarding/phone/diagnostic', [
            'event' => 'send_failed',
            'errorCode' => 'auth/too-many-requests',
            'ddd' => '31',
            'phoneLast4' => '3664',
            'carrier' => 'vivo',
            'clientOccurredAt' => now()->toIso8601String(),
            // Mesmo que um cliente malicioso acrescente o telefone, o serviço
            // usa apenas a lista validada de campos seguros acima.
            'phone' => '31998663664',
        ])->assertOk()->assertJson(['ok' => true]);

        Log::shouldHaveReceived('info')->once()->with(
            'phone_verification.client',
            Mockery::on(function (array $context): bool {
                $serialized = json_encode($context);

                return $context['context'] === 'onboarding'
                    && $context['ddd'] === '31'
                    && $context['phone_last4'] === '3664'
                    && $context['carrier'] === 'vivo'
                    && ! str_contains((string) $serialized, '31998663664');
            }),
        );
    }

    public function test_rejeita_codigo_de_erro_nao_sanitizado(): void
    {
        $this->postJson('/api/onboarding/phone/diagnostic', [
            'event' => 'send_failed',
            'errorCode' => 'mensagem livre com telefone 31998663664',
            'ddd' => '31',
            'phoneLast4' => '3664',
            'carrier' => 'nao_informada',
            'clientOccurredAt' => now()->toIso8601String(),
        ])->assertStatus(422)->assertJsonValidationErrorFor('errorCode');
    }
}

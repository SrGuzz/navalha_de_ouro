<?php

namespace App\Support\PhoneVerification;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Registra telemetria mínima do Firebase sem receber nem persistir o telefone
 * completo. Os dados servem para correlacionar tentativas com o Identity
 * Toolkit e com o suporte do Firebase.
 */
class PhoneVerificationDiagnostics
{
    public function record(Request $request, string $context): JsonResponse
    {
        $data = $request->validate([
            'event' => ['required', Rule::in([
                'send_accepted', 'send_failed', 'verify_succeeded', 'verify_failed',
            ])],
            'errorCode' => ['nullable', 'string', 'max:100', 'regex:/^[a-z0-9_\/-]+$/i'],
            'ddd' => ['required', 'digits:2'],
            'phoneLast4' => ['required', 'digits:4'],
            'carrier' => ['nullable', Rule::in([
                'vivo', 'tim', 'claro', 'algar', 'outra', 'nao_informada',
            ])],
            'clientOccurredAt' => ['required', 'date'],
        ]);

        $ip = (string) ($request->ip() ?? 'unknown');
        $key = (string) config('app.key');

        Log::info('phone_verification.client', [
            'diagnostic_id' => (string) Str::uuid(),
            'context' => $context,
            'provider' => (string) config('phone_verification.provider'),
            'event' => $data['event'],
            'error_code' => $data['errorCode'] ?? null,
            'country' => 'BR',
            'ddd' => $data['ddd'],
            'phone_last4' => $data['phoneLast4'],
            'carrier' => $data['carrier'] ?? 'nao_informada',
            'client_occurred_at' => $data['clientOccurredAt'],
            'server_occurred_at' => now()->toIso8601String(),
            'ip_hash' => hash_hmac('sha256', $ip, $key),
        ]);

        return response()->json(['ok' => true]);
    }
}

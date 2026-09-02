<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaymentResource;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentManager;
use App\Support\Payments\PaymentNeedsDocumentException;
use App\Support\Payments\PaymentNotConfiguredException;
use Illuminate\Validation\ValidationException;

/**
 * Cobrança PIX de um agendamento e consulta de status. O status NUNCA é definido
 * pelo frontend — só o webhook (fonte da verdade) muda para `paid`.
 */
class PaymentController extends Controller
{
    public function store(Agendamento $agendamento)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();

        if (! $tenant->online_payment_enabled) {
            throw ValidationException::withMessages(['pagamento' => 'Pagamento online não está habilitado para esta barbearia.']);
        }

        try {
            $payment = PaymentManager::for($tenant)->createPixPayment($agendamento);
        } catch (PaymentNeedsDocumentException) {
            throw ValidationException::withMessages([
                'cpf' => 'Informe seu CPF no seu perfil para pagar com PIX.',
            ]);
        } catch (PaymentNotConfiguredException) {
            return response()->json(['message' => 'Recebimento não configurado para esta barbearia.'], 503);
        }

        if ($payment->status === PaymentStatus::Failed) {
            return response()->json(['message' => 'Não foi possível gerar a cobrança agora. Tente novamente.'], 502);
        }

        return (new PaymentResource($payment))->response()->setStatusCode(201);
    }

    public function show(Payment $payment)
    {
        return new PaymentResource($payment);
    }
}

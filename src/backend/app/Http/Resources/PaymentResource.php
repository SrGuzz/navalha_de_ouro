<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Saída pública de um pagamento. Expõe só o necessário para o cliente pagar e
 * acompanhar — nunca credenciais, tokens ou dados do provider além do PIX.
 *
 * @mixin \App\Models\Payment
 */
class PaymentResource extends JsonResource
{
    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'agendamentoId' => $this->agendamento_id,
            'status' => $this->status->value,
            'method' => $this->method->value,
            'amount' => $this->amount,
            'pixPayload' => $this->pix_payload,   // copia e cola
            'pixQrCode' => $this->pix_qr_code,    // imagem base64 do QR
            'expiresAt' => optional($this->expires_at)->toIso8601String(),
            'paidAt' => optional($this->paid_at)->toIso8601String(),
        ];
    }
}

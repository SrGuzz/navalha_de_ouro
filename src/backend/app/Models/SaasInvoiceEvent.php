<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Histórico de uma fatura SaaS: emissão, trocas de forma de pagamento,
 * tentativas no cartão e confirmação pelo provider. Domínio de plataforma
 * (consultado por saas_invoice_id). Nunca guarda dados sensíveis de cartão.
 */
class SaasInvoiceEvent extends Model
{
    use HasStringId;

    public const UPDATED_AT = null;

    protected $table = 'saas_invoice_events';

    protected $fillable = [
        'id', 'tenant_id', 'saas_invoice_id', 'type', 'from_method', 'to_method',
        'card_brand', 'card_last4', 'actor_type', 'actor_id', 'message', 'created_at',
    ];

    protected $casts = ['created_at' => 'datetime'];

    /**
     * @param  array<string, mixed>  $dados
     */
    public static function registrar(SaasInvoice $invoice, string $tipo, array $dados = []): self
    {
        return self::create(array_merge([
            'tenant_id' => $invoice->tenant_id,
            'saas_invoice_id' => $invoice->id,
            'type' => $tipo,
            'created_at' => now(),
        ], array_intersect_key($dados, array_flip([
            'from_method', 'to_method', 'card_brand', 'card_last4', 'actor_type', 'actor_id', 'message',
        ]))));
    }
}

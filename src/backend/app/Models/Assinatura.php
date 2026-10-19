<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Assinatura extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'plano_id', 'benefit_version_id',
        'contracted_price', 'billing_cycle',
        'status', 'uso_ciclo_label', 'proxima_cobranca', 'provider',
        'provider_subscription_id', 'customer_card_id', 'next_due_date', 'canceled_at',
        'ciclo_pago_em', 'ciclo_pagamento_id', 'ciclo_pago_ate',
    ];

    protected $casts = [
        'next_due_date' => 'date:Y-m-d',
        // Data da cobrança confirmada que abriu o ciclo de uso atual.
        'ciclo_pago_em' => 'date:Y-m-d',
        // Fim (exclusivo) do período pago por essa cobrança, com o ciclo cobrado.
        'ciclo_pago_ate' => 'date:Y-m-d',
        'contracted_price' => 'decimal:2',
        'canceled_at' => 'datetime',
    ];

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }

    public function plano(): BelongsTo
    {
        // Histórico: assinaturas antigas continuam enxergando um plano excluído.
        return $this->belongsTo(Plano::class)->withTrashed();
    }

    public function card(): BelongsTo
    {
        return $this->belongsTo(CustomerCard::class, 'customer_card_id');
    }
}

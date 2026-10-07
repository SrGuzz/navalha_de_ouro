<?php

namespace App\Models;

use App\Enums\BillingInterval;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Plano comercial da plataforma oferecido às barbearias (cobrança do SaaS). */
class SaasPlan extends Model
{
    use HasStringId;

    protected $table = 'saas_plans';

    protected $fillable = [
        'id', 'nome', 'slug', 'preco', 'price_on_request', 'billing_interval', 'trial_days',
        'max_barbers', 'max_users', 'max_clients', 'max_whatsapp_messages',
        'allow_custom_whatsapp', 'allow_online_payments', 'features', 'ativo',
    ];

    protected $casts = [
        'preco' => 'decimal:2',
        'price_on_request' => 'boolean',
        'billing_interval' => BillingInterval::class,
        'trial_days' => 'integer',
        'max_barbers' => 'integer',
        'max_users' => 'integer',
        'max_clients' => 'integer',
        'max_whatsapp_messages' => 'integer',
        'allow_custom_whatsapp' => 'boolean',
        'allow_online_payments' => 'boolean',
        'features' => 'array',
        'ativo' => 'boolean',
    ];

    /** Flags de conveniência mapeadas para colunas dedicadas (o resto vem do JSON). */
    private const FLAGS_DEDICADAS = [
        'custom_whatsapp' => 'allow_custom_whatsapp',
        'online_payments' => 'allow_online_payments',
    ];

    /** O plano libera este recurso? Sem `if ($plan->nome === 'PRO')` espalhado. */
    public function allowsFeature(string $feature): bool
    {
        if (isset(self::FLAGS_DEDICADAS[$feature])) {
            return (bool) $this->{self::FLAGS_DEDICADAS[$feature]};
        }

        return in_array($feature, $this->features ?? [], true);
    }

    /** Limite quantitativo (null = ilimitado). */
    public function limit(string $chave): ?int
    {
        return match ($chave) {
            'max_barbers' => $this->max_barbers,
            'max_users' => $this->max_users,
            'max_clients' => $this->max_clients,
            'max_whatsapp_messages' => $this->max_whatsapp_messages,
            default => null,
        };
    }

    public function billingInterval(): BillingInterval
    {
        return $this->billing_interval instanceof BillingInterval ? $this->billing_interval : BillingInterval::Monthly;
    }

    public function subscriptions(): HasMany
    {
        return $this->hasMany(SaasSubscription::class);
    }
}

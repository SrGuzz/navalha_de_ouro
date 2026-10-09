<?php

namespace App\Models;

use App\Enums\SaasBillingType;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Customer do tenant na conta Asaas da PLATAFORMA + forma de pagamento e dados
 * de cobrança da mensalidade. Domínio de plataforma (sem escopo de tenant
 * automático) — consultado explicitamente por tenant_id.
 *
 * O cartão é guardado SÓ como token do Asaas (cifrado) + bandeira/últimos 4.
 * Nunca reutiliza cartões dos clientes da barbearia (customer_cards).
 */
class SaasBillingProfile extends Model
{
    use HasStringId;

    protected $table = 'saas_billing_profiles';

    protected $fillable = [
        'id', 'tenant_id', 'provider', 'provider_customer_id', 'billing_type',
        'card_token', 'card_brand', 'card_last4', 'card_authorized_at', 'card_authorized_ip',
        'billing_name', 'billing_email', 'billing_cpf_cnpj', 'billing_postal_code', 'billing_address_number', 'billing_phone',
    ];

    /** Nunca sai em serialização/JSON. */
    protected $hidden = ['card_token', 'billing_cpf_cnpj', 'card_authorized_ip', 'billing_document_hash'];

    protected $casts = [
        'billing_type' => SaasBillingType::class,
        'card_token' => 'encrypted',
        'billing_cpf_cnpj' => 'encrypted',
        'card_authorized_ip' => 'encrypted',
        'card_authorized_at' => 'datetime',
    ];

    /**
     * O documento fica cifrado (não dá para buscar por ele); o hash HMAC dos
     * dígitos permite conferir duplicidade no cadastro sem expor o valor.
     */
    protected static function booted(): void
    {
        static::saving(function (self $perfil) {
            if ($perfil->isDirty('billing_cpf_cnpj')) {
                $digitos = preg_replace('/\D/', '', (string) $perfil->billing_cpf_cnpj);
                $perfil->billing_document_hash = $digitos === '' ? null : self::hashDocumento($digitos);
            }
        });
    }

    public static function hashDocumento(string $digitos): string
    {
        return hash_hmac('sha256', $digitos, (string) config('app.key'));
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function temCartao(): bool
    {
        return filled($this->card_token);
    }

    /** Dados mínimos que o Asaas exige do titular para cobrar (inclusive cartão). */
    public function dadosDeCobrancaCompletos(): bool
    {
        return filled($this->billing_name) && filled($this->billing_email) && filled($this->billing_cpf_cnpj)
            && filled($this->billing_postal_code) && filled($this->billing_address_number) && filled($this->billing_phone);
    }
}

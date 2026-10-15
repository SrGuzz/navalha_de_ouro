<?php

namespace App\Models;

use App\Enums\DatabaseStrategy;
use App\Enums\DepositType;
use App\Enums\TenantStatus;
use App\Enums\WhatsAppMode;
use App\Models\Concerns\HasStringId;
use App\Support\Endereco\Endereco;
use App\Support\Expediente;
use App\Support\Payments\TenantPaymentPolicy;
use App\Support\SaasBilling\PlanFeatureManager;
use App\Support\Tenant\TemasDoSite;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Tenant = cliente/organização do SaaS (a barbearia). É a raiz do isolamento
 * multi-tenant: todas as tabelas de domínio carregam `tenant_id` apontando para
 * aqui. Os campos de perfil (nome, cnpj, whatsapp, endereco, horarios) são, por
 * ora, os da única unidade — quando houver filiais, migram para `unidades`.
 */
class Tenant extends Model
{
    use HasStringId;

    protected $table = 'tenants';

    protected $fillable = [
        'id', 'nome', 'slug', 'subdomain', 'status', 'database_strategy',
        'whatsapp_mode', 'timezone', 'saas_plan_id', 'cnpj', 'whatsapp', 'endereco', 'horarios',
        'online_payment_enabled', 'require_deposit', 'deposit_type', 'deposit_value',
        'auto_confirm_after_payment', 'payment_expiration_minutes',
        'membership_plan_change_policy',
        'is_system', 'accepted_terms_at', 'terms_version', 'privacy_version', 'onboarding_completed_at',
        'min_advance_minutes', 'max_advance_days', 'slot_minutes', 'allow_cancellation',
        'cancellation_limit_hours', 'lembrete_antecedencia_min', 'allow_reschedule', 'allow_no_preference', 'require_verified_phone',
        'fidelidade_ativa', 'fidelidade_meta',
        'sinal_obrigatorio', 'faltas_para_sinal', 'faltas_para_bloqueio', 'cancelamento_tardio',
        'tema_site', 'cor_destaque', 'tema_site_id', 'tema_padrao',
        'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf',
        'latitude', 'longitude',
    ];

    /**
     * Endereço em partes (formulário com CEP). null = só há o endereço em texto
     * livre de antes, ou nenhum.
     *
     * @return array{cep: string, logradouro: string, numero: string, complemento: ?string, bairro: string, cidade: string, uf: string}|null
     */
    public function enderecoEstruturado(): ?array
    {
        if (blank($this->cep) || blank($this->logradouro)) {
            return null;
        }

        return [
            'cep' => Endereco::formatarCep((string) $this->cep),
            'logradouro' => (string) $this->logradouro,
            'numero' => (string) $this->numero,
            'complemento' => $this->complemento ?: null,
            'bairro' => (string) $this->bairro,
            'cidade' => (string) $this->cidade,
            'uf' => (string) $this->uf,
        ];
    }

    /**
     * Ponto exato marcado pelo dono no mapa do painel. null = o mapa do site
     * localiza pelo endereço em texto.
     *
     * @return array{lat: float, lng: float}|null
     */
    public function localizacao(): ?array
    {
        if ($this->latitude === null || $this->longitude === null) {
            return null;
        }

        return ['lat' => (float) $this->latitude, 'lng' => (float) $this->longitude];
    }

    /** Temas do site: escuro (padrão), claro ou automático (segue o celular do visitante). */
    public const TEMAS_SITE = ['escuro', 'claro', 'automatico'];

    /**
     * Aparência que o site usa de fato: a escolhida pela barbearia quando o plano
     * inclui `custom_branding`; senão o Tema padrão (o dourado), que vale em
     * qualquer plano no modo escolhido — escuro, claro ou automático. A escolha
     * personalizada fica guardada para quando o plano voltar a incluir o recurso.
     *
     * @return array{tema: string, corDestaque: ?string}
     */
    public function aparenciaDoSite(): array
    {
        if (! $this->hasFeature('custom_branding')) {
            // Com o Tema padrão no ar vale o modo publicado; com um personalizado
            // (sem o recurso), o site volta ao Tema padrão no modo salvo dele.
            $tema = $this->tema_site_id === null && in_array($this->tema_site, self::TEMAS_SITE, true)
                ? $this->tema_site
                : TemasDoSite::modoDoPadrao($this);

            return ['tema' => $tema, 'corDestaque' => null];
        }

        return [
            'tema' => in_array($this->tema_site, self::TEMAS_SITE, true) ? $this->tema_site : 'escuro',
            'corDestaque' => $this->cor_destaque ?: null,
        ];
    }

    protected $casts = [
        'horarios' => 'array',
        'latitude' => 'float',
        'longitude' => 'float',
        'status' => TenantStatus::class,
        'database_strategy' => DatabaseStrategy::class,
        'whatsapp_mode' => WhatsAppMode::class,
        'online_payment_enabled' => 'boolean',
        'require_deposit' => 'boolean',
        'deposit_type' => DepositType::class,
        'deposit_value' => 'decimal:2',
        'auto_confirm_after_payment' => 'boolean',
        'payment_expiration_minutes' => 'integer',
        'is_system' => 'boolean',
        'saas_gerenciado_em' => 'datetime',
        'accepted_terms_at' => 'datetime',
        'onboarding_completed_at' => 'datetime',
        'min_advance_minutes' => 'integer',
        'max_advance_days' => 'integer',
        'slot_minutes' => 'integer',
        'allow_cancellation' => 'boolean',
        'cancellation_limit_hours' => 'integer',
        'allow_reschedule' => 'boolean',
        'allow_no_preference' => 'boolean',
        'require_verified_phone' => 'boolean',
        'fidelidade_ativa' => 'boolean',
        'fidelidade_meta' => 'integer',
        'faltas_para_sinal' => 'integer',
        'faltas_para_bloqueio' => 'integer',
    ];

    /**
     * Programa de fidelidade: ligado ou não e quantos selos completam o cartão.
     *
     * @return array{ativa: bool, meta: int}
     */
    public function fidelidade(): array
    {
        return [
            'ativa' => (bool) ($this->fidelidade_ativa ?? true),
            'meta' => max(3, (int) ($this->fidelidade_meta ?: 10)),
        ];
    }

    /** Política de pagamento do tenant (regras de sinal, auto-confirmação, etc.). */
    public function paymentPolicy(): TenantPaymentPolicy
    {
        return new TenantPaymentPolicy(
            onlinePaymentEnabled: $this->pagamentoOnlineAtivo(),
            requireDeposit: (bool) $this->require_deposit,
            depositType: $this->deposit_type instanceof DepositType ? $this->deposit_type : DepositType::Fixed,
            depositValue: (string) ($this->deposit_value ?? '0'),
            autoConfirmAfterPayment: (bool) $this->auto_confirm_after_payment,
            expirationMinutes: (int) ($this->payment_expiration_minutes ?: config('payments.default_expiration_minutes', 30)),
        );
    }

    public function saasPlan(): BelongsTo
    {
        return $this->belongsTo(SaasPlan::class);
    }

    public function saasSubscription(): HasOne
    {
        return $this->hasOne(SaasSubscription::class);
    }

    public function domainProvisioning(): HasOne
    {
        return $this->hasOne(TenantDomainProvisioning::class);
    }

    /** Rede à qual a unidade pertence (null = barbearia independente). */
    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function saasSubscriptions(): HasMany
    {
        return $this->hasMany(SaasSubscription::class);
    }

    /** Assinatura vigente (não encerrada) DESTA unidade. */
    public function currentSaasSubscription(): ?SaasSubscription
    {
        return $this->saasSubscriptions()->whereNull('ended_at')->latest('created_at')->first();
    }

    /**
     * Unidade que paga a plataforma por esta (a matriz da rede). Fora de
     * $fillable: só a plataforma muda, pela ação de cobertura.
     */
    public function pagador(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'saas_billing_owner_id');
    }

    /** A mensalidade desta unidade é paga pela matriz da rede. */
    public function coberta(): bool
    {
        return $this->saas_billing_owner_id !== null;
    }

    /**
     * Assinatura que dita acesso, recursos e limites: a da matriz quando a
     * unidade é coberta (sem ela, nenhuma — nunca a antiga da filial).
     */
    public function assinaturaQueCobre(): ?SaasSubscription
    {
        return $this->coberta() ? $this->pagador?->currentSaasSubscription() : $this->currentSaasSubscription();
    }

    /**
     * Pagamento online VALENDO: ligado pela barbearia E permitido pelo plano
     * SaaS vigente. Se o plano deixar de permitir (downgrade), a cobrança online
     * para sem precisar mexer no interruptor da barbearia.
     */
    public function pagamentoOnlineAtivo(): bool
    {
        return (bool) $this->online_payment_enabled && $this->hasFeature('online_payments');
    }

    /** Camada central de features — evita `if ($plan->nome === 'PRO')` espalhado. */
    public function hasFeature(string $feature): bool
    {
        return PlanFeatureManager::for($this)->allows($feature);
    }

    /** Limite quantitativo do plano vigente (null = ilimitado / sem plano). */
    public function limit(string $chave): ?int
    {
        return PlanFeatureManager::for($this)->limit($chave);
    }

    /**
     * Funcionamento de um dia da semana (0 = domingo). Cai no padrão quando o
     * tenant ainda não tem horários gravados.
     *
     * @return array{aberto: bool, inicioMin: int, fimMin: int}
     */
    public function horarioDoDia(int $diaSemana): array
    {
        $horarios = $this->horarios ?: Expediente::horariosPadrao();

        $dia = $horarios[$diaSemana] ?? null;

        if (! is_array($dia)) {
            return Expediente::horariosPadrao()[$diaSemana];
        }

        return [
            'aberto' => (bool) ($dia['aberto'] ?? false),
            'inicioMin' => (int) ($dia['inicioMin'] ?? 480),
            'fimMin' => (int) ($dia['fimMin'] ?? 1200),
        ];
    }
}

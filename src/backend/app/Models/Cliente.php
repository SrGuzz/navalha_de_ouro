<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Database\Factories\ClienteFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

class Cliente extends Authenticatable
{
    use BelongsToTenant;

    // Permite ao cliente emitir tokens Sanctum e autenticar na área do cliente.
    use HasApiTokens;

    /** @use HasFactory<ClienteFactory> */
    use HasFactory;

    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'telefone', 'telefone_verificado_em', 'email', 'email_verificado_em', 'cpf', 'password', 'cliente_desde',
        'visitas', 'faltas', 'observacoes', 'preferencias', 'plano_id',
        'fidelidade_selos', 'creditos', 'observacoes_atualizadas_em', 'observacoes_atualizadas_por', 'foto_google_url',
        'bloqueado_em', 'bloqueio_motivo',
    ];

    protected $hidden = ['password', 'google_sub', 'membership_intent_token', 'membership_intent_plano_id', 'membership_intent_card_id', 'membership_intent_started_at', 'membership_intent_benefit_version_id'];

    protected $casts = [
        'cliente_desde' => 'date:Y-m-d',
        'telefone_verificado_em' => 'datetime',
        'email_verificado_em' => 'datetime',
        'visitas' => 'integer',
        'faltas' => 'integer',
        'preferencias' => 'array',
        'observacoes_atualizadas_em' => 'datetime',
        'bloqueado_em' => 'datetime',
        'fidelidade_selos' => 'integer',
        'creditos' => 'float',
        // Hasheia automaticamente ao atribuir; Hash::check na verificação.
        'password' => 'hashed',
    ];

    /** Bloqueado para agendar online (pela equipe ou por faltas). */
    public function estaBloqueado(): bool
    {
        return $this->bloqueado_em !== null;
    }

    public function plano(): BelongsTo
    {
        return $this->belongsTo(Plano::class)->withTrashed();
    }

    public function assinatura(): BelongsTo
    {
        return $this->belongsTo(Assinatura::class, 'id', 'cliente_id');
    }

    /** Foto enviada (sem a imagem: só para montar a URL assinada). */
    public function foto(): HasOne
    {
        return $this->hasOne(Foto::class, 'dono_id')->where('dono_tipo', Foto::CLIENTE)->select(Foto::SEM_DADOS);
    }

    /** Foto a mostrar: a enviada ou, sem ela, a da conta Google. */
    public function fotoUrl(): ?string
    {
        return $this->foto?->url() ?? $this->foto_google_url;
    }

    public function agendamentos(): HasMany
    {
        return $this->hasMany(Agendamento::class);
    }

    public function cards(): HasMany
    {
        return $this->hasMany(CustomerCard::class);
    }
}

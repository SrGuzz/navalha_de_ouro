<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Barbeiro extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'iniciais', 'cor', 'especialidades',
        'nota_media', 'avaliacoes', 'horario', 'ativo',
        'dias_trabalho', 'inicio_min', 'fim_min', 'intervalo_inicio_min', 'intervalo_fim_min',
    ];

    protected $casts = [
        'nota_media' => 'float',
        'avaliacoes' => 'integer',
        'ativo' => 'boolean',
        'dias_trabalho' => 'array',
        'inicio_min' => 'integer',
        'fim_min' => 'integer',
        'intervalo_inicio_min' => 'integer',
        'intervalo_fim_min' => 'integer',
    ];

    public function temIntervalo(): bool
    {
        return $this->intervalo_inicio_min !== null && $this->intervalo_fim_min !== null;
    }

    /** O atendimento [inicio, fim) invade o intervalo diário (almoço)? */
    public function colideComIntervalo(int $inicioMin, int $fimMin): bool
    {
        return $this->temIntervalo()
            && $inicioMin < $this->intervalo_fim_min
            && $this->intervalo_inicio_min < $fimMin;
    }

    /** @return list<int> dias da semana trabalhados (0 = domingo) */
    public function diasTrabalho(): array
    {
        return array_values(array_map('intval', $this->dias_trabalho ?? []));
    }

    public function trabalhaEm(int $diaSemana): bool
    {
        return in_array($diaSemana, $this->diasTrabalho(), true);
    }

    /** Foto enviada para o profissional (sem a imagem: só para montar a URL). */
    public function foto(): HasOne
    {
        return $this->hasOne(Foto::class, 'dono_id')->where('dono_tipo', Foto::BARBEIRO)->select(Foto::SEM_DADOS);
    }

    /** Acessos da equipe ligados a este profissional (users.barbeiro_id). */
    public function usuarios(): HasMany
    {
        return $this->hasMany(User::class, 'barbeiro_id');
    }

    /** Foto da conta Google de quem usa este profissional, quando entrou com o Google. */
    public function fotoDoGoogle(): ?string
    {
        $usuarios = $this->relationLoaded('usuarios') ? $this->usuarios : $this->usuarios()->get(['id', 'barbeiro_id', 'foto_google_url']);

        return $usuarios->pluck('foto_google_url')->filter()->first();
    }

    /** Foto a mostrar: a enviada ou, sem ela, a do Google. */
    public function fotoUrl(): ?string
    {
        return $this->foto?->url() ?? $this->fotoDoGoogle();
    }

    public function agendamentos(): HasMany
    {
        return $this->hasMany(Agendamento::class);
    }
}

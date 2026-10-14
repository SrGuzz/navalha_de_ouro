<?php

namespace App\Models;

use App\Enums\UserType;
use App\Models\Concerns\BelongsToTenant;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;
use Spatie\Permission\Traits\HasRoles;

#[Fillable(['name', 'email', 'telefone', 'password', 'tenant_id', 'barbeiro_id', 'foto_google_url'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, HasRoles, Notifiable;

    // Usuário operacional pertence a um tenant (scope + tenant_id automático).
    use BelongsToTenant;

    /** Modos do painel (preferência de cada pessoa da equipe). */
    public const TEMAS_PAINEL = ['escuro', 'claro', 'automatico'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'user_type' => UserType::class,
            'disabled_at' => 'datetime',
            'telefone_verificado_em' => 'datetime',
        ];
    }

    /** Super Admin da plataforma (não pertence a nenhum tenant). */
    public function isPlatformAdmin(): bool
    {
        return $this->user_type === UserType::PlatformAdmin;
    }

    /** Platform admin habilitado (não desabilitado). */
    public function isActivePlatformAdmin(): bool
    {
        return $this->isPlatformAdmin() && $this->disabled_at === null;
    }

    public function barbeiro(): BelongsTo
    {
        return $this->belongsTo(Barbeiro::class);
    }
}

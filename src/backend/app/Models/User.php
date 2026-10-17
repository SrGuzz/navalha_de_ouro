<?php

namespace App\Models;

use App\Enums\UserType;
use App\Models\Concerns\BelongsToTenant;
use App\Support\Auth\RevogacaoLoginRede;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\HasApiTokens;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Traits\HasRoles;

#[Fillable(['name', 'email', 'telefone', 'password', 'tenant_id', 'barbeiro_id', 'foto_google_url'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    // Usuário operacional pertence a um tenant (scope + tenant_id automático).
    use BelongsToTenant;

    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, HasRoles, Notifiable;

    /** Modos do painel (preferência de cada pessoa da equipe). */
    public const TEMAS_PAINEL = ['escuro', 'claro', 'automatico'];

    /** Perfis da equipe da barbearia (quem entra no painel). */
    public const PERFIS_EQUIPE = ['dono', 'gerente', 'barbeiro', 'recepcao'];

    /** E-mail é comparado sem diferença de maiúsculas. */
    public static function normalizarEmail(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    /**
     * Derruba as sessões abertas (tokens Sanctum). O id vai como texto:
     * tokenable_id é string e, no PostgreSQL com prepares emulados, `texto = 5`
     * dá erro. `$manter` preserva a sessão atual de quem fez a mudança.
     */
    public function encerrarSessoes(?int $manter = null): void
    {
        DB::transaction(function () use ($manter) {
            if ($this->tenant_id !== null && ! $this->isPlatformAdmin()) {
                Tenant::whereKey($this->tenant_id)->lockForUpdate()->first();
                self::whereKey($this->id)->lockForUpdate()->first();
                app(RevogacaoLoginRede::class)->usuario($this, 'credencial_ou_acesso_alterado');
            }
            $tokens = Sanctum::personalAccessTokenModel()::query()
                ->where('tokenable_type', $this->getMorphClass())
                ->where('tokenable_id', (string) $this->getKey());
            if ($manter) {
                (clone $tokens)->whereKey($manter)->update(['login_rede_blocked_at' => now()]);
                $tokens->where('id', '!=', $manter);
            }
            $tokens->delete();
        });
    }

    /** Remove as notificações do app ligadas nos aparelhos desta pessoa. */
    public function removerInscricoesPush(): void
    {
        PushInscricao::where('dono_tipo', PushInscricao::DONO_USER)
            ->where('dono_id', (string) $this->getKey())
            ->delete();
    }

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

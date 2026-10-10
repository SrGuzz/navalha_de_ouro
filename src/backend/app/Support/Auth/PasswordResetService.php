<?php

namespace App\Support\Auth;

use App\Mail\PasswordResetMail;
use App\Mail\TeamInviteMail;
use App\Models\Cliente;
use App\Models\PasswordReset;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\TenantUrlGenerator;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * "Esqueci a senha" por e-mail, escopado ao tenant. Atende dois públicos:
 *   - guard "cliente" (App\Models\Cliente) — área do cliente
 *   - guard "user"    (App\Models\User)    — painel/equipe (dono)
 *
 * Fluxo: request() gera um token de uso único (guardado só como hash) e manda o
 * link por e-mail; reset() valida o token, troca a senha e revoga as sessões
 * (tokens Sanctum) da conta. Nunca revela se o e-mail existe (anti-enumeração).
 * Tudo roda no contexto do tenant, então o TenantScope isola os tokens.
 */
class PasswordResetService
{
    public const GUARD_CLIENTE = 'cliente';

    public const GUARD_USER = 'user';

    /**
     * Solicita a redefinição. Sempre "sucede" do ponto de vista do chamador
     * (não vaza se a conta existe): se não houver conta, nada é enviado.
     */
    public function request(Tenant $tenant, string $guard, string $email): void
    {
        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $guard, $email) {
            $email = mb_strtolower(trim($email));
            $conta = $this->encontrarConta($guard, $email);
            if (! $conta) {
                return; // silêncio proposital — não revela ausência da conta
            }

            // Um pedido novo invalida os anteriores ainda pendentes da mesma conta.
            PasswordReset::where('guard', $guard)->where('email', $email)
                ->whereNull('consumed_at')->delete();

            $token = Str::random(64);
            $minutos = (int) config('auth.tenant_password_reset.ttl_minutes', 60);

            PasswordReset::create([
                'guard' => $guard,
                'email' => $email,
                'token_hash' => Hash::make($token),
                'expires_at' => now()->addMinutes($minutos),
            ]);

            $url = app(TenantUrlGenerator::class)->frontend($tenant, '/redefinir-senha', [
                'token' => $token,
                'email' => $email,
                'tipo' => $guard === self::GUARD_USER ? 'admin' : 'cliente',
            ]);

            Mail::to($email)->send(new PasswordResetMail(
                nome: $this->nomeDaConta($conta),
                barbearia: (string) $tenant->nome,
                resetUrl: $url,
                minutos: $minutos,
            ));
        });
    }

    /**
     * Convite de primeiro acesso: gera um token (como o de reset, porém com
     * validade maior) e envia o link para o novo integrante da equipe definir a
     * própria senha. Diferente de request(), a conta é sempre conhecida (acabou
     * de ser criada), então o e-mail é sempre enviado. Reaproveita a tela de
     * "redefinir senha" — definir a primeira senha é o mesmo fluxo.
     */
    public function enviarConvite(Tenant $tenant, User $user, bool $dono = false): void
    {
        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $user, $dono) {
            $email = mb_strtolower(trim((string) $user->email));

            // Um convite novo invalida convites/resets anteriores pendentes.
            PasswordReset::where('guard', self::GUARD_USER)->where('email', $email)
                ->whereNull('consumed_at')->delete();

            $token = Str::random(64);
            $minutos = (int) config('auth.tenant_password_reset.invite_ttl_minutes', 60 * 24 * 7);

            PasswordReset::create([
                'guard' => self::GUARD_USER,
                'email' => $email,
                'token_hash' => Hash::make($token),
                'expires_at' => now()->addMinutes($minutos),
            ]);

            $url = app(TenantUrlGenerator::class)->frontend($tenant, '/redefinir-senha', [
                'token' => $token,
                'email' => $email,
                'tipo' => 'admin',
            ]);

            Mail::to($email)->send(new TeamInviteMail(
                nome: (string) $user->name,
                barbearia: (string) $tenant->nome,
                conviteUrl: $url,
                validadeDias: (int) max(1, round($minutos / (60 * 24))),
                dono: $dono,
            ));
        });
    }

    /**
     * Redefine a senha a partir de um token válido. Lança ValidationException
     * (422) quando o link é inválido/expirado/já usado.
     */
    public function reset(Tenant $tenant, string $guard, string $email, string $token, string $novaSenha): void
    {
        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $guard, $email, $token, $novaSenha) {
            $email = mb_strtolower(trim($email));

            $reset = PasswordReset::where('guard', $guard)->where('email', $email)
                ->whereNull('consumed_at')->latest()->first();

            if (! $reset || $reset->expires_at->isPast() || ! Hash::check($token, $reset->token_hash)) {
                throw ValidationException::withMessages([
                    'email' => 'Link inválido ou expirado. Solicite um novo.',
                ]);
            }

            $conta = $this->encontrarConta($guard, $email);
            if (! $conta) {
                throw ValidationException::withMessages([
                    'email' => 'Link inválido ou expirado. Solicite um novo.',
                ]);
            }

            $conta->forceFill(['password' => $novaSenha])->save(); // cast 'hashed'
            $reset->update(['consumed_at' => now()]);

            // Dono convidado pela plataforma: definir a senha conclui o cadastro.
            if ($conta instanceof User && $tenant->onboarding_completed_at === null && $conta->hasRole('dono')) {
                $tenant->forceFill(['onboarding_completed_at' => now()])->save();
            }

            // Redefinir a senha derruba as sessões abertas (tokens Sanctum).
            if (method_exists($conta, 'tokens')) {
                $conta->tokens()->delete();
            }
        });
    }

    /** Conta do guard, por e-mail (case-insensitive), já escopada ao tenant. */
    private function encontrarConta(string $guard, string $email): ?Authenticatable
    {
        $model = $guard === self::GUARD_USER ? User::query() : Cliente::query();

        /** @var Authenticatable|null $conta */
        $conta = $model->whereRaw('LOWER(email) = ?', [$email])->first();

        return $conta;
    }

    private function nomeDaConta(Model $conta): string
    {
        // Cliente usa "nome"; User usa "name".
        $nome = $conta->getAttribute('nome') ?? $conta->getAttribute('name') ?? '';

        return (string) $nome !== '' ? (string) $nome : 'cliente';
    }
}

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
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\Sanctum;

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
     *
     * Redefinição em andamento: pedir de novo antes do intervalo não manda
     * outro e-mail — o link já enviado continua valendo. O intervalo conta por
     * e-mail, exista ou não a conta, para a resposta ser igual nos dois casos.
     *
     * @return array{message: string, jaEnviado: bool, reenviarEm: int} resposta do endpoint; reenviarEm em segundos
     */
    public function request(Tenant $tenant, string $guard, string $email): array
    {
        $email = mb_strtolower(trim($email));
        $chave = 'password-reset:'.$tenant->getKey().':'.$guard.':'.hash('sha256', $email);

        if (RateLimiter::tooManyAttempts($chave, 1)) {
            return [
                'message' => 'Se existe uma conta com esse e-mail, o link já foi enviado há pouco e continua valendo. Confira a caixa de entrada e o spam.',
                'jaEnviado' => true,
                'reenviarEm' => max(1, RateLimiter::availableIn($chave)),
            ];
        }
        $intervalo = max(1, (int) config('auth.tenant_password_reset.resend_seconds', 120));
        RateLimiter::hit($chave, $intervalo);

        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $guard, $email) {
            $conta = $this->encontrarConta($guard, $email);
            if (! $conta) {
                return; // silêncio proposital — não revela ausência da conta
            }

            // O link anterior ainda válido continua valendo (o e-mail pode chegar
            // fora de ordem); os mais antigos que ele são descartados.
            $manter = PasswordReset::where('guard', $guard)->where('email', $email)
                ->whereNull('consumed_at')->where('expires_at', '>', now())
                ->orderByDesc('created_at')->orderByDesc('id')->value('id');
            PasswordReset::where('guard', $guard)->where('email', $email)->whereNull('consumed_at')
                ->when($manter, fn ($q) => $q->where('id', '!=', $manter))
                ->delete();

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

        return [
            'message' => 'Se existe uma conta com esse e-mail, enviamos um link para redefinir a senha.',
            'jaEnviado' => false,
            'reenviarEm' => $intervalo,
        ];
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
     *
     * Tudo ou nada: se algo falhar no meio, a senha não muda e o link continua
     * valendo para tentar de novo. Repetir o envio (clique duplo, resposta
     * perdida) com o mesmo link e a mesma senha logo depois responde sucesso.
     */
    public function reset(Tenant $tenant, string $guard, string $email, string $token, string $novaSenha): void
    {
        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $guard, $email, $token, $novaSenha) {
            $email = mb_strtolower(trim($email));

            DB::transaction(function () use ($tenant, $guard, $email, $token, $novaSenha) {
                Tenant::whereKey($tenant->id)->lockForUpdate()->firstOrFail();
                $conta = $this->encontrarConta($guard, $email, true);
                $reset = PasswordReset::where('guard', $guard)->where('email', $email)
                    ->whereNull('consumed_at')->where('expires_at', '>', now())
                    ->orderByDesc('created_at')->lockForUpdate()->get()
                    ->first(fn (PasswordReset $pedido) => Hash::check($token, $pedido->token_hash));
                if (! $reset && $conta && $this->acabouDeRedefinir($guard, $email, $token, $novaSenha, $conta)) {
                    return;
                }
                if (! $reset || ! $conta) {
                    throw ValidationException::withMessages([
                        'email' => 'Link inválido ou expirado. Solicite um novo.',
                    ]);
                }

                $conta->forceFill(['password' => $novaSenha])->save(); // cast 'hashed'
                $reset->update(['consumed_at' => now()]);
                // Usar um link encerra os outros pendentes da mesma conta.
                PasswordReset::where('guard', $guard)->where('email', $email)->whereNull('consumed_at')->delete();

                // Dono convidado pela plataforma: definir a senha conclui o cadastro.
                if ($conta instanceof User && $tenant->onboarding_completed_at === null && $conta->hasRole('dono')) {
                    $tenant->forceFill(['onboarding_completed_at' => now()])->save();
                }

                $this->encerrarSessoes($conta);
            });
        });
    }

    /** O mesmo link foi usado há pouco, com esta mesma senha: a troca já está feita. */
    private function acabouDeRedefinir(string $guard, string $email, string $token, string $novaSenha, Authenticatable $conta): bool
    {
        $usado = PasswordReset::where('guard', $guard)->where('email', $email)
            ->where('consumed_at', '>=', now()->subMinutes(15))
            ->orderByDesc('consumed_at')->first();

        return $usado !== null
            && Hash::check($token, $usado->token_hash)
            && Hash::check($novaSenha, (string) $conta->getAuthPassword());
    }

    /**
     * Redefinir a senha derruba as sessões abertas (tokens Sanctum). O id vai
     * como texto: tokenable_id é string (o cliente usa ULID) e o id do User é
     * inteiro — no PostgreSQL com prepares emulados, `texto = 5` dá erro.
     */
    private function encerrarSessoes(Model $conta): void
    {
        if ($conta instanceof User) {
            $conta->encerrarSessoes();

            return;
        }
        Sanctum::personalAccessTokenModel()::query()
            ->where('tokenable_type', $conta->getMorphClass())
            ->where('tokenable_id', (string) $conta->getKey())
            ->delete();
    }

    /** Conta do guard, por e-mail (case-insensitive), já escopada ao tenant. */
    private function encontrarConta(string $guard, string $email, bool $lock = false): ?Authenticatable
    {
        $model = $guard === self::GUARD_USER ? User::query() : Cliente::query();

        /** @var Authenticatable|null $conta */
        $conta = $model->whereRaw('LOWER(email) = ?', [$email])->when($lock, fn ($q) => $q->lockForUpdate())->first();

        return $conta;
    }

    private function nomeDaConta(Model $conta): string
    {
        // Cliente usa "nome"; User usa "name".
        $nome = $conta->getAttribute('nome') ?? $conta->getAttribute('name') ?? '';

        return (string) $nome !== '' ? (string) $nome : 'cliente';
    }
}

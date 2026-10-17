<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Onboarding\EmailVerification;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\TenantUrlGenerator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Throwable;

/**
 * Login com Google (OAuth 2.0) multi-tenant, sem dependências extras.
 *
 *   Tenant → /api/auth/google/redirect (subdomínio, ResolveTenant) → Google
 *          → /api/auth/google/callback (rota GLOBAL, sem ResolveTenant)
 *          → valida `state` assinado → identifica o tenant e o destino
 *          → redireciona para o subdomínio correto (TenantUrlGenerator).
 *
 * O `redirect_uri` no Google é ÚNICO (o callback global); o tenant e o destino
 * viajam no `state`, que é cifrado (à prova de adulteração) e expira. Destinos:
 *   - cliente  (padrão): área do cliente; cria a conta se ainda não existir.
 *   - equipe:   painel da barbearia; só entra quem já tem acesso com o e-mail.
 *   - cadastro: cadastro de barbearia (app.<domínio>, sem tenant); devolve o
 *               nome e o e-mail já confirmados para preencher o formulário.
 */
class GoogleAuthController extends Controller
{
    private const DESTINOS = ['cliente', 'equipe', 'cadastro'];

    /** Diz ao SPA se o botão "Entrar com Google" deve aparecer. */
    public function status()
    {
        return response()->json(['ativo' => filled(config('services.google.client_id'))]);
    }

    /** Início pelo site da barbearia: área do cliente (padrão) ou painel (?para=equipe). */
    public function redirect(Request $request)
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $destino = $request->query('para') === 'equipe' ? 'equipe' : 'cliente';
        $erro = app(TenantUrlGenerator::class)->frontend($tenant, $destino === 'equipe' ? '/admin/login' : '/login', ['erro' => 'google_indisponivel']);

        return $this->irParaGoogle($destino, $tenant, $erro);
    }

    /** Início pelo cadastro de barbearia (app.<domínio>, sem tenant). */
    public function redirectCadastro()
    {
        $erro = app(TenantUrlGenerator::class)->platform('/cadastrar-barbearia', ['erro' => 'google_indisponivel']);

        return $this->irParaGoogle('cadastro', null, $erro);
    }

    public function callback(Request $request)
    {
        // O tenant e o destino vêm do state assinado — nunca do navegador.
        $estado = $this->lerState($request->query('state'));
        if ($estado === null) {
            return redirect($this->fallbackLogin('google'));
        }
        [$destino, $tenant] = $estado;
        $urls = app(TenantUrlGenerator::class);

        $erro = fn (string $codigo) => redirect(match ($destino) {
            'cadastro' => $urls->platform('/cadastrar-barbearia', ['erro' => $codigo]),
            'equipe' => $urls->frontend($tenant, '/admin/login', ['erro' => $codigo]),
            default => $urls->frontend($tenant, '/login', ['erro' => $codigo]),
        });

        if ($request->filled('error') || ! $request->filled('code')) {
            return $erro('google');
        }
        if ($tenant) {
            app(CurrentTenant::class)->set($tenant);
        }

        $perfil = $this->perfilDoGoogle((string) $request->query('code'));
        if ($perfil === null) {
            return $erro('google');
        }
        [$email, $nome, $foto] = $perfil;

        return match ($destino) {
            'cadastro' => $this->concluirCadastro($email, $nome),
            'equipe' => $this->concluirEquipe($tenant, $email, $foto) ?? $erro('google_sem_conta'),
            default => $this->concluirCliente($tenant, $email, $nome, $foto) ?? $erro('limite_clientes'),
        };
    }

    /**
     * Cadastro de barbearia: troca o `code` (uso único, 10 min) pelo nome e o
     * e-mail já confirmado. O código vai no fragmento da URL (não fica em logs).
     */
    public function handoffCadastro(Request $request)
    {
        $codigo = (string) $request->validate(['code' => ['required', 'string', 'size:48']])['code'];
        $dados = Cache::pull('google-cadastro:'.hash('sha256', $codigo));

        if (! is_array($dados)) {
            return response()->json(['message' => 'O acesso com o Google expirou. Tente de novo.'], 410);
        }

        return response()->json($dados);
    }

    /* ------------------------------------------------------------------ */

    private function irParaGoogle(string $destino, ?Tenant $tenant, string $urlErro)
    {
        if (! filled(config('services.google.client_id'))) {
            return redirect($urlErro);
        }

        $query = http_build_query([
            'client_id' => config('services.google.client_id'),
            'redirect_uri' => config('services.google.redirect'),
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'access_type' => 'online',
            'include_granted_scopes' => 'true',
            'prompt' => 'select_account',
            'state' => $this->assinarState($destino, $tenant),
        ]);

        return redirect('https://accounts.google.com/o/oauth2/v2/auth?'.$query);
    }

    /** @return array{0: string, 1: string, 2: ?string}|null [e-mail verificado, nome, foto da conta] */
    private function perfilDoGoogle(string $code): ?array
    {
        $tokenResp = Http::asForm()->post('https://oauth2.googleapis.com/token', [
            'code' => $code,
            'client_id' => config('services.google.client_id'),
            'client_secret' => config('services.google.client_secret'),
            'redirect_uri' => config('services.google.redirect'),
            'grant_type' => 'authorization_code',
        ]);

        if ($tokenResp->failed() || ! $tokenResp->json('access_token')) {
            return null;
        }

        $perfil = Http::withToken($tokenResp->json('access_token'))
            ->get('https://www.googleapis.com/oauth2/v3/userinfo');

        $email = $perfil->json('email');
        // Só e-mail que o Google confirmou serve para identificar a pessoa.
        if ($perfil->failed() || ! $email || $perfil->json('email_verified') === false) {
            return null;
        }

        // Foto da conta Google: só um endereço https do Google (vira a foto padrão).
        $foto = (string) ($perfil->json('picture') ?? '');
        $foto = preg_match('#^https://[a-z0-9.-]+\.(googleusercontent|google)\.com/#i', $foto) && strlen($foto) <= 500 ? $foto : null;

        return [mb_strtolower((string) $email), (string) ($perfil->json('name') ?? ''), $foto];
    }

    private function concluirCliente(Tenant $tenant, string $email, string $nome, ?string $foto = null)
    {
        // Escopado automaticamente ao tenant do contexto (definido no callback).
        $cliente = Cliente::whereRaw('LOWER(email) = ?', [$email])->first();

        if (! $cliente) {
            // Plano da barbearia sem vaga para novos clientes.
            if (! UsageLimitManager::for($tenant)->canCreate('clients')) {
                return null;
            }
            $cliente = Cliente::create([
                'nome' => $nome ?: 'Cliente Google',
                'email' => $email,
                'foto_google_url' => $foto,
                // Sem telefone/senha: conta via Google; completa depois na conta.
                'cliente_desde' => now()->toDateString(),
                'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
            ]);
        }

        if ($foto && $cliente->foto_google_url !== $foto) {
            $cliente->update(['foto_google_url' => $foto]);
        }

        $token = $cliente->createToken('cliente-google')->plainTextToken;

        // Fragmentos não são enviados ao servidor em requisições HTTP: assim o
        // Bearer token não aparece em access logs, Referer ou query history.
        return redirect(app(TenantUrlGenerator::class)->frontend($tenant, '/login/google').'#token='.rawurlencode($token));
    }

    /** Painel: só quem já é da equipe desta barbearia com esse e-mail. Nunca cria conta. */
    private function concluirEquipe(Tenant $tenant, string $email, ?string $foto = null)
    {
        return DB::transaction(function () use ($tenant, $email, $foto) {
            $tenant = Tenant::whereKey($tenant->id)->lockForUpdate()->firstOrFail();
            if (! $tenant->status->podeOperar()) {
                return null;
            }
            $user = User::where('tenant_id', $tenant->id)->whereRaw('LOWER(email) = ?', [$email])->lockForUpdate()->first();
            if (! $user || $user->disabled_at !== null || ! $user->hasAnyRole(User::PERFIS_EQUIPE)) {
                return null;
            }
            if ($foto && $user->foto_google_url !== $foto) {
                $user->update(['foto_google_url' => $foto]);
            }
            $token = $user->createToken('spa-google')->plainTextToken;

            return redirect(app(TenantUrlGenerator::class)->frontend($tenant, '/admin/login/google').'#token='.rawurlencode($token));
        });
    }

    private function concluirCadastro(string $email, string $nome)
    {
        $codigo = Str::random(48);
        Cache::put('google-cadastro:'.hash('sha256', $codigo), [
            'nome' => $nome,
            'email' => $email,
            'emailVerificationToken' => app(EmailVerification::class)->emitirConfirmado($email, 'google'),
        ], now()->addMinutes(10));

        return redirect(app(TenantUrlGenerator::class)->platform('/cadastrar-barbearia').'#google='.$codigo);
    }

    /** State cifrado (integridade) com expiração de 10 minutos. */
    private function assinarState(string $destino, ?Tenant $tenant): string
    {
        $nonce = Str::random(48);
        Cache::put('google-oauth-state:'.hash('sha256', $nonce), true, now()->addMinutes(10));

        return Crypt::encryptString(json_encode([
            'sub' => $tenant?->subdomain,
            'para' => $destino,
            'exp' => now()->addMinutes(10)->getTimestamp(),
            'nonce' => $nonce,
        ]));
    }

    /** @return array{0: string, 1: ?Tenant}|null [destino, tenant] */
    private function lerState(?string $state): ?array
    {
        if (! $state) {
            return null;
        }

        try {
            $payload = json_decode(Crypt::decryptString($state), true, 512, JSON_THROW_ON_ERROR);
        } catch (Throwable) {
            return null; // adulterado / inválido
        }

        if (! is_array($payload) || (int) ($payload['exp'] ?? 0) < now()->getTimestamp()) {
            return null; // expirado
        }

        $nonce = $payload['nonce'] ?? null;
        if (! is_string($nonce)
            || ! Cache::pull('google-oauth-state:'.hash('sha256', $nonce))) {
            return null; // não iniciado por nós ou já utilizado (replay)
        }

        $destino = in_array($payload['para'] ?? null, self::DESTINOS, true) ? $payload['para'] : 'cliente';
        if ($destino === 'cadastro') {
            return ['cadastro', null];
        }

        $tenant = Tenant::where('subdomain', $payload['sub'] ?? '')->first();

        return $tenant ? [$destino, $tenant] : null;
    }

    /** Login genérico quando o tenant não pôde ser determinado (state inválido). */
    private function fallbackLogin(string $erro): string
    {
        return rtrim((string) config('app.frontend_url'), '/').'/login?'.http_build_query(['erro' => $erro]);
    }
}

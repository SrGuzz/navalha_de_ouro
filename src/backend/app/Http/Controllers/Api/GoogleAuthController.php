<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\TenantUrlGenerator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Throwable;

/**
 * Login com Google (OAuth 2.0) multi-tenant, sem dependências extras.
 *
 *   Tenant → /api/auth/google/redirect (subdomínio, ResolveTenant) → Google
 *          → /api/auth/google/callback (rota GLOBAL, sem ResolveTenant)
 *          → valida `state` assinado → identifica o tenant → cria/acha cliente
 *          → redireciona para o subdomínio correto (TenantUrlGenerator).
 *
 * O `redirect_uri` no Google é ÚNICO (o callback global); o tenant viaja no
 * `state`, que é cifrado (à prova de adulteração) e expira.
 */
class GoogleAuthController extends Controller
{
    /** Diz ao SPA se o botão "Entrar com Google" deve aparecer. */
    public function status()
    {
        return response()->json(['ativo' => filled(config('services.google.client_id'))]);
    }

    public function redirect()
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $urls = app(TenantUrlGenerator::class);

        if (! filled(config('services.google.client_id'))) {
            return redirect($urls->frontend($tenant, '/login', ['erro' => 'google_indisponivel']));
        }

        $query = http_build_query([
            'client_id' => config('services.google.client_id'),
            'redirect_uri' => config('services.google.redirect'),
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'access_type' => 'online',
            'include_granted_scopes' => 'true',
            'prompt' => 'select_account',
            'state' => $this->assinarState($tenant),
        ]);

        return redirect('https://accounts.google.com/o/oauth2/v2/auth?'.$query);
    }

    public function callback(Request $request)
    {
        if ($request->filled('error') || ! $request->filled('code')) {
            return redirect($this->fallbackLogin('google'));
        }

        // O tenant vem do state assinado — nunca de tenant_id vindo do navegador.
        $tenant = $this->tenantDoState($request->query('state'));
        if ($tenant === null) {
            return redirect($this->fallbackLogin('google'));
        }
        app(CurrentTenant::class)->set($tenant);
        $urls = app(TenantUrlGenerator::class);

        $tokenResp = Http::asForm()->post('https://oauth2.googleapis.com/token', [
            'code' => $request->query('code'),
            'client_id' => config('services.google.client_id'),
            'client_secret' => config('services.google.client_secret'),
            'redirect_uri' => config('services.google.redirect'),
            'grant_type' => 'authorization_code',
        ]);

        if ($tokenResp->failed() || ! $tokenResp->json('access_token')) {
            return redirect($urls->frontend($tenant, '/login', ['erro' => 'google']));
        }

        $perfil = Http::withToken($tokenResp->json('access_token'))
            ->get('https://www.googleapis.com/oauth2/v3/userinfo');

        $email = $perfil->json('email');
        if ($perfil->failed() || ! $email) {
            return redirect($urls->frontend($tenant, '/login', ['erro' => 'google']));
        }

        $email = mb_strtolower($email);

        // Escopado automaticamente ao tenant do contexto (definido acima).
        $cliente = Cliente::whereRaw('LOWER(email) = ?', [$email])->first();

        if (! $cliente) {
            // Plano da barbearia sem vaga para novos clientes.
            if (! UsageLimitManager::for($tenant)->canCreate('clients')) {
                return redirect($urls->frontend($tenant, '/login', ['erro' => 'limite_clientes']));
            }
            $cliente = Cliente::create([
                'nome' => $perfil->json('name') ?: 'Cliente Google',
                'email' => $email,
                // Sem telefone/senha: conta via Google; completa depois na conta.
                'cliente_desde' => now()->toDateString(),
                'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
            ]);
        }

        $token = $cliente->createToken('cliente-google')->plainTextToken;

        // Fragmentos não são enviados ao servidor em requisições HTTP: assim o
        // Bearer token não aparece em access logs, Referer ou query history.
        return redirect($urls->frontend($tenant, '/login/google').'#token='.rawurlencode($token));
    }

    /** State cifrado (integridade) com expiração de 10 minutos. */
    private function assinarState(Tenant $tenant): string
    {
        $nonce = Str::random(48);
        Cache::put('google-oauth-state:'.hash('sha256', $nonce), true, now()->addMinutes(10));

        return Crypt::encryptString(json_encode([
            'sub' => $tenant->subdomain,
            'exp' => now()->addMinutes(10)->getTimestamp(),
            'nonce' => $nonce,
        ]));
    }

    private function tenantDoState(?string $state): ?Tenant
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

        return Tenant::where('subdomain', $payload['sub'] ?? '')->first();
    }

    /** Login genérico quando o tenant não pôde ser determinado (state inválido). */
    private function fallbackLogin(string $erro): string
    {
        return rtrim((string) config('app.frontend_url'), '/').'/login?'.http_build_query(['erro' => $erro]);
    }
}

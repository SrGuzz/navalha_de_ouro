<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

/**
 * Login com Google (OAuth 2.0) sem dependências extras — usa o cliente HTTP do
 * Laravel. Fluxo:
 *   1. o SPA manda o navegador para /api/auth/google/redirect;
 *   2. o Google devolve em /api/auth/google/callback com um `code`;
 *   3. trocamos o code por um token, lemos o e-mail, achamos/criamos o cliente,
 *      emitimos um token Sanctum e voltamos para o SPA com ?token=...
 *
 * Basta preencher GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI
 * no .env — o resto já está pronto.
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
        if (! filled(config('services.google.client_id'))) {
            return redirect($this->frontend('/login', ['erro' => 'google_indisponivel']));
        }

        $query = http_build_query([
            'client_id' => config('services.google.client_id'),
            'redirect_uri' => config('services.google.redirect'),
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'access_type' => 'online',
            'include_granted_scopes' => 'true',
            'prompt' => 'select_account',
        ]);

        return redirect('https://accounts.google.com/o/oauth2/v2/auth?'.$query);
    }

    public function callback(Request $request)
    {
        if ($request->filled('error') || ! $request->filled('code')) {
            return redirect($this->frontend('/login', ['erro' => 'google']));
        }

        $tokenResp = Http::asForm()->post('https://oauth2.googleapis.com/token', [
            'code' => $request->query('code'),
            'client_id' => config('services.google.client_id'),
            'client_secret' => config('services.google.client_secret'),
            'redirect_uri' => config('services.google.redirect'),
            'grant_type' => 'authorization_code',
        ]);

        if ($tokenResp->failed() || ! $tokenResp->json('access_token')) {
            return redirect($this->frontend('/login', ['erro' => 'google']));
        }

        $perfil = Http::withToken($tokenResp->json('access_token'))
            ->get('https://www.googleapis.com/oauth2/v3/userinfo');

        $email = $perfil->json('email');
        if ($perfil->failed() || ! $email) {
            return redirect($this->frontend('/login', ['erro' => 'google']));
        }

        $email = mb_strtolower($email);

        $cliente = Cliente::where('barbearia_id', config('barbearia.id'))
            ->whereRaw('LOWER(email) = ?', [$email])
            ->first();

        if (! $cliente) {
            $cliente = Cliente::create([
                'barbearia_id' => config('barbearia.id'),
                'nome' => $perfil->json('name') ?: 'Cliente Google',
                'email' => $email,
                // Sem telefone/senha: conta criada via Google. O cliente pode
                // completar o cadastro depois na sua conta.
                'cliente_desde' => now()->toDateString(),
                'visitas' => 0,
                'faltas' => 0,
                'fidelidade_selos' => 0,
                'creditos' => 0,
            ]);
        }

        $token = $cliente->createToken('cliente-google')->plainTextToken;

        return redirect($this->frontend('/login/google', ['token' => $token]));
    }

    /**
     * @param  array<string, string>  $params
     */
    private function frontend(string $path, array $params = []): string
    {
        $base = rtrim((string) config('app.frontend_url'), '/');

        return $base.$path.($params !== [] ? '?'.http_build_query($params) : '');
    }
}

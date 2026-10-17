<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Models\User;
use App\Support\Auth\LoginRede;
use App\Support\Auth\PasswordResetService;
use App\Support\Auth\PasswordVerifier;
use App\Support\CurrentTenant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;

class AuthController extends Controller
{
    public function login(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        return DB::transaction(function () use ($data) {
            $tenant = Tenant::whereKey(app(CurrentTenant::class)->id())->lockForUpdate()->firstOrFail();
            abort_unless($tenant->status->podeOperar(), 403);
            $user = User::whereRaw('LOWER(email) = ?', [User::normalizarEmail($data['email'])])->lockForUpdate()->first();
            // Recheck the hash and roles on the locked row, after any reset commits.
            if (! $user || ! PasswordVerifier::matches($data['password'], $user->password) || ! $user->hasAnyRole(User::PERFIS_EQUIPE)) {
                throw ValidationException::withMessages(['email' => 'Credenciais inválidas.']);
            }
            if ($user->disabled_at !== null) {
                throw ValidationException::withMessages(['email' => 'Seu acesso a esta barbearia foi desativado. Fale com o dono.']);
            }

            return response()->json(['token' => $user->createToken('spa')->plainTextToken, 'user' => $this->userPayload($user)]);
        });
    }

    /**
     * "Esqueci a senha" do painel (equipe/dono). Resposta genérica sempre — não
     * revela se o e-mail tem conta (anti-enumeração). O link vai por e-mail.
     */
    public function forgotPassword(Request $request, PasswordResetService $reset)
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
        ], [
            'email.required' => 'Informe seu e-mail.',
            'email.email' => 'E-mail inválido.',
        ]);

        return response()->json(
            $reset->request(app(CurrentTenant::class)->getOrFail(), PasswordResetService::GUARD_USER, $data['email']),
        );
    }

    /** Redefine a senha do painel a partir do token do e-mail. */
    public function resetPassword(Request $request, PasswordResetService $reset)
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'token' => ['required', 'string'],
            'password' => ['required', 'string', 'min:8'],
        ], [
            'email.required' => 'Informe seu e-mail.',
            'token.required' => 'Link inválido. Solicite um novo.',
            'password.required' => 'Defina uma nova senha.',
            'password.min' => 'A senha deve ter ao menos 8 caracteres.',
        ]);

        $reset->reset(
            app(CurrentTenant::class)->getOrFail(),
            PasswordResetService::GUARD_USER,
            $data['email'],
            $data['token'],
            $data['password'],
        );

        return response()->json([
            'message' => 'Senha redefinida. Você já pode entrar com a nova senha.',
        ]);
    }

    public function me(Request $request)
    {
        $user = $request->user();
        abort_unless($user instanceof User, 403, 'Acesso restrito à equipe da barbearia.');

        return response()->json($this->userPayload($user));
    }

    /** Preferências pessoais do painel (hoje: o modo escuro/claro/automático). */
    public function atualizarPreferencias(Request $request)
    {
        $user = $request->user();
        abort_unless($user instanceof User, 403);

        $data = $request->validate([
            'temaPainel' => ['required', 'in:'.implode(',', User::TEMAS_PAINEL)],
        ], [
            'temaPainel.required' => 'Escolha entre escuro, claro ou automático.',
            'temaPainel.in' => 'Escolha entre escuro, claro ou automático.',
        ]);

        $user->forceFill(['tema_painel' => $data['temaPainel']])->save();

        return response()->json($this->userPayload($user));
    }

    public function logout(Request $request)
    {
        $user = $request->user();
        $pat = $user->currentAccessToken();
        if ($user instanceof User && $pat instanceof PersonalAccessToken) {
            app(LoginRede::class)->logout($user, $pat);
        } else {
            $pat->delete();
        }

        return response()->noContent();
    }

    public function userPayload(User $user): array
    {
        return [
            'id' => $user->id,
            'nome' => $user->name,
            'email' => $user->email,
            'perfil' => $user->getRoleNames()->first(),
            'barbeiroId' => $user->barbeiro_id,
            // Modo do painel desta pessoa (não depende do tema do site).
            'temaPainel' => in_array($user->tema_painel, User::TEMAS_PAINEL, true) ? $user->tema_painel : 'escuro',
        ];
    }
}

<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use App\Support\Auth\PasswordVerifier;
use App\Support\CurrentTenant;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public function login(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        $user = User::whereRaw('LOWER(email) = ?', [User::normalizarEmail($data['email'])])->first();

        // Conta sem perfil de equipe não entra no painel (mesma resposta da
        // senha errada, para não revelar quem tem conta).
        if (! PasswordVerifier::matches($data['password'], $user?->password) || ! $user->hasAnyRole(User::PERFIS_EQUIPE)) {
            throw ValidationException::withMessages([
                'email' => 'Credenciais inválidas.',
            ]);
        }
        if ($user->disabled_at !== null) {
            throw ValidationException::withMessages([
                'email' => 'Seu acesso a esta barbearia foi desativado. Fale com o dono.',
            ]);
        }

        $token = $user->createToken('spa')->plainTextToken;

        return response()->json([
            'token' => $token,
            'user' => $this->userPayload($user),
        ]);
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
        $request->user()->currentAccessToken()->delete();

        return response()->noContent();
    }

    private function userPayload(User $user): array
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

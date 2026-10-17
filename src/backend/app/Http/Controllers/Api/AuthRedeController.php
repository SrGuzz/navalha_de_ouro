<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Auth\LoginRede;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;

class AuthRedeController extends Controller
{
    private const SEGREDO = ['required', 'string', 'regex:/^[A-Za-z0-9_-]{43}$/D'];

    public function iniciar(Request $request, LoginRede $login)
    {
        $data = $request->validate([
            'origemUnidadeId' => ['required', 'string', 'max:255'],
            'intencao' => self::SEGREDO, 'state' => self::SEGREDO,
            'codeChallenge' => self::SEGREDO,
            'codeChallengeMethod' => ['required', 'in:S256'],
        ]);

        return response()->json($login->iniciar($request, $data), 201);
    }

    public function autorizar(Request $request, LoginRede $login)
    {
        $data = $request->validate([
            'transacaoId' => ['required', 'string', 'max:255'],
            'destinoUnidadeId' => ['required', 'string', 'max:255'],
            'intencao' => self::SEGREDO, 'state' => self::SEGREDO,
        ]);

        return response()->json($login->autorizar($request, $data));
    }

    public function trocar(Request $request, LoginRede $login)
    {
        $data = $request->validate([
            'transacaoId' => ['required', 'string', 'max:255'],
            'codigo' => self::SEGREDO, 'state' => self::SEGREDO,
            'codeVerifier' => self::SEGREDO,
        ]);

        return response()->json($login->trocar($request, $data));
    }

    public function descartar(Request $request)
    {
        $pat = $request->user()?->currentAccessToken();
        abort_unless($request->user() instanceof User && $pat instanceof PersonalAccessToken && $pat->exists
            && $pat->login_rede_session_id !== null, 403);
        // Explicit rejected-token cleanup must not log out an existing family.
        $pat->delete();

        return response()->noContent();
    }
}

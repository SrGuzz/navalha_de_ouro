<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Concerns\RespondeVerificacaoEmail;
use App\Http\Controllers\Controller;
use App\Rules\EmailReal;
use App\Support\CurrentTenant;
use App\Support\Onboarding\EmailVerification;
use App\Support\SaasBilling\UsageLimitManager;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Confirmação do e-mail no auto-cadastro do cliente: checagem (RFC + DNS + já
 * cadastrado nesta barbearia), envio e conferência do código. Os códigos e
 * tokens são da barbearia atual (Host) — não valem em outra.
 */
class ClienteEmailVerificationController extends Controller
{
    use RespondeVerificacaoEmail;

    public function check(Request $request)
    {
        $this->validarEmailNovo($request);

        return response()->json(['valid' => true]);
    }

    public function send(Request $request)
    {
        return $this->responderEnvioCodigo($this->verificacao(), $this->validarEmailNovo($request));
    }

    public function verify(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'max:120'],
            'code' => ['required', 'string', 'max:12'],
        ]);

        return $this->responderConfirmacaoCodigo($this->verificacao(), $data['email'], $data['code']);
    }

    private function verificacao(): EmailVerification
    {
        return EmailVerification::paraClientes(app(CurrentTenant::class)->getOrFail());
    }

    /** E-mail real e ainda sem conta nesta barbearia (e com vaga no plano). */
    private function validarEmailNovo(Request $request): string
    {
        if (! UsageLimitManager::for(app(CurrentTenant::class)->getOrFail())->canCreate('clients')) {
            throw ValidationException::withMessages(['email' => 'Esta barbearia não está aceitando novos cadastros pelo app no momento. Fale diretamente com ela.']);
        }

        $request->merge(['email' => mb_strtolower(trim((string) $request->input('email')))]);

        return $request->validate([
            'email' => [
                'required', 'string', 'max:120', new EmailReal,
                Rule::unique('clientes', 'email')->where(fn ($q) => $q->where('tenant_id', app(CurrentTenant::class)->id())),
            ],
        ], [
            'email.required' => 'Informe seu e-mail.',
            'email.unique' => 'Já existe uma conta com este e-mail. Entre ou recupere sua senha.',
        ])['email'];
    }
}

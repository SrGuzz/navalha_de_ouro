<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ClienteResource;
use App\Models\Cliente;
use App\Rules\BrazilianPhone;
use App\Rules\Cpf;
use App\Rules\EmailReal;
use App\Support\Auth\PasswordResetService;
use App\Support\Auth\PasswordVerifier;
use App\Support\CurrentTenant;
use App\Support\Onboarding\EmailVerification;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use App\Support\SaasBilling\UsageLimitManager;
use App\Support\WhatsApp\PhoneNumber;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ClienteAuthController extends Controller
{
    /**
     * Auto-cadastro do cliente. Cria a conta com senha e já devolve o token,
     * deixando o cliente logado em seguida.
     */
    public function registrar(Request $request)
    {
        if (is_string($request->input('telefone'))) {
            $this->normalizarTelefone($request);
        }

        $unicoNaUnidade = fn (string $coluna) => Rule::unique('clientes', $coluna)->where(
            fn ($query) => $query->where('tenant_id', app(CurrentTenant::class)->id()),
        );

        $data = $request->validate([
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            'email' => ['required', 'string', 'max:120', new EmailReal, $unicoNaUnidade('email')],
            'telefone' => ['required', 'string', 'max:20', new BrazilianPhone, $unicoNaUnidade('telefone')],
            // CPF obrigatório: o Asaas exige CPF/CNPJ do pagador para cobrança PIX.
            'cpf' => ['required', 'string', new Cpf],
            'password' => ['required', 'string', 'min:8'],
            // A conta só nasce depois de comprovar a posse do telefone e do e-mail.
            'verificationToken' => ['required', 'string'],
            'emailVerificationToken' => ['required', 'string'],
        ], [
            'nome.required' => 'Informe seu nome.',
            'nome.min' => 'O nome deve ter ao menos 3 caracteres.',
            'email.required' => 'Informe seu e-mail.',
            'email.email' => 'E-mail inválido.',
            'email.unique' => 'Já existe uma conta com esse e-mail.',
            'telefone.required' => 'Informe seu telefone.',
            'telefone.unique' => 'Já existe uma conta com esse telefone.',
            'verificationToken.required' => 'Confirme seu telefone antes de criar a conta.',
            'emailVerificationToken.required' => 'Confirme seu e-mail antes de criar a conta.',
            'cpf.required' => 'Informe seu CPF.',
            'password.required' => 'Defina uma senha.',
            'password.min' => 'A senha deve ter ao menos 8 caracteres.',
        ]);

        // O token PRECISA ser válido para exatamente este telefone (nunca
        // confiamos num "verified=true" do frontend). O consumo e a criação
        // ficam na mesma transação: se algo falhar, a verificação não é gasta.
        // Limite de clientes do plano da barbearia: sem vaga, sem novos cadastros.
        if (! UsageLimitManager::for(app(CurrentTenant::class)->getOrFail())->canCreate('clients')) {
            throw ValidationException::withMessages(['cadastro' => 'Esta barbearia não está aceitando novos cadastros pelo app no momento. Fale diretamente com ela.']);
        }

        $verificacaoEmail = EmailVerification::paraClientes(app(CurrentTenant::class)->getOrFail());
        if (! $verificacaoEmail->confere($data['email'], $data['emailVerificationToken'])) {
            throw ValidationException::withMessages([
                'emailVerificationToken' => 'Confirmação de e-mail inválida, expirada ou de outro e-mail.',
            ]);
        }

        $cliente = DB::transaction(function () use ($data) {
            $ok = app(PhoneVerificationProvider::class)->consumir(
                app(CurrentTenant::class)->getOrFail(),
                $data['telefone'],
                $data['verificationToken'],
            );

            if (! $ok) {
                throw ValidationException::withMessages([
                    'verificationToken' => 'Verificação de telefone inválida, expirada ou de outro número.',
                ]);
            }

            return Cliente::create([
                'nome' => $data['nome'],
                'email' => mb_strtolower(trim($data['email'])),
                'telefone' => $data['telefone'],
                'cpf' => Cpf::digits($data['cpf']),
                'telefone_verificado_em' => now(),
                'email_verificado_em' => now(),
                'password' => $data['password'], // cast 'hashed' faz o hash
                'cliente_desde' => now()->toDateString(),
                'visitas' => 0,
                'faltas' => 0,
                'fidelidade_selos' => 0,
                'creditos' => 0,
            ]);
        });

        $verificacaoEmail->consumir($data['emailVerificationToken']);
        $token = $cliente->createToken('cliente-spa')->plainTextToken;

        return response()->json([
            'token' => $token,
            'cliente' => new ClienteResource($cliente),
        ], 201);
    }

    /**
     * Login do cliente por e-mail OU telefone + senha. O telefone é comparado
     * também por dígitos, então tanto "(11) 98712-4432" quanto "11987124432"
     * funcionam.
     */
    public function login(Request $request)
    {
        $data = $request->validate([
            'identificador' => ['required', 'string'],
            'password' => ['required', 'string'],
        ], [
            'identificador.required' => 'Informe seu e-mail ou telefone.',
            'password.required' => 'Informe sua senha.',
        ]);

        $cliente = $this->encontrarPorIdentificador(trim($data['identificador']));

        if (! PasswordVerifier::matches($data['password'], $cliente?->password)) {
            throw ValidationException::withMessages([
                'identificador' => 'E-mail/telefone ou senha inválidos.',
            ]);
        }

        $token = $cliente->createToken('cliente-spa')->plainTextToken;

        return response()->json([
            'token' => $token,
            'cliente' => new ClienteResource($cliente),
        ]);
    }

    /**
     * "Esqueci a senha" da área do cliente. O identificador aqui é o E-MAIL (o
     * link de redefinição vai por e-mail). Resposta sempre genérica — não revela
     * se o e-mail tem conta.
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
            $reset->request(app(CurrentTenant::class)->getOrFail(), PasswordResetService::GUARD_CLIENTE, $data['email']),
        );
    }

    /** Redefine a senha do cliente a partir do token do e-mail. */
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
            PasswordResetService::GUARD_CLIENTE,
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
        $cliente = $request->user();
        abort_unless($cliente instanceof Cliente, 403, 'Esta área é dos clientes da barbearia.');

        return new ClienteResource($cliente);
    }

    /**
     * O cliente edita os próprios dados cadastrais. Usa o cliente autenticado
     * (nunca um id da URL), então ninguém altera a conta de outro. A senha é
     * opcional — informá-la troca a senha (e permite que contas criadas via
     * Google definam uma).
     */
    public function atualizarPerfil(Request $request)
    {
        $cliente = $request->user();
        abort_unless($cliente instanceof Cliente, 403, 'Esta área é dos clientes da barbearia.');
        $this->normalizarTelefone($request);

        $unicoNaUnidade = fn (string $coluna) => Rule::unique('clientes', $coluna)
            ->ignore($cliente->id, 'id')
            ->where(fn ($query) => $query->where('tenant_id', app(CurrentTenant::class)->id()));

        $data = $request->validate([
            'nome' => ['required', 'string', 'min:3', 'max:120'],
            'email' => ['required', 'email', 'max:120', $unicoNaUnidade('email')],
            'telefone' => ['nullable', 'string', 'max:20', new BrazilianPhone, $unicoNaUnidade('telefone')],
            // CPF opcional na edição (contas via Google completam aqui); se vier,
            // precisa ser válido — é o que o Asaas exige para cobrar via PIX.
            'cpf' => ['nullable', 'string', new Cpf],
            'password' => ['nullable', 'string', 'min:8'],
            'senhaAtual' => ['nullable', 'string'],
            'verificationToken' => ['nullable', 'string'],
        ], [
            'nome.required' => 'Informe seu nome.',
            'nome.min' => 'O nome deve ter ao menos 3 caracteres.',
            'email.required' => 'Informe seu e-mail.',
            'email.email' => 'E-mail inválido.',
            'email.unique' => 'Já existe uma conta com esse e-mail.',
            'telefone.unique' => 'Já existe uma conta com esse telefone.',
            'password.min' => 'A nova senha deve ter ao menos 8 caracteres.',
        ]);

        $update = [
            'nome' => $data['nome'],
            'email' => mb_strtolower(trim($data['email'])),
            'telefone' => $data['telefone'] ?? null,
        ];

        $telefoneMudou = PhoneNumber::nationalDigits($cliente->telefone)
            !== PhoneNumber::nationalDigits($update['telefone']);
        $precisaVerificarTelefone = filled($update['telefone'])
            && ($telefoneMudou || blank($cliente->telefone_verificado_em));

        // A verificação pertence ao número, não à conta em abstrato.
        if ($telefoneMudou) {
            $update['telefone_verificado_em'] = null;
        }
        // O mesmo vale para o e-mail confirmado no cadastro.
        if ($update['email'] !== mb_strtolower(trim((string) $cliente->email))) {
            $update['email_verificado_em'] = null;
        }

        // Só toca no CPF quando enviado (evita apagar um CPF já salvo numa edição
        // que não mexeu no campo). Guarda apenas os dígitos.
        if (array_key_exists('cpf', $data) && filled($data['cpf'])) {
            $update['cpf'] = Cpf::digits($data['cpf']);
        }

        // Só troca a senha quando uma nova é informada. Se a conta já tem senha,
        // exige confirmar a senha atual (contas criadas via Google ainda não têm
        // senha, então podem definir a primeira sem confirmar).
        if (! empty($data['password'])) {
            if (filled($cliente->password)
                && ! PasswordVerifier::matches($data['senhaAtual'] ?? '', $cliente->password)) {
                throw ValidationException::withMessages([
                    'senhaAtual' => 'Senha atual incorreta.',
                ]);
            }
            $update['password'] = $data['password']; // cast 'hashed' faz o hash
        }

        DB::transaction(function () use ($cliente, $data, $update, $precisaVerificarTelefone) {
            $alteracoes = $update;

            if ($precisaVerificarTelefone) {
                if (empty($data['verificationToken'])) {
                    throw ValidationException::withMessages([
                        'verificationToken' => 'Confirme este telefone antes de salvar.',
                    ]);
                }

                $ok = app(PhoneVerificationProvider::class)->consumir(
                    app(CurrentTenant::class)->getOrFail(),
                    $update['telefone'],
                    $data['verificationToken'],
                );

                if (! $ok) {
                    throw ValidationException::withMessages([
                        'verificationToken' => 'Verificação de telefone inválida, expirada ou de outro número.',
                    ]);
                }

                $alteracoes['telefone_verificado_em'] = now();
            }

            $cliente->update($alteracoes);
        });

        return new ClienteResource($cliente->fresh());
    }

    public function logout(Request $request)
    {
        abort_unless($request->user() instanceof Cliente, 403, 'Acesso restrito à conta do cliente.');
        $request->user()->currentAccessToken()->delete();

        return response()->noContent();
    }

    private function encontrarPorIdentificador(string $identificador): ?Cliente
    {
        $base = Cliente::query();

        // E-mail (case-insensitive) ou telefone exatamente como cadastrado.
        $cliente = (clone $base)
            ->where(function ($q) use ($identificador) {
                $q->whereRaw('LOWER(email) = ?', [mb_strtolower($identificador)])
                    ->orWhere('telefone', $identificador);
            })
            ->first();

        if ($cliente) {
            return $cliente;
        }

        // Fallback: compara só os dígitos do telefone (aceita formato livre).
        $digitos = preg_replace('/\D/', '', $identificador);
        if ($digitos === '') {
            return null;
        }

        return (clone $base)->get()->first(
            fn (Cliente $c) => preg_replace('/\D/', '', (string) $c->telefone) === $digitos,
        );
    }

    private function normalizarTelefone(Request $request): void
    {
        if ($request->has('telefone') && PhoneNumber::isValid($request->input('telefone'))) {
            $request->merge(['telefone' => PhoneNumber::format($request->input('telefone'))]);
        }
    }
}

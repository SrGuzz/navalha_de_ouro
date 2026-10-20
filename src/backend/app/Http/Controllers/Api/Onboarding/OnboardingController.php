<?php

namespace App\Http\Controllers\Api\Onboarding;

use App\Enums\DomainProvisioningStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Http\Controllers\Concerns\RespondeVerificacaoEmail;
use App\Http\Controllers\Controller;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Scopes\TenantScope;
use App\Models\TenantDomainProvisioning;
use App\Models\User;
use App\Rules\BrazilianPhone;
use App\Rules\CpfCnpj;
use App\Rules\EmailReal;
use App\Rules\Subdomain;
use App\Support\DomainProvisioning\ProvisioningTimeline;
use App\Support\Onboarding\CadastroDuplicado;
use App\Support\Onboarding\EmailVerification;
use App\Support\PhoneVerification\PhoneVerificationDiagnostics;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use App\Support\Platform\EnderecoIndisponivel;
use App\Support\Platform\SubdomainValidator;
use App\Support\Platform\SystemTenant;
use App\Support\Platform\TenantProvisioningService;
use App\Support\TenantUrlGenerator;
use App\Support\WhatsApp\PhoneNumber;
use App\Support\WhatsApp\WhatsAppNotConfiguredException;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Onboarding PÚBLICO de barbearias — fora do ResolveTenant (CurrentTenant vazio).
 * Reutiliza TenantProvisioningService (criação única), a verificação de telefone
 * (provider configurável, sob o tenant de sistema) e TenantUrlGenerator
 * (redirect). O frontend nunca define tenant_id, role, preço ou trial — tudo vem
 * do banco/serviço.
 */
class OnboardingController extends Controller
{
    use RespondeVerificacaoEmail;

    public function __construct(
        private readonly PhoneVerificationProvider $phoneVerification,
        private readonly PhoneVerificationDiagnostics $diagnostics,
        private readonly EmailVerification $emailVerification,
    ) {}

    /** Checagem do e-mail enquanto a pessoa digita: formato RFC + DNS do domínio. */
    public function emailCheck(Request $request)
    {
        $email = $request->validate(['email' => ['required', 'string', 'max:120', new EmailReal]])['email'];

        return response()->json(['valid' => true, 'jaTemBarbearia' => CadastroDuplicado::emailEmUso($email)]);
    }

    /** O celular já é de quem tem barbearia? (então a nova unidade não tem teste grátis) */
    public function phoneCheck(Request $request)
    {
        $telefone = $request->validate(['telefone' => ['required', 'string', 'max:20', new BrazilianPhone]])['telefone'];

        return response()->json(['valid' => true, 'jaTemBarbearia' => CadastroDuplicado::telefoneEmUso($telefone)]);
    }

    /** O CPF/CNPJ já é responsável por outra barbearia? */
    public function documentCheck(Request $request)
    {
        $documento = $request->validate(['documento' => ['required', 'string', 'max:20', new CpfCnpj]])['documento'];

        return response()->json(['valid' => true, 'jaTemBarbearia' => CadastroDuplicado::documentoEmUso($documento)]);
    }

    /** Envia o código de confirmação para o e-mail informado. */
    public function emailSend(Request $request)
    {
        $email = $request->validate(['email' => ['required', 'string', 'max:120', new EmailReal]])['email'];

        return $this->responderEnvioCodigo($this->emailVerification, $email);
    }

    /** Confere o código e devolve o token que o cadastro exige. */
    public function emailVerify(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'max:120'],
            'code' => ['required', 'string', 'max:12'],
        ]);

        return $this->responderConfirmacaoCodigo($this->emailVerification, $data['email'], $data['code']);
    }

    /**
     * Planos públicos ativos (sem dados sensíveis; preço/trial vêm do banco).
     * Plano sob consulta não expõe o valor — ele é combinado com cada empresa.
     */
    public function plans()
    {
        $popular = $this->planoMaisAssinado();

        return response()->json(
            SaasPlan::where('ativo', true)->orderBy('price_on_request')->orderBy('preco')->get()->map(fn (SaasPlan $p) => [
                'id' => $p->id,
                'nome' => $p->nome,
                'preco' => $p->price_on_request ? null : $p->preco,
                'priceOnRequest' => (bool) $p->price_on_request,
                'billingInterval' => $p->billingInterval()->value,
                'trialDays' => $p->trial_days,
                'maxBarbers' => $p->max_barbers,
                'maxUsers' => $p->max_users,
                'maxClients' => $p->max_clients,
                // Mensagens/mês pela conta de WhatsApp da plataforma (null = ilimitado).
                'maxWhatsappMessages' => $p->max_whatsapp_messages,
                'features' => $p->features ?? [],
                // Só o selo: a quantidade de assinantes não é exposta.
                'popular' => $p->id === $popular,
            ])
        );
    }

    /**
     * Plano com mais assinaturas em uso (trial ou ativas). Empate ou nenhuma
     * assinatura = nenhum destaque, para não eleger um "popular" arbitrário.
     */
    private function planoMaisAssinado(): ?string
    {
        $totais = SaasSubscription::withoutGlobalScopes()
            ->whereIn('status', [SaasSubscriptionStatus::Trialing->value, SaasSubscriptionStatus::Active->value])
            ->selectRaw('saas_plan_id, count(*) as total')
            ->groupBy('saas_plan_id')
            ->orderByDesc('total')
            ->limit(2)
            ->get();

        $primeiro = $totais->get(0);
        if ($primeiro === null || (int) $primeiro->total === (int) ($totais->get(1)?->total ?? -1)) {
            return null;
        }

        return (string) $primeiro->saas_plan_id;
    }

    /** Versões vigentes de Termos/Privacidade (o cadastro deve enviá-las de volta). */
    public function terms()
    {
        return response()->json([
            'termsVersion' => config('onboarding.terms_version'),
            'privacyVersion' => config('onboarding.privacy_version'),
        ]);
    }

    /** Disponibilidade do subdomínio (apenas UX — a garantia é o UNIQUE no banco). */
    public function checkSubdomain(Request $request)
    {
        $subdomain = $request->validate(['subdomain' => ['required', 'string']])['subdomain'];
        $normalizado = SubdomainValidator::normalize($subdomain);
        $reason = SubdomainValidator::unavailableReason($normalizado);

        return response()->json([
            'subdomain' => $normalizado,
            'available' => $reason === null,
            'reason' => $reason,
        ]);
    }

    /** Provider ativo + canal — o frontend usa para decidir o fluxo e o rótulo. */
    public function phoneConfig()
    {
        return response()->json([
            'provider' => config('phone_verification.provider'),
            'channel' => $this->phoneVerification->canal(),
        ]);
    }

    public function phoneDiagnostic(Request $request)
    {
        return $this->diagnostics->record($request, 'onboarding');
    }

    public function phoneSend(Request $request)
    {
        $this->normalizarTelefone($request);
        $data = $request->validate(['telefone' => ['required', 'string', 'max:20', new BrazilianPhone]]);

        try {
            $this->phoneVerification->iniciar(SystemTenant::get(), $data['telefone']);
        } catch (WhatsAppNotConfiguredException) {
            return response()->json(['message' => 'Serviço de verificação indisponível no momento.'], 503);
        } catch (ValidationException) {
            return response()->json(['message' => 'Aguarde antes de solicitar um novo código.'], 429);
        }

        $canal = $this->phoneVerification->canal() === 'whatsapp' ? 'WhatsApp' : 'SMS';

        return response()->json(['message' => "Enviamos um código por {$canal} para o número informado."]);
    }

    public function phoneVerify(Request $request)
    {
        $this->normalizarTelefone($request);
        // Só o telefone é obrigatório; cada provider valida sua própria credencial
        // ('code' no WhatsApp, 'idToken' no Firebase) sem condicional aqui.
        $data = $request->validate(['telefone' => ['required', 'string', 'max:20', new BrazilianPhone]]);

        $resultado = $this->phoneVerification->confirmar(SystemTenant::get(), $data['telefone'], $request->all());

        if (! $resultado->ok) {
            return response()->json(['message' => 'Código inválido ou expirado.'], 422);
        }

        return response()->json(['verified' => true, 'verificationToken' => $resultado->token]);
    }

    public function register(Request $request, TenantProvisioningService $provisioning)
    {
        $owner = $request->input('owner', []);
        if (is_array($owner) && is_string($owner['telefone'] ?? null) && PhoneNumber::isValid($owner['telefone'])) {
            $owner['telefone'] = PhoneNumber::format($owner['telefone']);
            $request->merge(['owner' => $owner]);
        }

        $data = $request->validate([
            'owner.nome' => ['required', 'string', 'min:3', 'max:120'],
            'owner.email' => ['required', 'string', 'max:120', new EmailReal],
            'owner.telefone' => ['required', 'string', 'max:20', new BrazilianPhone],
            // Quem entrou com o Google pode deixar a senha para depois (entra com o Google).
            'owner.password' => [
                Rule::requiredIf(fn () => $this->emailVerification->origem((string) $request->input('emailVerificationToken')) !== 'google'),
                'nullable', 'string', 'min:8', 'confirmed',
            ],
            'barbearia.nome' => ['required', 'string', 'min:3', 'max:120'],
            'barbearia.subdomain' => ['required', 'string', new Subdomain],
            'saasPlanId' => ['required', 'string'],
            'verificationToken' => ['required', 'string'],
            'emailVerificationToken' => ['required', 'string'],
            'acceptedTerms' => ['accepted'], // aceite explícito do usuário (item 19)
            'termsVersion' => ['required', 'string'],
            'privacyVersion' => ['required', 'string'],
            // Mensalidade (planos pagos): preferência de pagamento e documento do
            // responsável. Cartão é cadastrado depois, no painel (Faturas).
            'billingType' => ['nullable', Rule::in(['PIX', 'BOLETO', 'CREDIT_CARD'])],
            'billingDocument' => ['nullable', 'string', 'max:20', new CpfCnpj],
        ], [
            'owner.password.confirmed' => 'A confirmação de senha não confere.',
            'acceptedTerms.accepted' => 'É necessário aceitar os Termos de Uso e a Política de Privacidade.',
            'emailVerificationToken.required' => 'Confirme seu e-mail com o código enviado.',
        ]);

        $sub = SubdomainValidator::normalize($data['barbearia']['subdomain']);
        if (! SubdomainValidator::isAvailable($sub)) {
            throw ValidationException::withMessages([
                'barbearia.subdomain' => match (SubdomainValidator::unavailableReason($sub)) {
                    'reserved' => 'Este subdomínio é reservado.',
                    'taken' => 'Este subdomínio já está em uso.',
                    default => 'Subdomínio inválido.',
                },
            ]);
        }

        // Mesma pessoa pode abrir outra unidade, mas sem um novo teste grátis.
        $semTeste = CadastroDuplicado::responsavelJaTemBarbearia(
            $data['owner']['email'], $data['owner']['telefone'], $data['billingDocument'] ?? null,
        );

        // Plano deve existir E estar ativo (nunca confiar em preço/trial do frontend).
        $plan = SaasPlan::where('id', $data['saasPlanId'])->where('ativo', true)->first();
        if (! $plan) {
            throw ValidationException::withMessages(['saasPlanId' => 'Plano indisponível.']);
        }
        // Sob consulta: o valor é negociado; a equipe coloca a empresa no plano.
        if ($plan->price_on_request) {
            throw ValidationException::withMessages(['saasPlanId' => 'Este plano é sob consulta. Fale com a equipe para contratar.']);
        }

        // Versões de termos precisam bater com as vigentes.
        if ($data['termsVersion'] !== config('onboarding.terms_version')
            || $data['privacyVersion'] !== config('onboarding.privacy_version')) {
            throw ValidationException::withMessages(['acceptedTerms' => 'Versão dos termos desatualizada. Recarregue a página.']);
        }

        // E-mail confirmado por código: o token precisa ser deste e-mail (só é
        // consumido no fim, para não se perder se outra checagem falhar).
        if (! $this->emailVerification->confere($data['owner']['email'], $data['emailVerificationToken'])) {
            throw ValidationException::withMessages(['emailVerificationToken' => 'Confirmação de e-mail inválida, expirada ou de outro e-mail.']);
        }

        // Telefone verificado por OTP: o token é de uso único e amarrado a ESTE telefone.
        if (! $this->phoneVerification->consumir(SystemTenant::get(), $data['owner']['telefone'], $data['verificationToken'])) {
            throw ValidationException::withMessages(['verificationToken' => 'Verificação de telefone inválida, expirada ou de outro número.']);
        }

        try {
            $resultado = $provisioning->provision([
                'id' => $sub,
                'nome' => $data['barbearia']['nome'],
                'subdomain' => $sub,
                'saasPlanId' => $plan->id,
                'semTeste' => $semTeste,
                'owner' => [
                    'nome' => $data['owner']['nome'],
                    'email' => $data['owner']['email'],
                    'telefone' => $data['owner']['telefone'],
                    'password' => $data['owner']['password'] ?? Str::random(40),
                    'telefoneVerificadoEm' => now(),
                    'emailVerificadoEm' => now(),
                ],
                'terms' => [
                    'acceptedAt' => now(),
                    'termsVersion' => $data['termsVersion'],
                    'privacyVersion' => $data['privacyVersion'],
                ],
                'billing' => [
                    'type' => $data['billingType'] ?? null,
                    'document' => filled($data['billingDocument'] ?? null) ? CpfCnpj::digits($data['billingDocument']) : null,
                ],
            ]);
        } catch (QueryException|EnderecoIndisponivel $e) {
            // Corrida/double-submit: subdomínio ou e-mail já usados nesse instante
            // (por outra barbearia ou pelo endereço de uma rede).
            throw ValidationException::withMessages(['barbearia.subdomain' => 'Este subdomínio acabou de ser registrado. Tente outro.']);
        }

        $this->emailVerification->consumir($data['emailVerificationToken']);

        if ($resultado->provisioningToken !== null) {
            return response()->json([
                'mode' => 'provisioning',
                'tenant' => ['id' => $resultado->tenant->id, 'nome' => $resultado->tenant->nome, 'subdomain' => $resultado->tenant->subdomain],
                'provisioningToken' => $resultado->provisioningToken,
            ], 202);
        }

        // Handoff seguro: código de uso único (curta duração) trocado por token no
        // subdomínio — o token real NUNCA vai na URL.
        $code = Str::random(64);
        Cache::put("onboarding:handoff:{$code}", ['userId' => $resultado->owner->id], (int) config('onboarding.handoff_ttl_seconds', 300));

        return response()->json([
            'mode' => 'handoff',
            'tenant' => ['id' => $resultado->tenant->id, 'nome' => $resultado->tenant->nome, 'subdomain' => $resultado->tenant->subdomain],
            'handoffToken' => $code,
            'redirectUrl' => app(TenantUrlGenerator::class)->frontend($resultado->tenant, '/admin/primeiros-passos'),
        ], 201);
    }

    /** Consulta pública, por token opaco, sem expor erro técnico ou credenciais. */
    public function provisioningStatus(string $token)
    {
        abort_unless(strlen($token) === 64, 404);

        $provisioning = TenantDomainProvisioning::with('tenant')
            ->where('public_token_hash', hash('sha256', $token))
            ->firstOrFail();
        $tenant = $provisioning->tenant;
        $ready = $provisioning->status === DomainProvisioningStatus::Active;
        $dominio = $tenant->subdomain.'.'.config('tenant.domain');
        $urls = app(TenantUrlGenerator::class);

        return response()->json([
            'status' => $provisioning->status->value,
            'statusLabel' => $provisioning->status->label(),
            'ready' => $ready,
            'failed' => $provisioning->status === DomainProvisioningStatus::Failed,
            // Tentativa anterior não passou e o job vai tentar de novo sozinho.
            'retrying' => ! $provisioning->status->terminal() && filled($provisioning->last_error),
            'tenant' => ['nome' => $tenant->nome, 'subdomain' => $tenant->subdomain],
            'domain' => $dominio,
            'steps' => ProvisioningTimeline::steps($provisioning, $dominio),
            'loginUrl' => $ready ? $urls->frontend($tenant, '/admin/login') : null,
            'siteUrl' => $ready ? $urls->frontend($tenant, '/') : null,
            'startedAt' => $provisioning->created_at?->toIso8601String(),
            'completedAt' => $provisioning->completed_at?->toIso8601String(),
            'updatedAt' => $provisioning->updated_at?->toIso8601String(),
        ]);
    }

    /** Troca o código de handoff (uso único) por um token de sessão do owner. */
    public function handoff(Request $request)
    {
        $code = $request->validate(['code' => ['required', 'string']])['code'];

        $payload = Cache::pull("onboarding:handoff:{$code}"); // uso único
        if (! $payload) {
            throw ValidationException::withMessages(['code' => 'Sessão de onboarding inválida ou expirada.']);
        }

        $user = User::withoutGlobalScope(TenantScope::class)->find($payload['userId']);
        if (! $user) {
            throw ValidationException::withMessages(['code' => 'Usuário não encontrado.']);
        }

        $token = $user->createToken('onboarding-handoff')->plainTextToken;

        return response()->json([
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'nome' => $user->name,
                'email' => $user->email,
                'perfil' => 'dono',
                'barbeiroId' => null,
            ],
        ]);
    }

    private function normalizarTelefone(Request $request): void
    {
        if ($request->has('telefone') && PhoneNumber::isValid($request->input('telefone'))) {
            $request->merge(['telefone' => PhoneNumber::format($request->input('telefone'))]);
        }
    }
}

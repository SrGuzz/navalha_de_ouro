<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\TenantStatus;
use App\Enums\UserType;
use App\Enums\WhatsAppMode;
use App\Jobs\PrepareSaasRecurrence;
use App\Mail\EmailVerificationCodeMail;
use App\Mail\LembreteAcessoMail;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Onboarding\EmailVerification;
use App\Support\Platform\TenantProvisioningService;
use App\Support\TenantUrlGenerator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase H — onboarding público. Testes de API (autorização e comportamento) + um
 * E2E do fluxo principal. Dependências externas mockadas (Http::fake).
 */
class OnboardingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Rate limiting é validado por rota (route:list) — aqui focamos na lógica;
        // o throttle compartilha estado entre os testes e geraria 429 espúrios.
        $this->withoutMiddleware(ThrottleRequests::class);
        // O onboarding é testado com o fluxo de OTP por WhatsApp — fixa esse
        // provider (o padrão da app é 'firebase').
        config()->set('phone_verification.provider', 'whatsapp');
        config()->set('whatsapp.platform.provider', 'meta');
        config()->set('whatsapp.platform.phone_number_id', 'PLATFORM_PN');
        config()->set('whatsapp.platform.access_token', 'PLATFORM_TOKEN');
        $i = 0;
        Http::fake(function () use (&$i) {
            return Http::response(['messages' => [['id' => 'wamid.'.(++$i)]]], 200);
        });
    }

    private function plano(array $o = []): SaasPlan
    {
        return SaasPlan::create(array_merge([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '129.90', 'billing_interval' => 'monthly',
            'trial_days' => 14, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ], $o));
    }

    private function codigoEnviado(): string
    {
        $ultima = collect(Http::recorded())->last();

        return (string) data_get($ultima[0]->data(), 'template.components.0.parameters.0.text');
    }

    /** Executa send+verify pelo endpoint e devolve o token de verificação. */
    private function verificarTelefone(string $telefone): string
    {
        $this->postJson('/api/onboarding/phone/send', ['telefone' => $telefone])->assertOk();
        $codigo = $this->codigoEnviado();

        return $this->postJson('/api/onboarding/phone/verify', ['telefone' => $telefone, 'code' => $codigo])
            ->assertOk()->json('verificationToken');
    }

    /** Executa send+verify do e-mail pelo endpoint e devolve o token de confirmação. */
    private function verificarEmail(string $email): string
    {
        Mail::fake();
        $this->postJson('/api/onboarding/email/send', ['email' => $email])->assertOk();
        $codigo = null;
        Mail::assertSent(EmailVerificationCodeMail::class, function (EmailVerificationCodeMail $mail) use (&$codigo, $email) {
            $codigo = $mail->codigo;

            return $mail->hasTo($email);
        });

        return $this->postJson('/api/onboarding/email/verify', ['email' => $email, 'code' => $codigo])
            ->assertOk()->json('verificationToken');
    }

    /** Payload do cadastro; sem 'emailVerificationToken' explícito, confirma o e-mail do dono antes. */
    private function payload(array $o = []): array
    {
        $payload = $this->payloadBase($o);
        if (! array_key_exists('emailVerificationToken', $o)) {
            $payload['emailVerificationToken'] = $this->verificarEmail($payload['owner']['email']);
        }

        return $payload;
    }

    private function payloadBase(array $o = []): array
    {
        return array_replace_recursive([
            'owner' => ['nome' => 'Dona da Barbearia', 'email' => 'dona@nova.com', 'telefone' => '11999990000', 'password' => 'segredo123', 'password_confirmation' => 'segredo123'],
            'barbearia' => ['nome' => 'Nova Barbearia', 'subdomain' => 'novabarbearia'],
            'saasPlanId' => '',
            'verificationToken' => '',
            'emailVerificationToken' => '',
            'acceptedTerms' => true,
            'termsVersion' => config('onboarding.terms_version'),
            'privacyVersion' => config('onboarding.privacy_version'),
        ], $o);
    }

    /** Cadastro completo pelo endpoint; devolve a resposta. */
    private function cadastrar(SaasPlan $plano, array $o = [])
    {
        $telefone = $o['owner']['telefone'] ?? '11999990000';
        $token = $this->verificarTelefone($telefone);

        return $this->postJson('/api/onboarding/register', $this->payload(array_merge([
            'saasPlanId' => $plano->id, 'verificationToken' => $token,
        ], $o)));
    }

    // --- Planos ---

    public function test_lista_apenas_planos_ativos(): void
    {
        $this->plano(['nome' => 'Ativo']);
        $this->plano(['nome' => 'Inativo', 'ativo' => false]);

        $resp = $this->getJson('/api/onboarding/plans')->assertOk();
        $nomes = array_column($resp->json(), 'nome');
        $this->assertContains('Ativo', $nomes);
        $this->assertNotContains('Inativo', $nomes);
    }

    public function test_plano_inativo_nao_pode_ser_escolhido(): void
    {
        $plano = $this->plano(['ativo' => false]);
        $this->cadastrar($plano)->assertStatus(422)->assertJsonValidationErrorFor('saasPlanId');
    }

    public function test_plano_sob_consulta_nao_expoe_preco(): void
    {
        $this->plano(['nome' => 'Rede', 'preco' => '899.00', 'price_on_request' => true]);

        $rede = collect($this->getJson('/api/onboarding/plans')->assertOk()->json())->firstWhere('nome', 'Rede');
        $this->assertTrue($rede['priceOnRequest']);
        $this->assertNull($rede['preco']);
    }

    public function test_plano_com_mais_assinaturas_vem_marcado_como_popular(): void
    {
        $start = $this->plano(['nome' => 'Start']);
        $pro = $this->plano(['nome' => 'Pro']);
        $assinar = function (SaasPlan $plano, string $status, string $tenant) {
            $this->criarTenant($tenant, $tenant);
            SaasSubscription::withoutGlobalScopes()->create([
                'tenant_id' => $tenant, 'saas_plan_id' => $plano->id, 'status' => $status,
            ]);
        };

        // Sem assinaturas: ninguém é "popular".
        $this->assertSame([], collect($this->getJson('/api/onboarding/plans')->json())->where('popular', true)->all());

        $assinar($pro, 'active', 't1');
        $assinar($pro, 'trialing', 't2');
        $assinar($start, 'active', 't3');
        $assinar($start, 'canceled', 't4'); // canceladas não contam
        $assinar($start, 'canceled', 't5');

        $planos = collect($this->getJson('/api/onboarding/plans')->assertOk()->json())->keyBy('nome');
        $this->assertTrue($planos['Pro']['popular']);
        $this->assertFalse($planos['Start']['popular']);
        $this->assertArrayNotHasKey('assinantes', $planos['Pro']); // a contagem não vaza

        // Empate: nenhum destaque.
        $assinar($start, 'active', 't6');
        $this->assertSame([], collect($this->getJson('/api/onboarding/plans')->json())->where('popular', true)->all());
    }

    public function test_plano_publico_informa_a_franquia_de_whatsapp(): void
    {
        $this->plano(['nome' => 'Pro', 'max_whatsapp_messages' => 2000]);
        $this->plano(['nome' => 'Premium', 'max_whatsapp_messages' => null]);

        $planos = collect($this->getJson('/api/onboarding/plans')->assertOk()->json())->keyBy('nome');
        $this->assertSame(2000, $planos['Pro']['maxWhatsappMessages']);
        $this->assertNull($planos['Premium']['maxWhatsappMessages']);
    }

    public function test_plano_sob_consulta_nao_aceita_autocadastro(): void
    {
        $plano = $this->plano(['price_on_request' => true]);
        $this->cadastrar($plano)->assertStatus(422)->assertJsonValidationErrorFor('saasPlanId');
        $this->assertDatabaseMissing('tenants', ['subdomain' => 'novabarbearia']);
    }

    // --- Subdomínio ---

    public function test_subdominio_valido_disponivel(): void
    {
        $this->postJson('/api/onboarding/subdomain/check', ['subdomain' => 'MinhaBarbearia'])
            ->assertOk()->assertJson(['subdomain' => 'minhabarbearia', 'available' => true]);
    }

    public function test_check_subdomain_rejeita_valores_que_nao_sao_strings(): void
    {
        foreach ([['array'], (object) ['value' => 'barbearia'], null] as $value) {
            $this->postJson('/api/onboarding/subdomain/check', ['subdomain' => $value])
                ->assertStatus(422)->assertJsonValidationErrorFor('subdomain');
        }
    }

    public function test_subdominio_duplicado_rejeitado(): void
    {
        $this->criarTenant('t-x', 'jaexiste');
        $this->cadastrar($this->plano(), ['barbearia' => ['subdomain' => 'jaexiste']])
            ->assertStatus(422)->assertJsonValidationErrorFor('barbearia.subdomain');
    }

    public function test_subdominio_reservado_rejeitado(): void
    {
        $this->cadastrar($this->plano(), ['barbearia' => ['subdomain' => 'admin']])
            ->assertStatus(422)->assertJsonValidationErrorFor('barbearia.subdomain');
    }

    public function test_concorrencia_nao_cria_dois_tenants_com_mesmo_subdominio(): void
    {
        $plano = $this->plano();
        $this->cadastrar($plano, ['barbearia' => ['subdomain' => 'unica']])->assertCreated();
        // Segundo cadastro com o mesmo subdomínio é rejeitado (UNIQUE + checagem).
        $this->cadastrar($plano, ['owner' => ['email' => 'outra@x.com', 'telefone' => '11988887777'], 'barbearia' => ['subdomain' => 'unica']])
            ->assertStatus(422);
        $this->assertSame(1, Tenant::where('subdomain', 'unica')->count());
    }

    // --- OTP ---

    public function test_otp_recusa_telefone_invalido_antes_do_envio(): void
    {
        $this->postJson('/api/onboarding/phone/send', ['telefone' => '12345'])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('telefone');

        Http::assertNothingSent();
    }

    public function test_otp_valido_permite_concluir(): void
    {
        $this->cadastrar($this->plano())->assertCreated();
    }

    public function test_otp_expirado_bloqueia(): void
    {
        $plano = $this->plano();
        $token = $this->verificarTelefone('11999990000');
        $this->travel(20)->minutes(); // além do verification_ttl (15)

        $this->postJson('/api/onboarding/register', $this->payload(['saasPlanId' => $plano->id, 'verificationToken' => $token]))
            ->assertStatus(422)->assertJsonValidationErrorFor('verificationToken');
    }

    public function test_otp_de_outro_telefone_nao_pode_ser_reutilizado(): void
    {
        $plano = $this->plano();
        $token = $this->verificarTelefone('11999990000'); // verifica A

        // Registra com telefone B usando o token de A.
        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $token,
            'owner' => ['telefone' => '11977776666'],
        ]))->assertStatus(422)->assertJsonValidationErrorFor('verificationToken');
    }

    // --- Confirmação do e-mail ---

    public function test_cadastro_exige_email_confirmado(): void
    {
        $plano = $this->plano();
        $token = $this->verificarTelefone('11999990000');

        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $token, 'emailVerificationToken' => '',
        ]))->assertStatus(422)->assertJsonPath('errors.emailVerificationToken.0', 'Confirme seu e-mail com o código enviado.');
        $this->assertNull(Tenant::find('novabarbearia'));
    }

    public function test_confirmacao_de_outro_email_nao_vale(): void
    {
        $plano = $this->plano();
        $tokenEmail = $this->verificarEmail('outra@nova.com');
        $tokenTelefone = $this->verificarTelefone('11999990000');

        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $tokenTelefone, 'emailVerificationToken' => $tokenEmail,
        ]))->assertStatus(422)->assertJsonValidationErrorFor('emailVerificationToken');

        // O telefone não foi consumido: dá para corrigir só o e-mail e concluir.
        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $tokenTelefone,
        ]))->assertCreated();
    }

    public function test_confirmacao_de_email_e_de_uso_unico(): void
    {
        $plano = $this->plano();
        $tokenEmail = $this->verificarEmail('dona@nova.com');
        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $this->verificarTelefone('11999990000'), 'emailVerificationToken' => $tokenEmail,
        ]))->assertCreated();

        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $this->verificarTelefone('11988887777'), 'emailVerificationToken' => $tokenEmail,
            'owner' => ['telefone' => '11988887777'], 'barbearia' => ['subdomain' => 'outra-barbearia'],
        ]))->assertStatus(422)->assertJsonValidationErrorFor('emailVerificationToken');
    }

    // --- Mesma pessoa, nova unidade: sem novo teste grátis ---

    private function assinaturaDe(string $subdominio): SaasSubscription
    {
        $tenant = Tenant::where('subdomain', $subdominio)->firstOrFail();

        return SaasSubscription::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();
    }

    public function test_primeira_barbearia_tem_teste_e_a_segunda_da_mesma_pessoa_nao(): void
    {
        $plano = $this->plano(); // 14 dias de teste
        $this->cadastrar($plano)->assertCreated();
        $primeira = $this->assinaturaDe('novabarbearia');
        $this->assertSame(SaasSubscriptionStatus::Trialing, $primeira->status);

        // Mesmo e-mail, outro celular: a segunda unidade é criada, mas sem teste.
        $this->cadastrar($plano, ['owner' => ['telefone' => '11977776666'], 'barbearia' => ['subdomain' => 'segunda']])->assertCreated();
        $segunda = $this->assinaturaDe('segunda');

        $this->assertNull($segunda->trial_ends_at);
        $this->assertSame(SaasSubscriptionStatus::Active, $segunda->status);
        $this->assertTrue($segunda->current_period_end->isSameDay(now())); // 1ª mensalidade vence hoje
        $this->assertDatabaseHas('saas_billing_audit_logs', ['saas_subscription_id' => $segunda->id, 'event' => 'trial_skipped_existing_owner']);
    }

    public function test_celular_ou_documento_ja_usados_tambem_tiram_o_teste(): void
    {
        // Sem teste e com documento, a recorrência no Asaas é preparada na hora (fila).
        Bus::fake([PrepareSaasRecurrence::class]);
        $plano = $this->plano();
        $this->cadastrar($plano, ['billingType' => 'PIX', 'billingDocument' => '529.982.247-25'])->assertCreated();

        $this->cadastrar($plano, ['owner' => ['email' => 'outra@nova.com'], 'barbearia' => ['subdomain' => 'mesmo-celular']])->assertCreated();
        $this->assertNull($this->assinaturaDe('mesmo-celular')->trial_ends_at);

        $this->cadastrar($plano, [
            'owner' => ['email' => 'terceira@nova.com', 'telefone' => '11966665555'],
            'barbearia' => ['subdomain' => 'mesmo-documento'],
            'billingType' => 'PIX', 'billingDocument' => '52998224725',
        ])->assertCreated();
        $this->assertNull($this->assinaturaDe('mesmo-documento')->trial_ends_at);
        Bus::assertDispatched(PrepareSaasRecurrence::class, fn ($job) => $job->tenantId === 'mesmo-documento');
    }

    public function test_checagens_avisam_quem_ja_tem_barbearia(): void
    {
        $this->cadastrar($this->plano(), ['billingType' => 'PIX', 'billingDocument' => '52998224725'])->assertCreated();

        $this->postJson('/api/onboarding/email/check', ['email' => 'DONA@nova.com'])->assertOk()->assertJsonPath('jaTemBarbearia', true);
        $this->postJson('/api/onboarding/phone/check', ['telefone' => '(11) 99999-0000'])->assertOk()->assertJsonPath('jaTemBarbearia', true);
        $this->postJson('/api/onboarding/document/check', ['documento' => '529.982.247-25'])->assertOk()->assertJsonPath('jaTemBarbearia', true);

        $this->postJson('/api/onboarding/email/check', ['email' => 'outra@nova.com'])->assertOk()->assertJsonPath('jaTemBarbearia', false);
        $this->postJson('/api/onboarding/phone/check', ['telefone' => '11977776666'])->assertOk()->assertJsonPath('jaTemBarbearia', false);
    }

    // --- Cadastro com o Google ---

    public function test_quem_confirmou_o_email_com_o_google_pode_deixar_a_senha_para_depois(): void
    {
        $plano = $this->plano();
        $token = app(EmailVerification::class)->emitirConfirmado('dona@nova.com', 'google');

        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $this->verificarTelefone('11999990000'), 'emailVerificationToken' => $token,
            'owner' => ['password' => null, 'password_confirmation' => null],
        ]))->assertCreated();

        $dono = User::withoutGlobalScopes()->where('email', 'dona@nova.com')->firstOrFail();
        $this->assertNotEmpty($dono->password); // senha aleatória: entra com o Google
    }

    public function test_sem_google_a_senha_continua_obrigatoria(): void
    {
        $plano = $this->plano();

        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $this->verificarTelefone('11999990000'),
            'owner' => ['password' => null, 'password_confirmation' => null],
        ]))->assertStatus(422)->assertJsonValidationErrorFor('owner.password');
    }

    // --- Limite de requisições por rota ---

    public function test_buscas_de_endereco_nao_gastam_o_limite_do_envio_do_codigo(): void
    {
        $this->withMiddleware();
        Mail::fake();

        // Digitar o endereço dispara várias checagens (antes dividiam o contador).
        for ($i = 0; $i < 12; $i++) {
            $this->postJson('/api/onboarding/subdomain/check', ['subdomain' => 'barbearia'.$i])->assertOk();
            $this->postJson('/api/onboarding/email/check', ['email' => 'dona@nova.com'])->assertOk();
        }

        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])->assertOk();
    }

    // --- Entrar no painel pela página da AW Code ---

    public function test_busca_o_painel_pelo_endereco_da_barbearia(): void
    {
        $resposta = $this->cadastrar($this->plano())->assertCreated();
        $sub = Tenant::where('subdomain', 'novabarbearia')->firstOrFail();
        $sub->update(['status' => TenantStatus::Active]);

        $this->getJson('/api/onboarding/barbearias/NovaBarbearia')->assertOk()
            ->assertJsonPath('nome', 'Nova Barbearia')
            ->assertJsonPath('loginUrl', app(TenantUrlGenerator::class)->frontend($sub->fresh(), '/admin/login'));
        $this->getJson('/api/onboarding/barbearias/nao-existe')->assertNotFound();
        $this->assertNotNull($resposta);
    }

    public function test_lembrete_de_acesso_nao_revela_se_o_email_existe(): void
    {
        $this->cadastrar($this->plano())->assertCreated();
        Tenant::where('subdomain', 'novabarbearia')->update(['status' => TenantStatus::Active->value]);
        Mail::fake();

        $existe = $this->postJson('/api/onboarding/lembrar-acesso', ['email' => 'Dona@Nova.com'])->assertOk()->json('message');
        $naoExiste = $this->postJson('/api/onboarding/lembrar-acesso', ['email' => 'ninguem@nova.com'])->assertOk()->json('message');

        $this->assertSame($existe, $naoExiste);
        Mail::assertQueued(LembreteAcessoMail::class, fn (LembreteAcessoMail $m) => $m->hasTo('dona@nova.com')
            && $m->barbearias[0]['nome'] === 'Nova Barbearia');
        Mail::assertQueuedCount(1);
    }

    // --- Barbearia nova começa zerada e fora do ar ---

    public function test_barbearia_nova_comeca_fechada_e_em_preparacao(): void
    {
        $this->cadastrar($this->plano())->assertCreated();
        $tenant = Tenant::where('subdomain', 'novabarbearia')->firstOrFail();

        $this->assertFalse(collect($tenant->horarios)->contains(fn ($d) => $d['aberto']));
        $tenant->update(['status' => TenantStatus::Active]);
        $this->getJson('http://novabarbearia.'.config('tenant.domain').'/api/barbearia')->assertOk()->assertJsonPath('pronto', false);
    }

    public function test_cadastro_rejeita_email_com_formato_invalido(): void
    {
        $plano = $this->plano();
        $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => 'x', 'emailVerificationToken' => 'x',
            'owner' => ['email' => 'dona@@nova.com'],
        ]))->assertStatus(422)->assertJsonValidationErrors(['owner.email' => 'Formato de e-mail inválido. Confira se digitou certo.']);
    }

    // --- Segurança: frontend não define campos privilegiados ---

    public function test_frontend_nao_define_tenant_id(): void
    {
        $plano = $this->plano();
        $this->cadastrar($plano, ['id' => 'HACK', 'tenant_id' => 'HACK', 'barbearia' => ['subdomain' => 'legit']])->assertCreated();

        $this->assertNull(Tenant::find('HACK'));
        $this->assertNotNull(Tenant::where('subdomain', 'legit')->first()); // id = subdomínio
    }

    public function test_frontend_nao_define_role_platform_admin(): void
    {
        $this->cadastrar($this->plano())->assertCreated();
        $tenant = Tenant::where('subdomain', 'novabarbearia')->first();
        $owner = User::withoutGlobalScope(TenantScope::class)->where('tenant_id', $tenant->id)->first();

        $this->assertSame(UserType::Tenant, $owner->user_type);
        $this->assertTrue($owner->hasRole('dono'));
        $this->assertFalse($owner->isPlatformAdmin());
    }

    public function test_frontend_nao_altera_preco_nem_trial(): void
    {
        $plano = $this->plano(['preco' => '129.90', 'trial_days' => 14]);
        $this->cadastrar($plano, ['preco' => 1, 'trialDays' => 999])->assertCreated();

        $tenant = Tenant::where('subdomain', 'novabarbearia')->first();
        $sub = SaasSubscription::where('tenant_id', $tenant->id)->first();
        // Trial vem do plano (14d), não dos 999 do frontend.
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
        $this->assertEqualsWithDelta(14, now()->diffInDays($sub->trial_ends_at, false), 1);
    }

    // --- Provisionamento correto + defaults ---

    public function test_provisiona_tenant_owner_e_subscription_corretos(): void
    {
        $plano = $this->plano();
        $this->cadastrar($plano)->assertCreated();

        $tenant = Tenant::where('subdomain', 'novabarbearia')->first();
        $this->assertNotNull($tenant);
        $this->assertSame(TenantStatus::Active, $tenant->status);
        $this->assertSame(WhatsAppMode::Platform, $tenant->whatsapp_mode);   // default
        $this->assertFalse((bool) $tenant->online_payment_enabled);          // pagamentos off
        $this->assertNotNull($tenant->onboarding_completed_at);

        $owner = User::withoutGlobalScope(TenantScope::class)->where('tenant_id', $tenant->id)->first();
        $this->assertSame($tenant->id, $owner->tenant_id);
        $this->assertNotNull($owner->telefone_verificado_em);

        $sub = SaasSubscription::where('tenant_id', $tenant->id)->first();
        $this->assertSame($tenant->id, $sub->tenant_id);
        $this->assertSame($plano->id, $sub->saas_plan_id);
        $this->assertSame(SaasSubscriptionStatus::Trialing, $sub->status);
    }

    public function test_register_rejeita_telefone_owner_que_nao_e_string_sem_criar_tenant(): void
    {
        $plano = $this->plano();
        $values = [
            ['array', ['11999990000']],
            ['objeto', (object) ['number' => '11999990000']],
            ['null', null],
        ];

        foreach ($values as [$suffix, $telefone]) {
            $email = 'owner-'.$suffix.'@nova.com';
            $subdomain = 'telefone-'.$suffix;
            $payload = $this->payloadBase([
                'owner' => [
                    'email' => $email,
                    'telefone' => $telefone,
                ],
                'barbearia' => ['subdomain' => $subdomain],
                'saasPlanId' => $plano->id,
                'verificationToken' => $this->verificarTelefone('11999990000'),
                'emailVerificationToken' => $this->verificarEmail($email),
            ]);

            $this->postJson('/api/onboarding/register', $payload)
                ->assertStatus(422)->assertJsonValidationErrorFor('owner.telefone');
            $this->assertDatabaseMissing('tenants', ['subdomain' => $subdomain]);
        }
    }

    // --- Termos ---

    public function test_termos_precisam_ser_aceitos(): void
    {
        $this->cadastrar($this->plano(), ['acceptedTerms' => false])
            ->assertStatus(422)->assertJsonValidationErrorFor('acceptedTerms');
    }

    public function test_aceite_dos_termos_e_registrado(): void
    {
        $this->cadastrar($this->plano())->assertCreated();
        $tenant = Tenant::where('subdomain', 'novabarbearia')->first();

        $this->assertNotNull($tenant->accepted_terms_at);
        $this->assertSame(config('onboarding.terms_version'), $tenant->terms_version);
    }

    // --- Redirect / handoff ---

    public function test_redirect_usa_tenant_url_generator(): void
    {
        $resp = $this->cadastrar($this->plano())->assertCreated();
        $tenant = Tenant::where('subdomain', 'novabarbearia')->first();

        $this->assertSame(app(TenantUrlGenerator::class)->frontend($tenant, '/admin/primeiros-passos'), $resp->json('redirectUrl'));
    }

    public function test_handoff_troca_codigo_por_token(): void
    {
        $resp = $this->cadastrar($this->plano())->assertCreated();
        $code = $resp->json('handoffToken');

        $r = $this->postJson('/api/onboarding/handoff', ['code' => $code])
            ->assertOk()->assertJsonPath('user.perfil', 'dono');
        $this->assertNotEmpty($r->json('token'));

        // Uso único: segundo uso falha.
        $this->postJson('/api/onboarding/handoff', ['code' => $code])->assertStatus(422);
    }

    // --- Rollback / double submit ---

    public function test_falha_no_provisionamento_faz_rollback(): void
    {
        $antes = Tenant::count();
        // Owner sem nome → User::create falha DENTRO da transação.
        try {
            app(TenantProvisioningService::class)->provision([
                'id' => 'rollbacktest', 'nome' => 'X', 'subdomain' => 'rollbacktest',
                'saasPlanId' => $this->plano()->id,
                'owner' => ['email' => 'x@x.com', 'password' => 'segredo123'], // sem 'nome'
            ]);
            $this->fail('Esperava exceção no provisionamento.');
        } catch (\Throwable) {
            // esperado
        }

        $this->assertSame($antes, Tenant::count()); // nada persistido
        $this->assertNull(Tenant::find('rollbacktest'));
    }

    public function test_double_submit_nao_duplica_tenant(): void
    {
        $plano = $this->plano();
        $this->cadastrar($plano)->assertCreated();
        // Reenvio idêntico (token já consumido + subdomínio tomado) → rejeitado.
        $this->postJson('/api/onboarding/register', $this->payload(['saasPlanId' => $plano->id, 'verificationToken' => 'qualquer']))
            ->assertStatus(422);
        $this->assertSame(1, Tenant::where('subdomain', 'novabarbearia')->count());
    }

    // --- Autorização ---

    public function test_owner_nao_acessa_painel_da_plataforma(): void
    {
        $this->cadastrar($this->plano())->assertCreated();
        $tenant = Tenant::where('subdomain', 'novabarbearia')->first();
        $owner = User::withoutGlobalScope(TenantScope::class)->where('tenant_id', $tenant->id)->first();

        Sanctum::actingAs($owner);
        app(CurrentTenant::class)->forget();
        $this->getJson('/api/platform/dashboard')->assertForbidden();
    }

    // --- E2E do fluxo principal (item 32) ---

    public function test_e2e_fluxo_completo_de_onboarding(): void
    {
        $plano = $this->plano(['nome' => 'Pro', 'trial_days' => 14]);

        // 1. lista planos
        $this->getJson('/api/onboarding/plans')->assertOk();
        // 2. checa subdomínio
        $this->postJson('/api/onboarding/subdomain/check', ['subdomain' => 'barbearia-e2e'])
            ->assertOk()->assertJsonPath('available', true);
        // 3. envia + 4. verifica OTP
        $token = $this->verificarTelefone('11955554444');
        // 5. registra
        $resp = $this->postJson('/api/onboarding/register', $this->payload([
            'saasPlanId' => $plano->id, 'verificationToken' => $token,
            'owner' => ['telefone' => '11955554444', 'email' => 'e2e@nova.com'],
            'barbearia' => ['nome' => 'Barbearia E2E', 'subdomain' => 'barbearia-e2e'],
        ]))->assertCreated();
        // 6. handoff → token de sessão
        $sessao = $this->postJson('/api/onboarding/handoff', ['code' => $resp->json('handoffToken')])->assertOk();

        $this->assertNotEmpty($sessao->json('token'));
        $this->assertDatabaseHas('tenants', ['subdomain' => 'barbearia-e2e', 'status' => 'active']);
        $dono = User::withoutGlobalScope(TenantScope::class)->where('email', 'e2e@nova.com')->firstOrFail();
        $this->assertNotNull($dono->email_verified_at);
        $this->assertNotNull($dono->telefone_verificado_em);
        $this->assertDatabaseHas('saas_subscriptions', ['tenant_id' => 'barbearia-e2e', 'status' => 'trialing']);
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'tenant_provisioned', 'target_id' => 'barbearia-e2e']);
    }
}

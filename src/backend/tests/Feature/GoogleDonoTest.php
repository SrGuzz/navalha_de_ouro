<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Onboarding\EmailVerification;
use App\Support\Platform\TenantProvisioningService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * "Entrar com Google" do dono/equipe: login no painel (só quem já tem acesso)
 * e cadastro de barbearia (nome e e-mail confirmado vêm do Google). O Google
 * é simulado com Http::fake; o callback é o mesmo dos clientes.
 */
class GoogleDonoTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $barbearia;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('services.google.client_id', 'cid');
        config()->set('services.google.client_secret', 'secret');
        config()->set('services.google.redirect', 'http://localhost/api/auth/google/callback');
        config()->set('app.frontend_url', 'http://localhost:5173');
        // URLs reais da barbearia (sem o atalho de desenvolvimento).
        config()->set('tenant.local_subdomain', null);

        $this->barbearia = app(TenantProvisioningService::class)->provision([
            'id' => 'nova', 'nome' => 'Nova Barbearia', 'subdomain' => 'nova',
            'owner' => ['nome' => 'Dona Nova', 'email' => 'dona@nova.com', 'telefone' => '(31) 99999-7777', 'password' => 'senha-forte-1'],
        ])->tenant;
        // As requisições dos testes rodam sob o tenant do contexto: a barbearia nova.
        app(CurrentTenant::class)->set($this->barbearia);
    }

    private function googleDevolve(string $email, bool $verificado = true): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'at'], 200),
            'www.googleapis.com/oauth2/v3/userinfo' => Http::response(['sub' => 'google-dona-nova', 'email' => $email, 'email_verified' => $verificado, 'name' => 'Dona Nova'], 200),
        ]);
    }

    /** Inicia o OAuth e devolve o `state` que o Google receberia. */
    private function state(string $url): string
    {
        $location = $this->get($url)->assertRedirect()->headers->get('Location');
        parse_str((string) parse_url($location, PHP_URL_QUERY), $query);

        return (string) $query['state'];
    }

    /** Endereço público da barbearia "nova" (onde o SPA recebe o retorno). */
    private function urlPainel(string $path): string
    {
        return (config('tenant.https', true) ? 'https' : 'http').'://nova.'.config('tenant.domain').$path;
    }

    private function urlTenant(string $path): string
    {
        return 'http://nova.'.config('tenant.domain').$path;
    }

    public function test_dono_entra_no_painel_com_o_google(): void
    {
        $this->googleDevolve('Dona@Nova.com');
        $state = $this->state($this->urlTenant('/api/auth/google/redirect?para=equipe'));

        $destino = $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))->assertRedirect()->headers->get('Location');

        $this->assertStringContainsString('/admin/login/google#token=', $destino);
        $dono = User::withoutGlobalScopes()->where('email', 'dona@nova.com')->firstOrFail();
        $this->assertSame(1, $dono->tokens()->count());
    }

    public function test_email_sem_acesso_ao_painel_nao_entra_nem_vira_conta(): void
    {
        $this->googleDevolve('estranho@gmail.com');
        $state = $this->state($this->urlTenant('/api/auth/google/redirect?para=equipe'));

        $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))
            ->assertRedirect($this->urlPainel('/admin/login?erro=google_sem_conta'));
        $this->assertNull(User::withoutGlobalScopes()->where('email', 'estranho@gmail.com')->first());
    }

    public function test_email_nao_verificado_pelo_google_e_recusado(): void
    {
        $this->googleDevolve('dona@nova.com', verificado: false);
        $state = $this->state($this->urlTenant('/api/auth/google/redirect?para=equipe'));

        $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))
            ->assertRedirect($this->urlPainel('/admin/login?erro=google'));
    }

    public function test_dono_de_outra_barbearia_nao_entra_nesta(): void
    {
        app(TenantProvisioningService::class)->provision([
            'id' => 'outra', 'nome' => 'Outra', 'subdomain' => 'outra',
            'owner' => ['nome' => 'Outro Dono', 'email' => 'outro@x.com', 'telefone' => '(31) 98888-7777', 'password' => 'senha-forte-1'],
        ]);
        $this->googleDevolve('outro@x.com');
        $state = $this->state($this->urlTenant('/api/auth/google/redirect?para=equipe'));

        $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))
            ->assertRedirect($this->urlPainel('/admin/login?erro=google_sem_conta'));
    }

    public function test_cadastro_com_google_entrega_nome_e_email_confirmado_uma_unica_vez(): void
    {
        $this->googleDevolve('novo.dono@gmail.com');
        $state = $this->state('/api/onboarding/google/redirect');

        $destino = $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))->assertRedirect()->headers->get('Location');
        $this->assertStringContainsString('/cadastrar-barbearia#google=', $destino);
        $codigo = substr($destino, strpos($destino, '#google=') + 8);

        $dados = $this->postJson('/api/onboarding/google/handoff', ['code' => $codigo])->assertOk()
            ->assertJsonPath('nome', 'Dona Nova')
            ->assertJsonPath('email', 'novo.dono@gmail.com')
            ->json();

        $verificacao = app(EmailVerification::class);
        $this->assertTrue($verificacao->confere('novo.dono@gmail.com', $dados['emailVerificationToken']));
        $this->assertSame('google', $verificacao->origem($dados['emailVerificationToken']));

        $this->postJson('/api/onboarding/google/handoff', ['code' => $codigo])->assertStatus(410);
    }

    public function test_state_nao_pode_ser_reutilizado(): void
    {
        $this->googleDevolve('dona@nova.com');
        $state = $this->state($this->urlTenant('/api/auth/google/redirect?para=equipe'));
        $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))->assertRedirect();

        $this->get('/api/auth/google/callback?code=c&state='.urlencode($state))
            ->assertRedirect('http://localhost:5173/login?erro=google');
    }
}

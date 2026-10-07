<?php

namespace Tests\Feature;

use App\Enums\UserType;
use App\Models\Cliente;
use App\Models\SaasPlan;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Laravel\Sanctum\Sanctum;
use Tests\Feature\Concerns\ConfirmaEmailCliente;
use Tests\TestCase;

/** Limite de clientes por plano SaaS: quem atinge o teto não cadastra mais até trocar de plano. */
class LimiteClientesPlanoTest extends TestCase
{
    use ConfirmaEmailCliente;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware(ThrottleRequests::class);
        $this->mock(PhoneVerificationProvider::class)
            ->shouldReceive('consumir')
            ->andReturnUsing(fn ($tenant, $phone, $token) => $token === 'telefone-ok');
    }

    private function plano(?int $maxClientes): SaasPlan
    {
        return SaasPlan::create([
            'nome' => 'Plano', 'slug' => 'p-'.uniqid(), 'preco' => '0.00', // grátis: assinar não chama o provedor de cobrança
            'billing_interval' => 'monthly',
            'trial_days' => 0, 'max_clients' => $maxClientes, 'allow_custom_whatsapp' => false,
            'allow_online_payments' => false, 'features' => [], 'ativo' => true,
        ]);
    }

    private function cliente(string $id): void
    {
        app(CurrentTenant::class)->run($this->tenant, fn () => Cliente::create([
            'id' => $id, 'nome' => 'Cliente '.$id, 'telefone' => '(11) 9'.str_pad((string) crc32($id) % 100000000, 8, '0', STR_PAD_LEFT),
            'cliente_desde' => '2026-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]));
    }

    public function test_equipe_nao_cadastra_cliente_alem_do_limite_do_plano(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(2));
        $this->cliente('c1');
        $this->atuarComoDono();

        $this->postJson('/api/clientes', ['nome' => 'Segundo Cliente', 'telefone' => '(11) 98888-0002'])->assertCreated();
        $this->getJson('/api/clientes-limite')->assertOk()->assertExactJson(['used' => 2, 'limit' => 2]);

        $this->postJson('/api/clientes', ['nome' => 'Terceiro Cliente', 'telefone' => '(11) 98888-0003'])
            ->assertStatus(422)
            ->assertJsonPath('errors.plano.0', 'Limite de clientes do seu plano atingido. Troque de plano para cadastrar mais clientes.');
    }

    public function test_trocar_para_plano_maior_libera_novos_cadastros(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(1));
        $this->cliente('c1');
        $this->atuarComoDono();
        $this->postJson('/api/clientes', ['nome' => 'Novo Cliente', 'telefone' => '(11) 98888-0009'])->assertStatus(422);

        app(SaasBillingManager::class)->changePlan($this->tenant, $this->plano(null)); // ilimitado
        $this->postJson('/api/clientes', ['nome' => 'Novo Cliente', 'telefone' => '(11) 98888-0009'])->assertCreated();
    }

    public function test_autocadastro_do_cliente_bloqueado_no_limite(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(1));
        $mensagem = 'Esta barbearia não está aceitando novos cadastros pelo app no momento. Fale diretamente com ela.';

        // Ainda há vaga: confirma o e-mail normalmente (token pego antes de lotar).
        $token = $this->tokenEmailCliente('novo@cliente.com');
        $this->cliente('c1'); // lotou

        // Já no início do cadastro (checagem do e-mail) o aviso aparece.
        $this->postJson('/api/auth/cliente/email/check', ['email' => 'outro@cliente.com'])
            ->assertStatus(422)->assertJsonPath('errors.email.0', $mensagem);

        $this->postJson('/api/auth/cliente/registrar', [
            'nome' => 'Novo Cliente', 'email' => 'novo@cliente.com', 'telefone' => '(11) 90000-1234',
            'cpf' => '111.444.777-35', 'password' => 'segredo123',
            'verificationToken' => 'telefone-ok', 'emailVerificationToken' => $token,
        ])->assertStatus(422)->assertJsonPath('errors.cadastro.0', $mensagem);
        $this->assertSame(1, Cliente::withoutGlobalScopes()->count());
    }

    public function test_plano_sem_limite_nunca_bloqueia(): void
    {
        app(SaasBillingManager::class)->subscribe($this->tenant, $this->plano(null));
        foreach (['c1', 'c2', 'c3'] as $id) {
            $this->cliente($id);
        }
        $this->atuarComoDono();

        $this->postJson('/api/clientes', ['nome' => 'Mais Um', 'telefone' => '(11) 98888-0004'])->assertCreated();
        $this->getJson('/api/clientes-limite')->assertOk()->assertJsonPath('limit', null);
    }

    public function test_plataforma_define_o_limite_e_pode_voltar_a_ilimitado(): void
    {
        $admin = new User;
        $admin->forceFill(['name' => 'Admin', 'email' => 'admin@plataforma.com', 'password' => 'senha1234', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null])->saveQuietly();
        Sanctum::actingAs($admin);
        $plano = $this->plano(null);
        $base = ['nome' => 'Pro', 'preco' => 199.9, 'billingInterval' => 'monthly', 'trialDays' => 7];

        $this->patchJson("/api/platform/saas-plans/{$plano->id}", $base + ['maxClients' => 500])
            ->assertOk()->assertJsonPath('maxClients', 500);
        $this->getJson('/api/onboarding/plans')->assertOk()->assertJsonPath('0.maxClients', 500);

        $this->patchJson("/api/platform/saas-plans/{$plano->id}", $base + ['maxClients' => null])
            ->assertOk()->assertJsonPath('maxClients', null);
    }
}

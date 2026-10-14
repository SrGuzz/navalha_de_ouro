<?php

namespace Tests\Feature;

use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\PushInscricao;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\TenantAuditLog;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Laravel\Sanctum\HasApiTokens;
use Laravel\Sanctum\PersonalAccessToken;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/**
 * Fronteira de acesso do grupo tenant: só equipe ativa ou cliente desta
 * barbearia passa; desativar alguém da equipe e trocar a senha ou o perfil
 * derrubam as sessões; assinatura que terminou não libera acesso de graça.
 */
class AcessoEquipeTest extends TestCase
{
    use RefreshDatabase;

    private function membro(string $perfil, array $attrs = []): User
    {
        Role::findOrCreate($perfil, 'web');
        $user = User::factory()->create($attrs);
        $user->syncRoles([$perfil]);

        return $user;
    }

    private function bearer(User|Cliente $conta): array
    {
        return ['Authorization' => 'Bearer '.$conta->createToken('t')->plainTextToken];
    }

    // ----- Barreira de principal ---------------------------------------------

    public function test_admin_da_plataforma_nao_passa_pelas_rotas_da_barbearia(): void
    {
        $admin = User::factory()->create(['tenant_id' => null, 'user_type' => UserType::PlatformAdmin]);
        Sanctum::actingAs($admin);

        $this->getJson('/api/agendamentos')->assertUnauthorized();
        $this->getJson('/api/clientes/qualquer')->assertUnauthorized();
    }

    public function test_equipe_de_outra_barbearia_nao_e_tratada_como_equipe_daqui(): void
    {
        $outro = $this->criarTenant('t-outro', 'outra');
        $this->comoTenant($outro);
        $deLa = $this->membro('dono');
        $this->comoTenant($this->tenant);
        Sanctum::actingAs($deLa);

        $this->getJson('/api/agendamentos')->assertUnauthorized();
        $this->getJson('/api/assinantes')->assertUnauthorized();
    }

    public function test_tipo_de_conta_desconhecido_e_recusado(): void
    {
        Sanctum::actingAs(new PrincipalDesconhecido(['id' => 1]));

        $this->getJson('/api/agendamentos')->assertUnauthorized();
        $this->getJson('/api/barbearia')->assertUnauthorized();
    }

    public function test_sem_token_as_rotas_publicas_seguem_anonimas(): void
    {
        $this->getJson('/api/barbearia')->assertOk();
    }

    public function test_token_de_cliente_no_me_da_equipe_e_403_e_vice_versa(): void
    {
        $cliente = Cliente::factory()->create();
        $this->withHeaders($this->bearer($cliente))->getJson('/api/auth/me')->assertForbidden();

        $this->app['auth']->forgetGuards();
        $dono = $this->membro('dono');
        $this->withHeaders($this->bearer($dono))->getJson('/api/auth/cliente/me')->assertForbidden();
        $this->withHeaders($this->bearer($dono))->patchJson('/api/auth/cliente/me', ['nome' => 'Invasor', 'email' => 'x@x.com'])
            ->assertForbidden();
    }

    // ----- Login ---------------------------------------------------------------

    public function test_login_aceita_email_com_maiusculas(): void
    {
        $this->membro('gerente', ['email' => 'Ana.Silva@Exemplo.com', 'password' => 'senha-forte-1']);

        $this->postJson('/api/auth/login', ['email' => 'ana.silva@exemplo.COM', 'password' => 'senha-forte-1'])
            ->assertOk()->assertJsonPath('user.perfil', 'gerente');
    }

    public function test_conta_sem_perfil_de_equipe_nao_entra_no_painel(): void
    {
        $semPerfil = User::factory()->create(['email' => 'sem@perfil.com', 'password' => 'senha-forte-1']);

        $this->postJson('/api/auth/login', ['email' => 'sem@perfil.com', 'password' => 'senha-forte-1'])
            ->assertUnprocessable()->assertJsonPath('errors.email.0', 'Credenciais inválidas.');

        Sanctum::actingAs($semPerfil);
        $this->getJson('/api/clientes')->assertForbidden();
    }

    public function test_desativado_nao_entra_e_perde_a_sessao_aberta(): void
    {
        $barbeiro = $this->membro('recepcao', ['email' => 'rec@x.com', 'password' => 'senha-forte-1']);
        $sessao = $this->bearer($barbeiro);
        $this->withHeaders($sessao)->getJson('/api/clientes')->assertOk();

        $this->app['auth']->forgetGuards();
        $dono = $this->membro('dono');
        $this->withHeaders($this->bearer($dono))->patchJson("/api/usuarios/{$barbeiro->id}/acesso", ['ativo' => false])
            ->assertOk()->assertJsonPath('ativo', false);

        $this->app['auth']->forgetGuards();
        $this->withHeaders($sessao)->getJson('/api/clientes')->assertUnauthorized();
        $this->postJson('/api/auth/login', ['email' => 'rec@x.com', 'password' => 'senha-forte-1'])
            ->assertUnprocessable()->assertJsonPath('errors.email.0', 'Seu acesso a esta barbearia foi desativado. Fale com o dono.');
        $this->assertTrue(TenantAuditLog::where('action', 'user_deactivated')->where('target_id', (string) $barbeiro->id)->exists());

        // Reativar devolve o acesso (com novo login).
        $this->app['auth']->forgetGuards();
        $this->withHeaders($this->bearer($dono))->patchJson("/api/usuarios/{$barbeiro->id}/acesso", ['ativo' => true])
            ->assertOk()->assertJsonPath('ativo', true);
        $this->postJson('/api/auth/login', ['email' => 'rec@x.com', 'password' => 'senha-forte-1'])->assertOk();
    }

    public function test_desativado_perde_as_notificacoes_e_nao_ocupa_vaga_do_plano(): void
    {
        $this->planoSaas(['max_users' => 2]);
        $barbeiro = $this->membro('barbeiro');
        PushInscricao::create([
            'dono_tipo' => PushInscricao::DONO_USER, 'dono_id' => (string) $barbeiro->id,
            'endpoint' => 'https://push.example/abc', 'endpoint_hash' => hash('sha256', 'https://push.example/abc'),
            'chave_p256dh' => 'chave', 'chave_auth' => 'segredo',
        ]);
        $this->atuarComoDono();

        $this->patchJson("/api/usuarios/{$barbeiro->id}/acesso", ['ativo' => false])->assertOk();
        $this->assertSame(0, PushInscricao::where('dono_id', (string) $barbeiro->id)->count());

        // A vaga liberada recebe o substituto; reativar o antigo estoura o limite.
        Role::findOrCreate('recepcao', 'web');
        $this->postJson('/api/usuarios', [
            'nome' => 'Recepção Nova', 'email' => 'nova@x.com', 'senha' => 'senha-forte-1', 'perfil' => 'recepcao',
        ])->assertCreated();
        $this->patchJson("/api/usuarios/{$barbeiro->id}/acesso", ['ativo' => true])
            ->assertUnprocessable()->assertJsonValidationErrorFor('ativo');
    }

    public function test_email_repetido_com_maiusculas_e_recusado_sem_erro(): void
    {
        $this->membro('gerente', ['email' => 'Camila@X.com']);
        $this->atuarComoDono();
        Role::findOrCreate('recepcao', 'web');

        $this->postJson('/api/usuarios', [
            'nome' => 'Camila Dois', 'email' => 'camila@x.com', 'senha' => 'senha-forte-1', 'perfil' => 'recepcao',
        ])->assertUnprocessable()->assertJsonPath('errors.email.0', 'Já existe um usuário com esse e-mail.');
    }

    public function test_nao_desativa_a_si_mesmo_nem_o_unico_dono_ativo(): void
    {
        $dono = $this->atuarComoDono();
        $this->patchJson("/api/usuarios/{$dono->id}/acesso", ['ativo' => false])
            ->assertUnprocessable()->assertJsonValidationErrorFor('ativo');

        $outroDono = $this->membro('dono');
        $dono->forceFill(['disabled_at' => now()])->save();
        $this->atuarComoDono();
        $this->patchJson("/api/usuarios/{$outroDono->id}/acesso", ['ativo' => false])->assertOk();
    }

    public function test_so_o_dono_desativa_acesso(): void
    {
        $alvo = $this->membro('barbeiro');
        $this->atuarComo('gerente');

        $this->patchJson("/api/usuarios/{$alvo->id}/acesso", ['ativo' => false])->assertForbidden();
    }

    public function test_trocar_senha_ou_perfil_derruba_as_sessoes_da_pessoa_mas_nao_a_de_quem_troca(): void
    {
        Role::findOrCreate('gerente', 'web');
        $dono = $this->membro('dono', ['name' => 'Dono Teste', 'email' => 'dono@x.com']);
        $alvo = $this->membro('recepcao', ['name' => 'Recepção Teste', 'email' => 'rec@x.com']);
        $this->bearer($alvo);
        $minha = $this->bearer($dono);
        $this->bearer($dono); // outra sessão do dono (outro aparelho)

        $this->withHeaders($minha)->patchJson("/api/usuarios/{$alvo->id}", [
            'nome' => 'Recepção Teste', 'email' => 'rec@x.com', 'perfil' => 'gerente',
        ])->assertOk();
        $this->assertSame(0, PersonalAccessToken::where('tokenable_id', (string) $alvo->id)->count());

        $this->app['auth']->forgetGuards();
        $this->withHeaders($minha)->patchJson("/api/usuarios/{$dono->id}", [
            'nome' => 'Dono Teste', 'email' => 'dono@x.com', 'perfil' => 'dono', 'senha' => 'nova-senha-123',
        ])->assertOk();
        // A sessão de quem trocou continua; a do outro aparelho cai.
        $this->assertSame(1, PersonalAccessToken::where('tokenable_id', (string) $dono->id)->count());
        $this->app['auth']->forgetGuards();
        $this->withHeaders($minha)->getJson('/api/auth/me')->assertOk();
    }

    public function test_usuario_nao_e_ligado_a_profissional_de_outra_barbearia(): void
    {
        $outro = $this->criarTenant('t-outro', 'outra');
        $this->comoTenant($outro);
        $deLa = Barbeiro::create([
            'nome' => 'Fora', 'iniciais' => 'FO', 'cor' => '#000000', 'especialidades' => 'Corte', 'horario' => 'Seg',
            'ativo' => true, 'dias_trabalho' => [1], 'inicio_min' => 480, 'fim_min' => 1080,
        ]);
        $this->comoTenant($this->tenant);
        $this->atuarComoDono();

        $this->postJson('/api/usuarios', [
            'nome' => 'Barbeiro Novo', 'email' => 'novo@x.com', 'senha' => 'senha-forte-1',
            'perfil' => 'barbeiro', 'barbeiroId' => $deLa->id,
        ])->assertUnprocessable()->assertJsonValidationErrorFor('barbeiroId');
    }

    // ----- Assinatura encerrada não libera acesso ------------------------------

    private function encerrada(): SaasSubscription
    {
        $plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '129.90', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);

        return SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'status' => SaasSubscriptionStatus::Canceled,
            'current_period_end' => now()->subDays(3), 'ended_at' => now()->subDays(2),
        ]);
    }

    public function test_assinatura_encerrada_bloqueia_o_acesso(): void
    {
        $this->encerrada();
        $this->atuarComoDono();

        $this->getJson('/api/barbeiros')->assertForbidden()->assertJsonPath('code', 'subscription_inactive');
        $this->getJson('/api/billing/status')->assertOk()->assertJsonPath('access', false)->assertJsonPath('reason', 'canceled');
    }

    public function test_ambiente_pode_manter_o_acesso_antigo_das_encerradas(): void
    {
        config()->set('saas_billing.acesso_apos_encerrar', true);
        $this->encerrada();

        $this->getJson('/api/barbeiros')->assertOk();
    }

    public function test_comando_lista_as_barbearias_encerradas_sem_alterar_nada(): void
    {
        $this->encerrada();
        app(CurrentTenant::class)->forget();

        Artisan::call('saas:assinaturas-encerradas');
        $saida = Artisan::output();

        $this->assertStringContainsString('navalhadeouro', $saida);
        $this->assertSame(1, SaasSubscription::count());
    }
}

/** Conta autenticável que não é equipe nem cliente (ex.: um tipo novo no futuro). */
class PrincipalDesconhecido extends Authenticatable
{
    use HasApiTokens;

    protected $guarded = [];
}

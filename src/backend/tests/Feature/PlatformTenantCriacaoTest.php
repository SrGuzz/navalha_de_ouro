<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Enums\UserType;
use App\Jobs\SendTenantReadyEmail;
use App\Mail\TeamInviteMail;
use App\Mail\TenantReadyMail;
use App\Models\PlatformAuditLog;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\TenantDomainProvisioning;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Barbearia criada pela equipe da plataforma: nasce com dono (que define a
 * própria senha pelo convite), respeita os nomes reservados, e o endereço já
 * configurado não é trocado por um simples campo.
 */
class PlatformTenantCriacaoTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        config()->set('domain_provisioning.enabled', false);
        config()->set('tenant.domain', 'awcode.test');
        config()->set('tenant.local_subdomain', null);
        config()->set('tenant.https', true);

        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin', 'email' => 'admin@plataforma.test',
            'password' => 'senha1234', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        Sanctum::actingAs($admin);
    }

    /** @param  array<string, mixed>  $over */
    private function criar(array $over = [])
    {
        return $this->postJson('/api/platform/tenants', array_replace_recursive([
            'id' => 'nova', 'nome' => 'Nova Barbearia', 'subdomain' => 'nova',
            'owner' => ['nome' => 'Dona Nova', 'email' => 'Dona@Nova.test'],
        ], $over));
    }

    private function dono(string $tenantId): ?User
    {
        return User::withoutGlobalScope(TenantScope::class)->where('tenant_id', $tenantId)->first();
    }

    public function test_sem_dono_ou_com_nome_reservado_e_recusada(): void
    {
        $this->postJson('/api/platform/tenants', ['id' => 'x1', 'nome' => 'Sem Dono', 'subdomain' => 'semdono'])
            ->assertStatus(422)->assertJsonPath('errors.owner.0', 'Informe o dono da barbearia (nome e e-mail).');

        $this->criar(['subdomain' => 'app'])->assertStatus(422)->assertJsonValidationErrorFor('subdomain');
        $this->criar(['subdomain' => 'www'])->assertStatus(422)->assertJsonValidationErrorFor('subdomain');
        $this->assertNull(Tenant::find('nova'));
    }

    public function test_dono_recebe_o_convite_e_definir_a_senha_conclui_o_cadastro(): void
    {
        $this->criar()->assertCreated()->assertJsonPath('status', 'active');

        $dono = $this->dono('nova');
        $this->assertSame('dona@nova.test', $dono->email);
        $this->assertTrue($dono->hasRole('dono'));
        $this->assertNull(Tenant::find('nova')->onboarding_completed_at);

        $convite = null;
        Mail::assertQueued(TeamInviteMail::class, function (TeamInviteMail $mail) use (&$convite) {
            $convite = $mail;

            return $mail->hasTo('dona@nova.test') && $mail->dono
                && str_starts_with($mail->conviteUrl, 'https://nova.awcode.test/redefinir-senha');
        });
        $this->assertSame('Sua barbearia Nova Barbearia está pronta', $convite->envelope()->subject);

        parse_str((string) parse_url($convite->conviteUrl, PHP_URL_QUERY), $q);
        app(PasswordResetService::class)->reset(Tenant::find('nova'), PasswordResetService::GUARD_USER, $q['email'], $q['token'], 'MinhaSenha123');

        $this->assertTrue(Hash::check('MinhaSenha123', $this->dono('nova')->password));
        $this->assertNotNull(Tenant::find('nova')->onboarding_completed_at);
    }

    public function test_com_provisionamento_o_convite_so_sai_quando_o_endereco_fica_pronto(): void
    {
        Queue::fake();
        config()->set('domain_provisioning.enabled', true);

        $this->criar()->assertCreated()->assertJsonPath('status', TenantStatus::Inactive->value);
        Mail::assertNotQueued(TeamInviteMail::class);

        (new SendTenantReadyEmail('nova'))->handle();

        Mail::assertQueued(TeamInviteMail::class, fn (TeamInviteMail $mail) => $mail->hasTo('dona@nova.test') && $mail->dono);
        Mail::assertNotSent(TenantReadyMail::class);
        $this->assertNotNull(TenantDomainProvisioning::where('tenant_id', 'nova')->first()->notification_sent_at);
    }

    public function test_endereco_ja_configurado_nao_e_trocado_pelo_campo(): void
    {
        $this->criar()->assertCreated();
        TenantDomainProvisioning::create(['tenant_id' => 'nova', 'public_token_hash' => hash('sha256', 'x')]);

        $this->patchJson('/api/platform/tenants/nova', ['subdomain' => 'outro-nome'])
            ->assertStatus(422)->assertJsonValidationErrorFor('subdomain');
        $this->assertSame('nova', Tenant::find('nova')->subdomain);

        // O nome continua editável.
        $this->patchJson('/api/platform/tenants/nova', ['nome' => 'Nova Barbearia Centro'])->assertOk();
    }

    public function test_troca_sem_dominio_provisionado_respeita_reservados_e_fica_auditada(): void
    {
        $this->criar()->assertCreated();

        $this->patchJson('/api/platform/tenants/nova', ['subdomain' => 'admin'])->assertStatus(422)->assertJsonValidationErrorFor('subdomain');
        $this->patchJson('/api/platform/tenants/nova', ['subdomain' => 'nova-centro'])->assertOk()->assertJsonPath('subdomain', 'nova-centro');

        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'tenant_updated', 'target_id' => 'nova']);
        $log = PlatformAuditLog::where('action', 'tenant_updated')->where('target_id', 'nova')->sole();
        $this->assertSame(['from' => 'nova', 'to' => 'nova-centro'], $log->metadata['subdomain'] ?? null);
    }
}

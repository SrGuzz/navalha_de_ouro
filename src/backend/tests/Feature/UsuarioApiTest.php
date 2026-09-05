<?php

namespace Tests\Feature;

use App\Models\Barbeiro;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class UsuarioApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        foreach (['dono', 'gerente', 'barbeiro', 'recepcao', 'cliente'] as $role) {
            Role::findOrCreate($role, 'web');
        }

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 4.9, 'avaliacoes' => 10,
            'horario' => 'Ter–Sáb', 'ativo' => true,
        ]);

        // Autentica como este dono (o mesmo já contabilizado nos casos): o painel
        // de usuários é restrito ao dono. Não criamos um dono EXTRA para não
        // afetar as contagens ("único dono").
        $dono = $this->criarUsuario('Ricardo Amaral', 'ricardo@navalhadeouro.com.br', 'dono');
        Sanctum::actingAs($dono);
    }

    private function criarUsuario(string $nome, string $email, string $role, ?string $barbeiroId = null): User
    {
        $user = User::create([
            'name' => $nome,
            'email' => $email,
            'password' => Hash::make('senha1234'),
            'barbeiro_id' => $barbeiroId,
        ]);
        $user->syncRoles([$role]);

        return $user;
    }

    public function test_lista_usuarios_com_perfil(): void
    {
        $this->getJson('/api/usuarios')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonFragment(['email' => 'ricardo@navalhadeouro.com.br', 'perfil' => 'dono']);
    }

    public function test_nao_lista_usuarios_da_area_do_cliente(): void
    {
        $this->criarUsuario('Thiago Prado', 'thiago@exemplo.com', 'cliente');

        $this->getJson('/api/usuarios')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonMissing(['email' => 'thiago@exemplo.com']);
    }

    public function test_cria_usuario(): void
    {
        $this->postJson('/api/usuarios', [
            'nome' => 'Paula Siqueira',
            'email' => 'paula@navalhadeouro.com.br',
            'senha' => 'senha1234',
            'perfil' => 'gerente',
        ])
            ->assertCreated()
            ->assertJsonFragment(['nome' => 'Paula Siqueira', 'perfil' => 'gerente']);

        $user = User::where('email', 'paula@navalhadeouro.com.br')->first();
        $this->assertTrue($user->hasRole('gerente'));
        $this->assertTrue(Hash::check('senha1234', $user->password));
    }

    public function test_recusa_email_duplicado(): void
    {
        $this->postJson('/api/usuarios', [
            'nome' => 'Outro Ricardo',
            'email' => 'ricardo@navalhadeouro.com.br',
            'senha' => 'senha1234',
            'perfil' => 'gerente',
        ])->assertStatus(422)->assertJsonValidationErrorFor('email');
    }

    public function test_perfil_barbeiro_exige_barbeiro_vinculado(): void
    {
        $this->postJson('/api/usuarios', [
            'nome' => 'Rafael Torres',
            'email' => 'rafael@navalhadeouro.com.br',
            'senha' => 'senha1234',
            'perfil' => 'barbeiro',
        ])->assertStatus(422)->assertJsonValidationErrorFor('barbeiroId');
    }

    public function test_recusa_barbeiro_ja_vinculado_a_outro_usuario(): void
    {
        $this->criarUsuario('Rafael Torres', 'rafael@navalhadeouro.com.br', 'barbeiro', 'b1');

        $this->postJson('/api/usuarios', [
            'nome' => 'Sósia do Rafael',
            'email' => 'sosia@navalhadeouro.com.br',
            'senha' => 'senha1234',
            'perfil' => 'barbeiro',
            'barbeiroId' => 'b1',
        ])->assertStatus(422)->assertJsonValidationErrorFor('barbeiroId');
    }

    public function test_edita_usuario_sem_trocar_a_senha(): void
    {
        $user = $this->criarUsuario('Camila Duarte', 'camila@navalhadeouro.com.br', 'recepcao');

        $this->patchJson("/api/usuarios/{$user->id}", [
            'nome' => 'Camila Duarte Lima',
            'email' => 'camila@navalhadeouro.com.br',
            'perfil' => 'gerente',
            'senha' => null,
        ])
            ->assertOk()
            ->assertJsonFragment(['nome' => 'Camila Duarte Lima', 'perfil' => 'gerente']);

        $user->refresh();
        $this->assertTrue($user->hasRole('gerente'));
        $this->assertFalse($user->hasRole('recepcao'));
        $this->assertTrue(Hash::check('senha1234', $user->password), 'senha em branco deve manter a atual');
    }

    public function test_edita_usuario_trocando_a_senha(): void
    {
        $user = $this->criarUsuario('Camila Duarte', 'camila@navalhadeouro.com.br', 'recepcao');

        $this->patchJson("/api/usuarios/{$user->id}", [
            'nome' => 'Camila Duarte',
            'email' => 'camila@navalhadeouro.com.br',
            'perfil' => 'recepcao',
            'senha' => 'novasenha123',
        ])->assertOk();

        $this->assertTrue(Hash::check('novasenha123', $user->refresh()->password));
    }

    public function test_trocar_perfil_para_fora_de_barbeiro_desvincula_a_agenda(): void
    {
        $user = $this->criarUsuario('Rafael Torres', 'rafael@navalhadeouro.com.br', 'barbeiro', 'b1');

        $this->patchJson("/api/usuarios/{$user->id}", [
            'nome' => 'Rafael Torres',
            'email' => 'rafael@navalhadeouro.com.br',
            'perfil' => 'gerente',
        ])->assertOk()->assertJsonFragment(['barbeiroId' => null]);

        $this->assertNull($user->refresh()->barbeiro_id);
    }

    public function test_impede_rebaixar_o_unico_dono(): void
    {
        $dono = User::where('email', 'ricardo@navalhadeouro.com.br')->first();

        $this->patchJson("/api/usuarios/{$dono->id}", [
            'nome' => 'Ricardo Amaral',
            'email' => 'ricardo@navalhadeouro.com.br',
            'perfil' => 'gerente',
        ])->assertStatus(422)->assertJsonValidationErrorFor('perfil');

        $this->assertTrue($dono->refresh()->hasRole('dono'));
    }

    public function test_permite_rebaixar_dono_quando_existe_outro(): void
    {
        $dono = User::where('email', 'ricardo@navalhadeouro.com.br')->first();
        $this->criarUsuario('Paula Siqueira', 'paula@navalhadeouro.com.br', 'dono');

        $this->patchJson("/api/usuarios/{$dono->id}", [
            'nome' => 'Ricardo Amaral',
            'email' => 'ricardo@navalhadeouro.com.br',
            'perfil' => 'gerente',
        ])->assertOk();

        $this->assertTrue($dono->refresh()->hasRole('gerente'));
    }

    public function test_recusa_perfil_cliente(): void
    {
        $this->postJson('/api/usuarios', [
            'nome' => 'Thiago Prado',
            'email' => 'thiago@exemplo.com',
            'senha' => 'senha1234',
            'perfil' => 'cliente',
        ])->assertStatus(422)->assertJsonValidationErrorFor('perfil');
    }
}

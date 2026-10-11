<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\TemaSite;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Aparência do site com galeria de temas: os temas padrão (fixos, escuro e
 * claro) e até 2 personalizados. Salvar não publica; "aplicar" coloca o tema
 * no site e o anterior continua salvo. Personalizar é recurso do Pro; sem ele,
 * o site usa um dos temas padrão.
 */
class AparenciaSiteTest extends TestCase
{
    use RefreshDatabase;

    private function criar(string $nome, string $tema = 'claro', ?string $cor = '#1E6FD9')
    {
        return $this->postJson('/api/configuracoes/aparencia/temas', ['nome' => $nome, 'tema' => $tema, 'corDestaque' => $cor]);
    }

    private function aplicar(string $temaId)
    {
        return $this->postJson('/api/configuracoes/aparencia/aplicar', ['temaId' => $temaId]);
    }

    private function noSite(): array
    {
        return $this->getJson('/api/barbearia')->assertOk()->json('aparencia');
    }

    public function test_galeria_comeca_so_com_o_tema_padrao_no_site(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();

        $this->getJson('/api/configuracoes/aparencia')->assertOk()
            ->assertJson(['tema' => 'escuro', 'corDestaque' => null, 'permitido' => true, 'ativoId' => 'padrao', 'limite' => 4])
            ->assertJsonPath('temas', [
                ['id' => 'padrao', 'nome' => 'Tema padrão', 'tema' => 'escuro', 'corDestaque' => null, 'padrao' => true],
                ['id' => 'padrao-claro', 'nome' => 'Tema padrão claro', 'tema' => 'claro', 'corDestaque' => null, 'padrao' => true],
            ]);
    }

    public function test_cria_ate_dois_temas_e_salvar_nao_muda_o_site(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();

        $resp = $this->criar('  Verão   azul ')->assertCreated()->assertJsonPath('temas.2.nome', 'Verão azul')
            ->assertJsonPath('temas.2.corDestaque', '#1e6fd9')->assertJsonPath('ativoId', 'padrao');
        $this->assertSame($resp->json('temas.2.id'), $resp->json('criadoId'));
        $this->assertSame(['tema' => 'escuro', 'corDestaque' => null], $this->noSite());

        $this->criar('Noite', 'escuro', '#7a2bd6')->assertCreated();
        $this->criar('Terceiro')->assertStatus(422)
            ->assertJsonPath('errors.nome.0', 'Você já tem 2 temas personalizados. Exclua um para criar outro.');
        $this->assertSame(2, TemaSite::count());
    }

    public function test_aplicar_coloca_no_site_e_o_anterior_continua_salvo(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $azul = $this->criar('Azul')->json('criadoId');
        $roxo = $this->criar('Roxo', 'automatico', '#7a2bd6')->json('criadoId');

        $this->aplicar($azul)->assertOk()->assertJson(['ativoId' => $azul, 'tema' => 'claro', 'corDestaque' => '#1e6fd9']);
        $this->assertSame(['tema' => 'claro', 'corDestaque' => '#1e6fd9'], $this->noSite());
        $this->assertDatabaseHas('tenant_audit_logs', ['action' => 'site_theme_applied']);

        $this->aplicar($roxo)->assertOk()->assertJsonPath('ativoId', $roxo)->assertJsonCount(4, 'temas');
        $this->assertSame(['tema' => 'automatico', 'corDestaque' => '#7a2bd6'], $this->noSite());
    }

    public function test_editar_o_tema_ativo_so_muda_o_site_depois_de_aplicar(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $id = $this->criar('Azul')->json('criadoId');
        $this->aplicar($id)->assertOk();

        $this->patchJson("/api/configuracoes/aparencia/temas/{$id}", ['nome' => 'Azul mar', 'corDestaque' => '#0E7A6B'])->assertOk()
            ->assertJsonPath('temas.2.nome', 'Azul mar')->assertJsonPath('temas.2.corDestaque', '#0e7a6b')
            ->assertJsonPath('corDestaque', '#1e6fd9'); // publicado continua o anterior
        $this->assertSame(['tema' => 'claro', 'corDestaque' => '#1e6fd9'], $this->noSite());

        $this->aplicar($id)->assertOk();
        $this->assertSame(['tema' => 'claro', 'corDestaque' => '#0e7a6b'], $this->noSite());
    }

    public function test_tema_padrao_restaura_o_visual_e_nao_pode_ser_editado(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $this->aplicar($this->criar('Azul')->json('criadoId'))->assertOk();

        $this->aplicar('padrao')->assertOk()->assertJson(['ativoId' => 'padrao', 'tema' => 'escuro', 'corDestaque' => null]);
        $this->assertSame(['tema' => 'escuro', 'corDestaque' => null], $this->noSite());
        $this->patchJson('/api/configuracoes/aparencia/temas/padrao', ['nome' => 'Outro'])->assertNotFound();
        $this->deleteJson('/api/configuracoes/aparencia/temas/padrao')->assertNotFound();
    }

    public function test_excluir_o_tema_que_esta_no_site_volta_ao_padrao(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $id = $this->criar('Azul')->json('criadoId');
        $outro = $this->criar('Roxo', 'escuro', '#7a2bd6')->json('criadoId');
        $this->aplicar($id)->assertOk();

        $this->deleteJson("/api/configuracoes/aparencia/temas/{$outro}")->assertOk()->assertJsonPath('ativoId', $id);
        $this->deleteJson("/api/configuracoes/aparencia/temas/{$id}")->assertOk()
            ->assertJson(['ativoId' => 'padrao', 'tema' => 'escuro', 'corDestaque' => null])->assertJsonCount(2, 'temas');
        $this->assertSame(['tema' => 'escuro', 'corDestaque' => null], $this->noSite());
    }

    public function test_valida_nome_tema_e_cor(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $id = $this->criar('Azul')->json('criadoId');

        $this->criar('azul')->assertStatus(422)->assertJsonPath('errors.nome.0', 'Já existe um tema com esse nome.');
        $this->criar('Tema Padrão')->assertStatus(422)->assertJsonPath('errors.nome.0', 'Esse nome é de um tema padrão. Escolha outro.');
        $this->criar('tema padrao claro')->assertStatus(422)->assertJsonPath('errors.nome.0', 'Esse nome é de um tema padrão. Escolha outro.');
        $this->criar('   ')->assertStatus(422)->assertJsonValidationErrorFor('nome');
        $this->criar('Neon', 'neon')->assertStatus(422)->assertJsonValidationErrorFor('tema');
        $this->criar('Verde', 'claro', 'verde')->assertStatus(422)->assertJsonPath('errors.corDestaque.0', 'Informe a cor no formato #RRGGBB.');
        // Renomear para o próprio nome não é "repetido".
        $this->patchJson("/api/configuracoes/aparencia/temas/{$id}", ['nome' => 'AZUL'])->assertOk()->assertJsonPath('temas.2.nome', 'AZUL');
    }

    public function test_sem_o_recurso_no_plano_so_restaura_o_padrao_e_o_site_fica_no_padrao(): void
    {
        $plano = $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $id = $this->criar('Azul')->json('criadoId');
        $this->aplicar($id)->assertOk();

        // Rebaixou: o site volta ao padrão, mas a escolha e a galeria continuam guardadas.
        $plano->update(['features' => []]);
        $this->assertSame(['tema' => 'escuro', 'corDestaque' => null], $this->noSite());
        $this->getJson('/api/configuracoes/aparencia')->assertJson(['tema' => 'claro', 'permitido' => false, 'ativoId' => $id]);

        $this->criar('Novo')->assertStatus(422)->assertJsonValidationErrorFor('tema');
        $this->patchJson("/api/configuracoes/aparencia/temas/{$id}", ['nome' => 'X'])->assertStatus(422);
        $this->aplicar($id)->assertStatus(422);
        $this->aplicar('padrao')->assertOk()->assertJsonPath('ativoId', 'padrao');
        $this->deleteJson("/api/configuracoes/aparencia/temas/{$id}")->assertOk();
    }

    public function test_tema_padrao_claro_vale_em_qualquer_plano(): void
    {
        $plano = $this->planoSaas(['features' => []]);
        $this->atuarComoDono();

        $this->aplicar('padrao-claro')->assertOk()
            ->assertJson(['ativoId' => 'padrao-claro', 'tema' => 'claro', 'corDestaque' => null, 'permitido' => false]);
        $this->assertSame(['tema' => 'claro', 'corDestaque' => null], $this->noSite());
        $this->assertDatabaseHas('tenant_audit_logs', ['action' => 'site_theme_applied']);

        // Fixo como o Tema padrão: não edita nem exclui.
        $this->patchJson('/api/configuracoes/aparencia/temas/padrao-claro', ['nome' => 'Outro'])->assertNotFound();
        $this->deleteJson('/api/configuracoes/aparencia/temas/padrao-claro')->assertNotFound();

        // Subir para o Pro não muda o site; voltar ao escuro também vale sem o recurso.
        $plano->update(['features' => ['custom_branding']]);
        $this->assertSame(['tema' => 'claro', 'corDestaque' => null], $this->noSite());
        $plano->update(['features' => []]);
        $this->aplicar('padrao')->assertOk()->assertJson(['ativoId' => 'padrao', 'tema' => 'escuro']);
        $this->assertSame(['tema' => 'escuro', 'corDestaque' => null], $this->noSite());
    }

    public function test_tema_personalizado_claro_sem_cor_nao_se_confunde_com_o_padrao_claro(): void
    {
        $plano = $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComoDono();
        $id = $this->criar('Claro meu', 'claro', null)->json('criadoId');
        $this->aplicar($id)->assertOk()->assertJsonPath('ativoId', $id);

        // Sem o Pro, o tema personalizado sai do ar: o site volta ao escuro, não ao padrão claro.
        $plano->update(['features' => []]);
        $this->assertSame(['tema' => 'escuro', 'corDestaque' => null], $this->noSite());
        $this->getJson('/api/configuracoes/aparencia')->assertJsonPath('ativoId', $id);

        // Excluído o tema do site, o site volta ao Tema padrão (escuro).
        $this->deleteJson("/api/configuracoes/aparencia/temas/{$id}")->assertOk()->assertJson(['ativoId' => 'padrao', 'tema' => 'escuro']);
    }

    public function test_cada_barbearia_ve_e_mexe_so_nos_seus_temas(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $outra = $this->criarTenant('tenant-b', 'outrabarbearia');
        $daOutra = app(CurrentTenant::class)->run($outra, fn () => TemaSite::create(['nome' => 'Dela', 'tema' => 'claro']));
        $this->atuarComoDono();

        $this->getJson('/api/configuracoes/aparencia')->assertJsonCount(2, 'temas');
        $this->patchJson("/api/configuracoes/aparencia/temas/{$daOutra->id}", ['nome' => 'Minha'])->assertNotFound();
        $this->deleteJson("/api/configuracoes/aparencia/temas/{$daOutra->id}")->assertNotFound();
        $this->aplicar($daOutra->id)->assertNotFound();
        // A outra barbearia não conta no limite daqui.
        $this->criar('Um')->assertCreated();
        $this->criar('Dois')->assertCreated();
    }

    public function test_so_o_dono_configura(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->atuarComo('gerente');
        $this->criar('Azul')->assertForbidden();
        $this->aplicar('padrao')->assertForbidden();

        Sanctum::actingAs(Cliente::factory()->create(), ['*']);
        $this->getJson('/api/configuracoes/aparencia')->assertForbidden();
    }

    public function test_migracao_leva_a_aparencia_ja_personalizada_para_a_galeria(): void
    {
        $this->planoSaas(['features' => ['custom_branding']]);
        $this->tenant->forceFill(['tema_site' => 'claro', 'cor_destaque' => '#1e6fd9', 'tema_site_id' => null])->save();
        $padrao = $this->criarTenant('tenant-b', 'outrabarbearia'); // escuro + dourado: nada a migrar

        $migracao = require database_path('migrations/2026_10_19_100001_move_aparencia_atual_para_a_galeria.php');
        $migracao->up();
        $migracao->up(); // de novo: não duplica

        $tema = TemaSite::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->sole();
        $this->assertSame(['Meu tema', 'claro', '#1e6fd9'], [$tema->nome, $tema->tema, $tema->cor_destaque]);
        $this->assertSame($tema->id, $this->tenant->fresh()->tema_site_id);
        $this->assertSame(0, TemaSite::withoutGlobalScopes()->where('tenant_id', $padrao->id)->count());

        // Nos testes o contexto guarda o mesmo objeto do tenant (em produção cada requisição o carrega).
        $this->tenant->refresh();
        $this->atuarComoDono();
        $this->getJson('/api/configuracoes/aparencia')->assertJson(['ativoId' => $tema->id, 'tema' => 'claro']);
        $this->assertSame(['tema' => 'claro', 'corDestaque' => '#1e6fd9'], $this->noSite());
    }
}

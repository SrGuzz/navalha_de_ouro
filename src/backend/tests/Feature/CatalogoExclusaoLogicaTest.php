<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Plano;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * "Excluir" serviço/plano é LÓGICO (soft delete): some do sistema, mas fica no
 * banco para o histórico. Planos só aceitam serviços marcados como "Incluído
 * nos planos"; plano desativado sai do site e não aceita novas assinaturas.
 */
class CatalogoExclusaoLogicaTest extends TestCase
{
    use RefreshDatabase;

    private function servico(array $o = []): Servico
    {
        return Servico::create(array_merge([
            'id' => (string) Str::ulid(), 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 100,
            'comissao_pct' => 50, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ], $o));
    }

    private function plano(array $o = []): Plano
    {
        return Plano::create(array_merge(['nome' => 'Plano Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal'], $o));
    }

    // ----- Serviço -----------------------------------------------------------

    public function test_excluir_servico_e_logico_e_some_das_listagens(): void
    {
        $this->atuarComoDono();
        $s = $this->servico();

        $this->deleteJson("/api/servicos/{$s->id}")->assertNoContent();

        $this->assertSoftDeleted('servicos', ['id' => $s->id]);
        $this->assertNotNull(Servico::withTrashed()->find($s->id), 'continua no banco');
        $this->getJson('/api/servicos')->assertOk()->assertJsonMissing(['id' => $s->id]);
        // Excluído não pode ser editado nem excluído de novo.
        $this->patchJson("/api/servicos/{$s->id}", ['ativo' => true])->assertNotFound();
        $this->deleteJson("/api/servicos/{$s->id}")->assertNotFound();
    }

    public function test_nao_exclui_servico_que_esta_em_um_plano(): void
    {
        $this->atuarComoDono();
        $s = $this->servico();
        $this->plano(['nome' => 'Plano Ouro'])->itens()->create(['servico_id' => $s->id, 'servico_nome' => 'Corte', 'quantidade' => 4]);

        $this->deleteJson("/api/servicos/{$s->id}")
            ->assertUnprocessable()
            ->assertJsonPath('errors.servico.0', 'Este serviço faz parte do(s) plano(s) Plano Ouro. Remova-o dos planos antes de excluir.');

        $this->assertNotSoftDeleted('servicos', ['id' => $s->id]);
    }

    public function test_nao_desmarca_incluido_nos_planos_de_servico_em_uso(): void
    {
        $this->atuarComoDono();
        $s = $this->servico();
        $this->plano()->itens()->create(['servico_id' => $s->id, 'servico_nome' => 'Corte', 'quantidade' => 4]);

        $this->patchJson("/api/servicos/{$s->id}", ['cobrePorAssinatura' => false])
            ->assertUnprocessable()
            ->assertJsonValidationErrorFor('cobrePorAssinatura');

        $this->assertTrue($s->fresh()->cobre_por_assinatura);
    }

    public function test_agendar_servico_excluido_e_recusado(): void
    {
        $this->atuarComoDono();
        $s = $this->servico();
        $s->delete();

        $this->postJson('/api/agendamentos', [
            'servicoId' => $s->id, 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => now()->addDay()->toDateString(), 'inicioMin' => 600, 'duracaoMin' => 30,
        ])->assertUnprocessable()->assertJsonPath('errors.servicoId.0', 'Este serviço não está mais disponível.');
    }

    public function test_historico_mantem_servico_excluido_no_relatorio_de_comissoes(): void
    {
        $this->atuarComoDono();
        $s = $this->servico(['preco' => 100, 'comissao_pct' => 50]);
        Barbeiro::create([
            'id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RA', 'cor' => '#000', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        $agendamento = Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_nome' => 'Cliente', 'barbeiro_id' => 'b1',
            'servico_id' => $s->id, 'servico_nome' => 'Corte', 'data' => now()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'concluido', 'pago' => true, 'assinante' => false,
        ]);

        $s->delete();

        // A comissão do atendimento antigo continua calculada com o serviço excluído.
        $de = now()->startOfMonth()->toDateString();
        $ate = now()->endOfMonth()->toDateString();
        $this->assertContains(
            ['label' => 'Rafael', 'val' => 'R$ 50,00', 'pct' => 100],
            $this->getJson("/api/relatorios?de={$de}&ate={$ate}")->assertOk()->json('comissoes.bars'),
        );
        $this->assertSame('Corte', $agendamento->fresh()->servico?->nome);
    }

    // ----- Plano ---------------------------------------------------------------

    public function test_plano_so_aceita_servico_marcado_ativo_e_existente(): void
    {
        $this->atuarComoDono();
        $naoMarcado = $this->servico(['nome' => 'Barba', 'cobre_por_assinatura' => false]);
        $inativo = $this->servico(['nome' => 'Sobrancelha', 'ativo' => false]);
        $excluido = $this->servico(['nome' => 'Pigmentação']);
        $excluido->delete();
        $ok = $this->servico(['nome' => 'Corte']);

        $payload = fn (string $id) => [
            'nome' => 'Plano Teste', 'precoMensal' => 99,
            'servicosIncluidos' => [['servicoId' => $id, 'servicoNome' => 'nome-forjado', 'quantidade' => 4]],
        ];

        $this->postJson('/api/planos', $payload($naoMarcado->id))->assertUnprocessable()
            ->assertJsonPath('errors', ['servicosIncluidos.0.servicoId' => ['O serviço "Barba" não está marcado como "Incluído nos planos".']]);
        $this->postJson('/api/planos', $payload($inativo->id))->assertUnprocessable()
            ->assertJsonValidationErrorFor('servicosIncluidos.0.servicoId');
        $this->postJson('/api/planos', $payload($excluido->id))->assertUnprocessable()
            ->assertJsonValidationErrorFor('servicosIncluidos.0.servicoId');

        // Serviço válido: o nome do item vem do cadastro, não do navegador.
        $this->postJson('/api/planos', $payload($ok->id))->assertCreated()
            ->assertJsonPath('servicosIncluidos.0.servicoNome', 'Corte')
            ->assertJsonPath('ativo', true);
    }

    public function test_servico_desativado_depois_nao_trava_a_edicao_do_plano(): void
    {
        $this->atuarComoDono();
        $s = $this->servico();
        $plano = $this->plano();
        $plano->itens()->create(['servico_id' => $s->id, 'servico_nome' => 'Corte', 'quantidade' => 4]);
        $s->update(['ativo' => false]);

        $this->patchJson("/api/planos/{$plano->id}", [
            'nome' => 'Plano Clube Renomeado',
            'servicosIncluidos' => [['servicoId' => $s->id, 'quantidade' => 4]],
        ])->assertOk()->assertJsonPath('nome', 'Plano Clube Renomeado');
    }

    public function test_nao_exclui_plano_com_assinante_ativo(): void
    {
        $this->atuarComoDono();
        $plano = $this->plano();
        $cliente = Cliente::factory()->create();
        Assinatura::create([
            'id' => 'as1', 'cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome,
            'plano_id' => $plano->id, 'plano_nome' => $plano->nome, 'status' => 'ativo',
            'uso_ciclo_label' => '0 usos', 'proxima_cobranca' => '19/10',
        ]);

        $this->deleteJson("/api/planos/{$plano->id}")
            ->assertUnprocessable()
            ->assertJsonValidationErrorFor('plano');

        $this->assertNotSoftDeleted('planos', ['id' => $plano->id]);
    }

    public function test_excluir_plano_sem_assinante_e_logico(): void
    {
        $this->atuarComoDono();
        $plano = $this->plano();

        $this->deleteJson("/api/planos/{$plano->id}")->assertNoContent();

        $this->assertSoftDeleted('planos', ['id' => $plano->id]);
        $this->getJson('/api/planos')->assertOk()->assertJsonMissing(['id' => $plano->id]);
    }

    public function test_plano_desativado_sai_do_site_mas_a_equipe_ve(): void
    {
        $ativo = $this->plano(['nome' => 'Plano Ativo']);
        $desativado = $this->plano(['nome' => 'Plano Pausado', 'ativo' => false]);

        // Visitante/cliente: só os ativos.
        $site = $this->getJson('/api/planos')->assertOk();
        $this->assertSame([$ativo->id], collect($site->json())->pluck('id')->all());

        // Equipe: vê também o desativado, para poder reativar.
        $this->atuarComoDono();
        $painel = collect($this->getJson('/api/planos')->assertOk()->json());
        $this->assertFalse($painel->firstWhere('id', $desativado->id)['ativo']);

        $this->patchJson("/api/planos/{$desativado->id}", ['ativo' => true])->assertOk()->assertJsonPath('ativo', true);
    }

    public function test_cliente_nao_contrata_plano_desativado(): void
    {
        $plano = $this->plano(['ativo' => false]);
        Sanctum::actingAs(Cliente::factory()->create());

        $this->postJson('/api/assinantes', ['planoId' => $plano->id])
            ->assertUnprocessable()
            ->assertJsonPath('errors.planoId.0', 'Este plano não está mais disponível.');
    }
}

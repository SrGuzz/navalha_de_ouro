<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Servico;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Vários serviços no mesmo horário (corte + barba): duração, nome e valor
 * somados pelo servidor; comanda, crédito e valor online usam o total.
 * 07/07/2026 é terça (barbearia abre Ter–Sáb).
 */
class MultiServicoAgendamentoTest extends TestCase
{
    use RefreshDatabase;

    private const TERCA = '2026-07-07';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));
        $t = config('tenant.default_id');

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => $t, 'nome' => 'Rafael', 'iniciais' => 'RT', 'cor' => '#000', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        foreach ([['corte', 'Corte', 30, 50], ['barba', 'Barba', 20, 30], ['sobrancelha', 'Sobrancelha', 10, 15]] as [$id, $nome, $dur, $preco]) {
            Servico::create(['id' => $id, 'tenant_id' => $t, 'nome' => $nome, 'duracao_min' => $dur, 'preco' => $preco, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        }
        Cliente::create([
            'id' => 'c1', 'tenant_id' => $t, 'nome' => 'Ana', 'telefone' => '(11) 91111-1111', 'telefone_verificado_em' => now(),
            'email' => 'ana@example.com', 'cliente_desde' => '2025-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
    }

    /** @param array<string, mixed> $extra */
    private function agendar(array $extra = [])
    {
        return $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Ana', 'servicoId' => 'corte', 'servicoNome' => 'Corte',
            'barbeiroId' => 'b1', 'data' => self::TERCA, 'inicioMin' => 600, 'duracaoMin' => 30,
            'servicosAdicionais' => ['barba', 'sobrancelha'], ...$extra,
        ]);
    }

    private function criarServicoDeOutroTenant(string $id): Servico
    {
        $tenant = $this->criarTenant('tenant-foreign', 'barbearia-externa');

        return app(CurrentTenant::class)->run($tenant, fn () => Servico::create([
            'id' => $id, 'nome' => 'Serviço externo', 'duracao_min' => 20, 'preco' => 30,
            'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true,
        ]));
    }

    public function test_soma_duracao_e_nome_e_guarda_os_adicionais(): void
    {
        $this->atuarComoDono();

        $this->agendar(['duracaoMin' => 5])->assertCreated() // a duração do navegador é ignorada
            ->assertJsonPath('servicoNome', 'Corte + Barba + Sobrancelha')
            ->assertJsonPath('duracaoMin', 60)
            ->assertJsonPath('servicosAdicionais.0.nome', 'Barba')
            ->assertJsonPath('servicosAdicionais.1.preco', 15);

        $ag = Agendamento::sole();
        $this->assertSame(9500, $ag->valorServicosCents());
        // 10h + 60 min ocupa até 11h: 10h30 não está livre.
        $livres = collect($this->getJson('/api/agendamentos/disponibilidade?barbeiroId=b1&data='.self::TERCA.'&duracaoMin=30')->json('slots'))->pluck('inicioMin');
        $this->assertNotContains(630, $livres);
        $this->assertContains(660, $livres);
    }

    public function test_horario_precisa_caber_com_todos_os_servicos(): void
    {
        $this->atuarComoDono();

        // 18h30 + 60 min passa do fim do expediente (19h).
        $this->agendar(['inicioMin' => 1110])->assertStatus(422)->assertJsonValidationErrorFor('inicioMin');
    }

    public function test_adicionais_inativos_ou_excluidos_nao_podem_ser_agendados(): void
    {
        $this->atuarComoDono();

        Servico::findOrFail('barba')->update(['ativo' => false]);
        $this->agendar(['servicosAdicionais' => ['barba']])
            ->assertStatus(422)->assertJsonValidationErrorFor('servicosAdicionais');

        $barba = Servico::findOrFail('barba');
        $barba->update(['ativo' => true]);
        $barba->delete();
        $this->agendar(['servicosAdicionais' => ['barba']])
            ->assertStatus(422)->assertJsonValidationErrorFor('servicosAdicionais');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_servico_principal_inativo_com_adicionais_nao_pode_ser_agendado(): void
    {
        $this->atuarComoDono();
        Servico::findOrFail('corte')->update(['ativo' => false]);

        $this->agendar()->assertStatus(422)->assertJsonValidationErrorFor('servicoId');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_adicional_de_outro_tenant_nao_pode_ser_agendado(): void
    {
        $this->atuarComoDono();
        $foreign = $this->criarServicoDeOutroTenant('foreign-barba');

        $this->agendar(['servicosAdicionais' => [$foreign->id]])
            ->assertStatus(422)->assertJsonValidationErrorFor('servicosAdicionais');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_recusa_adicional_inexistente_repetido_ou_plano_sem_assinatura(): void
    {
        $this->atuarComoDono();

        $this->agendar(['servicosAdicionais' => ['nao-existe']])->assertStatus(422)->assertJsonValidationErrorFor('servicosAdicionais');
        $this->agendar(['servicosAdicionais' => ['corte']])->assertStatus(422)->assertJsonValidationErrorFor('servicosAdicionais');
        $this->agendar(['servicosAdicionais' => ['barba', 'barba']])->assertStatus(422)->assertJsonValidationErrorFor('servicosAdicionais.0');
        // Sem assinatura, o plano é recusado (com extras, o plano cobre os que estiverem nele).
        $this->agendar(['formaPagamento' => 'plano'])->assertStatus(422)->assertJsonValidationErrorFor('formaPagamento');
        $this->assertSame(0, Agendamento::count());
    }

    public function test_comanda_lanca_cada_servico_com_o_proprio_valor(): void
    {
        $this->atuarComoDono();
        $id = $this->agendar()->assertCreated()->json('id');

        $itens = collect($this->postJson('/api/comandas', ['agendamentoId' => $id])->assertCreated()->json('itens'));

        $this->assertSame(['Corte', 'Barba', 'Sobrancelha'], $itens->pluck('nome')->all());
        $this->assertEqualsWithDelta(95.0, $itens->sum(fn ($i) => (float) $i['valor']), 0.001);
    }

    public function test_cancelar_horario_pago_no_balcao_devolve_o_total_em_credito(): void
    {
        $this->atuarComoDono();
        $id = $this->agendar()->assertCreated()->json('id');
        $this->patchJson("/api/agendamentos/{$id}", ['pago' => true])->assertOk();

        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'cancelado'])->assertOk();

        $this->assertEqualsWithDelta(95.0, (float) Cliente::find('c1')->creditos, 0.001);
    }

    public function test_valor_online_considera_os_adicionais(): void
    {
        $this->getJson('/api/pagamentos/metodos?servicoId=corte&adicionais=barba,sobrancelha')
            ->assertOk()->assertJsonPath('valor', 95);
    }

    public function test_cliente_remarca_sem_encurtar_o_horario(): void
    {
        $this->atuarComoDono();
        $id = $this->agendar()->assertCreated()->json('id');

        Sanctum::actingAs(Cliente::find('c1'), ['*']);
        $this->patchJson("/api/agendamentos/{$id}", ['data' => '2026-07-08', 'inicioMin' => 600, 'duracaoMin' => 30])->assertOk()
            ->assertJsonPath('duracaoMin', 60);
    }
}

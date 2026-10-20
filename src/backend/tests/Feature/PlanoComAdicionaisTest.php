<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Plano;
use App\Models\Servico;
use App\Support\Memberships\MembershipEntitlementService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Serviços extras num horário pelo plano: cada extra que o plano cobre (com
 * saldo no ciclo) gasta o próprio uso; os demais são pagos na barbearia.
 * 07/07/2026 é terça (barbearia abre Ter–Sáb).
 */
class PlanoComAdicionaisTest extends TestCase
{
    use RefreshDatabase;

    private const TERCA = '2026-07-07';

    private Assinatura $assinatura;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));

        Barbeiro::create([
            'id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RT', 'cor' => '#000', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        foreach ([['corte', 'Corte Clássico', 30, 50], ['degrade', 'Corte Degradê', 40, 60], ['barba', 'Barba', 20, 30], ['sobrancelha', 'Sobrancelha', 10, 15]] as [$id, $nome, $dur, $preco]) {
            Servico::create(['id' => $id, 'nome' => $nome, 'duracao_min' => $dur, 'preco' => $preco, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        }
        Cliente::create([
            'id' => 'c1', 'nome' => 'Ana', 'telefone' => '(11) 91111-1111', 'telefone_verificado_em' => now(),
            'email' => 'ana@example.com', 'cliente_desde' => '2025-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);

        $plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        $plano->itens()->create(['servico_id' => 'corte', 'servico_nome' => 'Corte', 'quantidade' => null]);
        $plano->itens()->create(['servico_id' => 'barba', 'servico_nome' => 'Barba', 'quantidade' => 1]);
        $this->assinatura = Assinatura::create([
            'cliente_id' => 'c1', 'plano_id' => $plano->id, 'status' => 'ativo',
            'billing_cycle' => 'mensal', 'uso_ciclo_label' => '—', 'proxima_cobranca' => '15/07',
            'provider' => 'asaas', 'provider_subscription_id' => 'sub_adic', 'ciclo_pago_em' => '2026-06-15', 'ciclo_pagamento_id' => 'pay_1',
        ]);
        DB::table('assinaturas')->where('id', $this->assinatura->id)->update(['created_at' => '2026-06-15 10:00:00']);
        $this->atuarComoDono();
    }

    /** @param list<string> $extras */
    private function agendarPeloPlano(array $extras, int $inicio = 600, string $servico = 'corte')
    {
        return $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Ana', 'servicoId' => $servico, 'servicoNome' => 'x',
            'barbeiroId' => 'b1', 'data' => self::TERCA, 'inicioMin' => $inicio, 'duracaoMin' => 30,
            'servicosAdicionais' => $extras, 'formaPagamento' => 'plano',
        ]);
    }

    /** @return array<string, int> usados por serviço do plano no ciclo */
    private function usados(): array
    {
        $resumo = app(MembershipEntitlementService::class)->resumoDoCiclo($this->assinatura->fresh(), Carbon::parse(self::TERCA));

        return collect($resumo['itens'])->mapWithKeys(fn ($i) => [$i['servicoNome'] => $i['usados']])->all();
    }

    public function test_extra_coberto_gasta_o_proprio_uso_e_o_nao_coberto_fica_para_pagar(): void
    {
        $id = $this->agendarPeloPlano(['barba', 'sobrancelha'])->assertCreated()->json('id');

        $a = Agendamento::findOrFail($id);
        $this->assertTrue($a->assinante);
        $this->assertSame('plano', $a->forma_pagamento);
        $this->assertSame([true, false], array_column($a->adicionais(), 'plano'));
        $this->assertSame(['Corte' => 1, 'Barba' => 1], $this->usados());
    }

    public function test_sem_saldo_o_extra_e_pago_e_o_principal_continua_pelo_plano(): void
    {
        $this->agendarPeloPlano(['barba'])->assertCreated();
        $id = $this->agendarPeloPlano(['barba'], 720)->assertCreated()->json('id');

        $a = Agendamento::findOrFail($id);
        $this->assertSame('plano', $a->forma_pagamento);
        $this->assertSame([false], array_column($a->adicionais(), 'plano'));
        $this->assertSame(['Corte' => 2, 'Barba' => 1], $this->usados());
    }

    public function test_cancelar_devolve_o_uso_do_extra(): void
    {
        $id = $this->agendarPeloPlano(['barba'])->assertCreated()->json('id');
        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'cancelado'])->assertOk();

        $this->assertSame(['Corte' => 0, 'Barba' => 0], $this->usados());
        $novo = $this->agendarPeloPlano(['barba'], 720)->assertCreated()->json('id');
        $this->assertSame([true], array_column(Agendamento::findOrFail($novo)->adicionais(), 'plano'));
    }

    public function test_comanda_lanca_o_extra_coberto_sem_cobrar(): void
    {
        $id = $this->agendarPeloPlano(['barba', 'sobrancelha'])->assertCreated()->json('id');

        $itens = collect($this->postJson('/api/comandas', ['agendamentoId' => $id])->assertCreated()->json('itens'));
        $this->assertSame(
            ['Corte Clássico' => true, 'Barba' => true, 'Sobrancelha' => false],
            $itens->mapWithKeys(fn ($i) => [$i['nome'] => (bool) $i['coberto']])->all(),
        );
    }

    public function test_previa_informa_quais_extras_o_plano_cobre(): void
    {
        $this->agendarPeloPlano(['barba'])->assertCreated();

        $q = http_build_query(['servicoId' => 'corte', 'data' => self::TERCA, 'clienteId' => 'c1', 'adicionais' => ['barba', 'sobrancelha']]);
        $this->getJson('/api/assinatura/beneficio?'.$q)->assertOk()
            ->assertJsonPath('canUse', true)
            ->assertJsonPath('adicionais', [['servicoId' => 'barba', 'coberto' => false], ['servicoId' => 'sobrancelha', 'coberto' => false]]);
    }

    public function test_item_antigo_por_nome_conta_o_principal_mesmo_com_extras(): void
    {
        $plano = $this->assinatura->plano;
        $plano->itens()->where('servico_id', 'corte')->update(['servico_nome' => 'Corte (Clássico ou Degradê)', 'quantidade' => 2]);
        Servico::whereKey('degrade')->update(['cobre_por_assinatura' => true]);

        $this->agendarPeloPlano(['barba'], 600, 'degrade')->assertCreated();

        $this->assertSame(['Corte (Clássico ou Degradê)' => 1, 'Barba' => 1], $this->usados());
    }

    public function test_remarcar_confere_o_extra_de_novo(): void
    {
        $id = $this->agendarPeloPlano(['barba'])->assertCreated()->json('id');
        // Outro horário do mesmo ciclo já usou a barba: ao remarcar, o extra fica para pagar.
        Agendamento::create([
            'cliente_id' => 'c1', 'servico_id' => 'barba', 'servico_nome' => 'Barba', 'barbeiro_id' => 'b1',
            'data' => '2026-07-08', 'inicio_min' => 900, 'duracao_min' => 20, 'status' => 'confirmado',
            'assinante' => true, 'forma_pagamento' => 'plano', 'assinatura_id' => $this->assinatura->id,
        ]);

        $this->patchJson("/api/agendamentos/{$id}", ['data' => '2026-07-09', 'inicioMin' => 600])->assertOk();

        $this->assertSame([false], array_column(Agendamento::findOrFail($id)->adicionais(), 'plano'));
    }

    public function test_assinatura_cancelada_dentro_do_periodo_pago_mostra_o_uso(): void
    {
        $this->assinatura->update(['status' => 'cancelado', 'ciclo_pago_ate' => '2026-07-15']);

        $uso = collect($this->getJson('/api/assinantes')->assertOk()->json())->firstWhere('id', $this->assinatura->id)['usoCiclo'];
        $this->assertNotNull($uso);

        // Depois do período pago, não há mais uso a mostrar.
        $this->assinatura->update(['ciclo_pago_ate' => '2026-06-30']);
        $this->assertNull(collect($this->getJson('/api/assinantes')->json())->firstWhere('id', $this->assinatura->id)['usoCiclo']);
    }

    public function test_extra_com_cota_por_grupo_usa_a_cota_do_profissional(): void
    {
        Barbeiro::create([
            'id' => 'b2', 'nome' => 'Bruno', 'iniciais' => 'BR', 'cor' => '#111', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        // Barba: 3 no ciclo; com o Rafael (b1), no máximo 1 (modo flexível).
        $this->assinatura->plano->itens()->where('servico_id', 'barba')->update([
            'quantidade' => 3,
            'professional_rule' => json_encode(['mode' => 'flexible', 'barberIds' => [], 'groups' => [['id' => 'g1', 'barberIds' => ['b1'], 'limit' => 1]]]),
        ]);

        $primeiro = $this->agendarPeloPlano(['barba'])->assertCreated()->json('id');
        $segundo = $this->agendarPeloPlano(['barba'], 720)->assertCreated()->json('id');
        $comOutro = $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Ana', 'servicoId' => 'corte', 'servicoNome' => 'x',
            'barbeiroId' => 'b2', 'data' => self::TERCA, 'inicioMin' => 600, 'duracaoMin' => 30,
            'servicosAdicionais' => ['barba'], 'formaPagamento' => 'plano',
        ])->assertCreated()->json('id');

        $this->assertSame([true], array_column(Agendamento::findOrFail($primeiro)->adicionais(), 'plano'));
        $this->assertSame([false], array_column(Agendamento::findOrFail($segundo)->adicionais(), 'plano'));
        $this->assertSame([true], array_column(Agendamento::findOrFail($comOutro)->adicionais(), 'plano'));
        $this->assertSame(2, $this->usados()['Barba']);

        // A barba como serviço principal com o Rafael também vê a cota do grupo já usada pelo extra.
        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Ana', 'servicoId' => 'barba', 'servicoNome' => 'Barba',
            'barbeiroId' => 'b1', 'data' => self::TERCA, 'inicioMin' => 900, 'duracaoMin' => 20, 'formaPagamento' => 'plano',
        ])->assertStatus(422)->assertJsonValidationErrorFor('formaPagamento');
    }
}

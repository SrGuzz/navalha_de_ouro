<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Events\AppointmentConfirmed;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\Servico;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AgendamentoServicoObrigatorioTest extends TestCase
{
    use RefreshDatabase;

    private const DATA = '2026-10-22';

    private Cliente $cliente;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-10-19 08:00', config('tenant.timezone')));
        $this->tenant->update(['horarios' => array_fill(0, 7, ['aberto' => true, 'inicioMin' => 480, 'fimMin' => 1200])]);
        $this->garantirBarbeiro('b1', ['dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200]);
        Servico::create(['id' => 's1', 'nome' => 'Corte', 'duracao_min' => 45, 'preco' => 65, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->cliente = Cliente::factory()->create(['telefone' => '(11) 98888-7777', 'telefone_verificado_em' => now()]);
        Sanctum::actingAs($this->cliente);
        Event::fake([AppointmentConfirmed::class]);
        Http::preventStrayRequests();
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'clienteId' => $this->cliente->id, 'servicoNome' => 'Atendimento manual', 'duracaoMin' => 15,
            'barbeiroId' => 'b1', 'data' => self::DATA, 'inicioMin' => 600,
        ], $overrides);
    }

    private function legado(array $overrides = []): Agendamento
    {
        return Agendamento::create(array_merge([
            'cliente_id' => $this->cliente->id, 'cliente_nome' => $this->cliente->nome,
            'servico_id' => null, 'servico_nome' => 'Atendimento legado', 'duracao_min' => 15,
            'barbeiro_id' => 'b1', 'data' => self::DATA, 'inicio_min' => 600, 'status' => 'agendado',
        ], $overrides));
    }

    private function servicoEstrangeiro(): string
    {
        $tenant = $this->criarTenant('tenant-externo', 'barbearia-externa');

        return app(CurrentTenant::class)->run($tenant, fn () => Servico::create([
            'id' => 'servico-externo', 'nome' => 'Externo', 'duracao_min' => 30,
            'preco' => 80, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true,
        ])->id);
    }

    public static function servicosAusentes(): array
    {
        return ['omitido' => [[]], 'null' => [['servicoId' => null]], 'vazio' => [['servicoId' => '']]];
    }

    #[DataProvider('servicosAusentes')]
    public function test_cliente_precisa_escolher_servico_do_catalogo(array $campos): void
    {
        $this->postJson('/api/agendamentos', $this->payload($campos))->assertUnprocessable()->assertJsonValidationErrorFor('servicoId');
        $this->assertDatabaseCount('agendamentos', 0);
        $this->assertDatabaseCount('comandas', 0);
    }

    public static function servicosInelegiveis(): array
    {
        return ['inativo' => ['inativo'], 'excluido' => ['excluido'], 'outro tenant' => ['externo'], 'inexistente' => ['inexistente']];
    }

    #[DataProvider('servicosInelegiveis')]
    public function test_cliente_nao_reserva_servico_inelegivel(string $caso): void
    {
        $id = 's1';
        if ($caso === 'inativo') {
            Servico::findOrFail($id)->update(['ativo' => false]);
        } elseif ($caso === 'excluido') {
            Servico::findOrFail($id)->delete();
        } elseif ($caso === 'externo') {
            $id = $this->servicoEstrangeiro();
        } else {
            $id = 'inexistente';
        }

        $this->postJson('/api/agendamentos', $this->payload(['servicoId' => $id]))->assertUnprocessable()->assertJsonValidationErrorFor('servicoId');
        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_cliente_com_servico_pago_explicito_nao_fecha_comanda_sem_pagamento(): void
    {
        $agendamentoId = $this->postJson('/api/agendamentos', $this->payload(['servicoId' => 's1']))->assertCreated()->json('id');
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $agendamentoId])->assertCreated()
            ->assertJsonPath('itens.0.servicoId', 's1')->assertJsonPath('itens.0.valor', 65)->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertUnprocessable();
    }

    public function test_servico_gratuito_explicito_continua_agendavel_e_fechavel(): void
    {
        Servico::whereKey('s1')->update(['preco' => 0]);
        $agendamentoId = $this->postJson('/api/agendamentos', $this->payload(['servicoId' => 's1']))->assertCreated()->json('id');
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $agendamentoId])->assertCreated()
            ->assertJsonPath('itens.0.servicoId', 's1')->assertJsonPath('itens.0.valor', 0)->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertOk()->assertJsonPath('status', 'fechada');
        $this->assertDatabaseCount('comanda_pagamentos', 0);
    }

    #[DataProvider('servicosAusentes')]
    public function test_equipe_preserva_encaixe_manual_e_lanca_item_explicito(array $campos): void
    {
        $this->atuarComoDono();
        $agendamentoId = $this->postJson('/api/agendamentos', $this->payload($campos))->assertCreated()
            ->assertJsonPath('servicoNome', 'Atendimento manual')->assertJsonPath('duracaoMin', 15)->json('id');
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $agendamentoId])->assertCreated()->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertUnprocessable()->assertJsonValidationErrorFor('pagamentos');
        $this->postJson("/api/comandas/{$comandaId}/itens", ['tipo' => 'servico', 'servicoId' => 's1'])->assertSuccessful();
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => [['forma' => 'dinheiro', 'valor' => 65]]])->assertOk();
        $this->assertDatabaseHas('agendamentos', ['id' => $agendamentoId, 'servico_nome' => 'Atendimento manual', 'duracao_min' => 15]);
    }

    public function test_legado_sem_referencia_nao_vira_item_gratis_e_nao_altera_historico(): void
    {
        $legado = $this->legado();
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $legado->id])->assertCreated()->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertUnprocessable()->assertJsonValidationErrorFor('pagamentos');
        $this->assertDatabaseHas('comandas', ['id' => $comandaId, 'status' => 'aberta']);
        $this->assertDatabaseCount('comanda_itens', 0);
        $this->assertDatabaseHas('agendamentos', ['id' => $legado->id, 'servico_id' => null, 'servico_nome' => 'Atendimento legado', 'duracao_min' => 15, 'status' => 'agendado']);

        Servico::whereKey('s1')->update(['preco' => 0]);
        $this->postJson("/api/comandas/{$comandaId}/itens", ['tipo' => 'servico', 'servicoId' => 's1'])->assertSuccessful();
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertOk();
    }

    public function test_legado_com_referencia_de_outro_tenant_nao_recebe_preco_zero(): void
    {
        $legado = $this->legado(['servico_id' => $this->servicoEstrangeiro()]);
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $legado->id])->assertCreated()->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertUnprocessable();
        $this->assertDatabaseCount('comanda_itens', 0);
    }

    public function test_servico_historico_inativo_e_excluido_ainda_tem_preco_conhecido(): void
    {
        $legado = $this->legado(['servico_id' => 's1']);
        Servico::findOrFail('s1')->update(['ativo' => false]);
        Servico::findOrFail('s1')->delete();
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $legado->id])->assertCreated()
            ->assertJsonPath('itens.0.nome', 'Atendimento legado')->assertJsonPath('itens.0.valor', 65)->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertUnprocessable();
    }

    public static function referenciasDeBeneficio(): array
    {
        return ['catalogo' => ['s1'], 'legado sem referencia' => [null]];
    }

    #[DataProvider('referenciasDeBeneficio')]
    public function test_beneficio_historico_explicito_continua_fechando_sem_cobranca(?string $servicoId): void
    {
        $legado = $this->legado(['servico_id' => $servicoId, 'assinante' => true, 'forma_pagamento' => 'plano', 'status' => 'confirmado']);
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $legado->id])->assertCreated()->assertJsonPath('itens.0.coberto', true)->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertOk();
        $this->assertDatabaseCount('comanda_pagamentos', 0);
    }

    public static function referenciasQuitadas(): array
    {
        return ['catalogo excluido' => [false], 'referencia legada inacessivel' => [true]];
    }

    #[DataProvider('referenciasQuitadas')]
    public function test_site_confirmado_preserva_quitacao_sem_cobrar_de_novo(bool $referenciaInacessivel): void
    {
        $servicoId = $referenciaInacessivel ? $this->servicoEstrangeiro() : 's1';
        $legado = $this->legado(['servico_id' => $servicoId, 'pago' => true, 'forma_pagamento' => 'pix', 'status' => 'confirmado']);
        if (! $referenciaInacessivel) {
            Servico::findOrFail('s1')->delete();
        }
        $pagamento = Payment::create([
            'agendamento_id' => $legado->id, 'cliente_id' => $this->cliente->id,
            'provider' => 'asaas', 'provider_payment_id' => 'pay_fixture', 'amount' => 65, 'platform_fee' => 0, 'net_amount' => 65,
            'method' => PaymentMethod::Pix, 'status' => PaymentStatus::Paid, 'paid_at' => now(),
        ]);
        $this->atuarComoDono();
        $comandaId = $this->postJson('/api/comandas', ['agendamentoId' => $legado->id])->assertCreated()
            ->assertJsonPath('itens.0.pagoOnline', true)->assertJsonPath('itens.0.observacao', 'Pago pelo site')->json('id');
        $this->postJson("/api/comandas/{$comandaId}/pagar", ['pagamentos' => []])->assertOk();
        $this->assertSame(PaymentStatus::Paid, $pagamento->fresh()->status);
        $this->assertDatabaseHas('comanda_itens', ['comanda_id' => $comandaId, 'payment_id' => $pagamento->id]);
        $this->assertDatabaseCount('comanda_pagamentos', 0);
        $this->assertDatabaseCount('payments', 1);
    }
}

<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\Servico;
use App\Support\Payments\PaymentStatusSynchronizer;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CommittedDatabase;
use Tests\TestCase;

/**
 * Horário pelo plano com extras fora dele: a diferença (só os extras que o
 * plano não cobriu) pode ser paga online por PIX ou cartão. O horário já está
 * confirmado pelo plano: se a cobrança expira ou é recusada, ele continua
 * marcado e a diferença fica para pagar na barbearia.
 */
class PlanoDiferencaOnlineTest extends TestCase
{
    // Estorno exige commit real antes do HTTP ao provedor (sem transação em volta).
    use CommittedDatabase;

    private const TERCA = '2026-07-07';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));

        Barbeiro::create([
            'id' => 'b1', 'nome' => 'Rafael', 'iniciais' => 'RT', 'cor' => '#000', 'especialidades' => 'x',
            'nota_media' => 0, 'avaliacoes' => 0, 'horario' => '—', 'ativo' => true,
            'dias_trabalho' => [2, 3, 4, 5, 6], 'inicio_min' => 540, 'fim_min' => 1140,
        ]);
        foreach ([['corte', 'Corte Clássico', 30, 50], ['barba', 'Barba', 20, 30], ['sobrancelha', 'Sobrancelha', 10, 15]] as [$id, $nome, $dur, $preco]) {
            Servico::create(['id' => $id, 'nome' => $nome, 'duracao_min' => $dur, 'preco' => $preco, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        }
        Cliente::create([
            'id' => 'c1', 'nome' => 'Ana', 'telefone' => '(11) 91111-1111', 'telefone_verificado_em' => now(),
            'email' => 'ana@example.com', 'cpf' => '52998224725', 'cliente_desde' => '2025-01-01',
            'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);

        $plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        $plano->itens()->create(['servico_id' => 'corte', 'servico_nome' => 'Corte', 'quantidade' => null]);
        $plano->itens()->create(['servico_id' => 'barba', 'servico_nome' => 'Barba', 'quantidade' => 5]);
        $assinatura = Assinatura::create([
            'cliente_id' => 'c1', 'plano_id' => $plano->id, 'status' => 'ativo',
            'billing_cycle' => 'mensal', 'uso_ciclo_label' => '—', 'proxima_cobranca' => '15/07',
            'provider' => 'asaas', 'provider_subscription_id' => 'sub_dif', 'ciclo_pago_em' => '2026-06-15', 'ciclo_pagamento_id' => 'pay_1',
        ]);
        DB::table('assinaturas')->where('id', $assinatura->id)->update(['created_at' => '2026-06-15 10:00:00']);

        $this->planoSaas();
        $this->tenant->update(['online_payment_enabled' => true]);
        PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active', 'pix_enabled' => true, 'credit_card_enabled' => true]);
        $this->atuarComoDono();
    }

    /** @param list<string> $extras */
    private function agendarPeloPlano(array $extras, int $inicio = 600): string
    {
        return $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Ana', 'servicoId' => 'corte', 'servicoNome' => 'x',
            'barbeiroId' => 'b1', 'data' => self::TERCA, 'inicioMin' => $inicio, 'duracaoMin' => 30,
            'servicosAdicionais' => $extras, 'formaPagamento' => 'plano',
        ])->assertCreated()->json('id');
    }

    private function fakeAsaasPix(): void
    {
        Http::fake([
            '*/customers*' => Http::response(['id' => 'cus_1', 'data' => []], 200),
            '*/payments/*/pixQrCode' => Http::response(['payload' => 'PIX', 'encodedImage' => 'QR', 'expirationDate' => '2030-01-01 00:00:00'], 200),
            '*/payments' => Http::response(['id' => 'pay_dif', 'status' => 'PENDING'], 200),
        ]);
    }

    private function pagamentoPago(string $agendamentoId): Payment
    {
        return Payment::create([
            'agendamento_id' => $agendamentoId, 'cliente_id' => 'c1', 'payment_account_id' => PaymentAccount::first()->id, 'provider' => 'asaas',
            'amount' => '15.00', 'platform_fee' => '0.00', 'net_amount' => '15.00', 'method' => PaymentMethod::Pix,
            'status' => PaymentStatus::Paid, 'paid_at' => now(),
        ]);
    }

    public function test_pix_cobra_so_os_extras_fora_do_plano_e_o_horario_segue_confirmado(): void
    {
        $this->fakeAsaasPix();
        $id = $this->agendarPeloPlano(['barba', 'sobrancelha']);
        Sanctum::actingAs(Cliente::findOrFail('c1'), ['*']);

        $this->getJson('/api/pagamentos/metodos?agendamento='.$id)->assertOk()->assertJsonPath('valor', 15);
        $this->postJson("/api/agendamentos/{$id}/pagamentos")->assertCreated()->assertJsonPath('amount', '15.00');

        Http::assertSent(fn ($r) => $r->method() === 'POST' && str_ends_with($r->url(), '/payments') && (float) data_get($r->data(), 'value') === 15.0);
        $a = Agendamento::findOrFail($id);
        $this->assertSame('confirmado', $a->status);
        $this->assertSame('plano', $a->forma_pagamento);
    }

    public function test_pix_da_diferenca_expirado_nao_desmarca_o_horario(): void
    {
        $this->fakeAsaasPix();
        $id = $this->agendarPeloPlano(['sobrancelha']);
        Sanctum::actingAs(Cliente::findOrFail('c1'), ['*']);
        $pagamento = $this->postJson("/api/agendamentos/{$id}/pagamentos")->assertCreated()->json('id');

        app(PaymentStatusSynchronizer::class)->sync($pagamento, PaymentStatus::Expired);

        $this->assertSame('confirmado', Agendamento::findOrFail($id)->status);
    }

    public function test_sem_diferenca_ou_ja_paga_nao_cobra_de_novo(): void
    {
        Http::fake();
        $semDiferenca = $this->agendarPeloPlano(['barba']);
        $this->postJson("/api/agendamentos/{$semDiferenca}/pagamentos")->assertStatus(422)
            ->assertJsonValidationErrors(['pagamento' => 'Este horário não tem valor a pagar online.']);

        $id = $this->agendarPeloPlano(['sobrancelha'], 720);
        $this->pagamentoPago($id);
        $this->postJson("/api/agendamentos/{$id}/pagamentos")->assertStatus(422)
            ->assertJsonValidationErrors(['pagamento' => 'A diferença deste horário já foi paga.']);
        Http::assertNothingSent();
    }

    public function test_horario_comum_confirmado_continua_sem_nova_cobranca(): void
    {
        $id = Agendamento::create([
            'cliente_id' => 'c1', 'cliente_nome' => 'Ana', 'servico_id' => 'corte', 'servico_nome' => 'Corte', 'barbeiro_id' => 'b1',
            'data' => self::TERCA, 'inicio_min' => 900, 'duracao_min' => 30, 'status' => 'confirmado', 'forma_pagamento' => 'local',
        ])->id;

        $this->postJson("/api/agendamentos/{$id}/pagamentos")->assertStatus(422)->assertJsonValidationErrorFor('pagamento');
    }

    public function test_comanda_quita_o_extra_pago_online_e_nao_cobra_o_coberto(): void
    {
        $id = $this->agendarPeloPlano(['barba', 'sobrancelha']);
        $pagamento = $this->pagamentoPago($id);

        $this->postJson('/api/comandas', ['agendamentoId' => $id])->assertCreated();

        $itens = DB::table('comanda_itens')->get()->keyBy('nome');
        $this->assertSame(1, (int) $itens['Barba']->coberto);
        $this->assertNull($itens['Barba']->payment_id);
        $this->assertSame($pagamento->id, $itens['Sobrancelha']->payment_id);
    }

    public function test_cancelar_estorna_so_a_diferenca_paga_e_nao_gera_credito(): void
    {
        $id = $this->agendarPeloPlano(['sobrancelha']);
        $pagamento = $this->pagamentoPago($id);
        $pagamento->forceFill(['provider_payment_id' => 'pay_dif_paga'])->save();
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'REFUNDED', 'refunds' => [['status' => 'DONE', 'value' => 15]]])]);

        $this->patchJson("/api/agendamentos/{$id}", ['status' => 'cancelado'])->assertOk();

        Http::assertSent(fn ($r) => str_ends_with($r->url(), '/payments/pay_dif_paga/refund'));
        $this->assertSame(0.0, (float) Cliente::findOrFail('c1')->creditos);
        $this->assertSame('cancelado', Agendamento::findOrFail($id)->status);
    }
}

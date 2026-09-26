<?php

namespace Tests\Feature;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\ComandaItem;
use App\Models\Produto;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Regras de exclusão das chaves estrangeiras (migration add_foreign_keys). */
class ChavesEstrangeirasTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    public function test_excluir_agendamento_apaga_lembretes_e_preserva_avaliacao_e_comanda(): void
    {
        $cliente = Cliente::factory()->create(['creditos' => 0]);
        $ag = Agendamento::factory()->create(['cliente_id' => $cliente->id, 'status' => 'concluido']);
        $lembrete = AppointmentReminder::create([
            'agendamento_id' => $ag->id, 'type' => ReminderType::Reminder24h->value,
            'scheduled_for' => now()->addDay(), 'status' => ReminderStatus::Scheduled->value,
        ]);
        $avaliacao = Avaliacao::create([
            'cliente_id' => $cliente->id, 'agendamento_id' => $ag->id, 'barbeiro_id' => $ag->barbeiro_id, 'estrelas' => 5,
        ]);
        $comanda = Comanda::create([
            'numero' => '1', 'cliente_id' => $cliente->id, 'cliente_nome' => $cliente->nome,
            'barbeiro_nome' => '—', 'agendamento_id' => $ag->id, 'status' => 'aberta',
        ]);

        $this->deleteJson("/api/agendamentos/{$ag->id}")->assertNoContent();

        $this->assertNull(AppointmentReminder::find($lembrete->id));          // cascade
        $this->assertNull($avaliacao->fresh()->agendamento_id);                // set null
        $this->assertNull($comanda->fresh()->agendamento_id);                  // set null
    }

    public function test_barbeiro_com_agendamentos_nao_pode_ser_apagado_fisicamente(): void
    {
        $ag = Agendamento::factory()->create();

        $this->expectException(QueryException::class);
        Barbeiro::query()->whereKey($ag->barbeiro_id)->delete();
    }

    public function test_nao_grava_agendamento_com_barbeiro_inexistente(): void
    {
        $this->expectException(QueryException::class);
        Agendamento::factory()->create(['barbeiro_id' => 'nao-existe']);
    }

    public function test_excluir_produto_mantem_o_item_da_comanda_sem_o_vinculo(): void
    {
        $produto = Produto::create(['nome' => 'Pomada', 'categoria' => 'Finalizador', 'quantidade' => 5, 'minimo' => 1, 'custo' => 10, 'venda' => 25]);
        $comanda = Comanda::create(['numero' => '2', 'cliente_nome' => 'Avulso', 'barbeiro_nome' => '—', 'status' => 'fechada']);
        $item = ComandaItem::create([
            'comanda_id' => $comanda->id, 'nome' => 'Pomada', 'tipo' => 'produto', 'quantidade' => 1,
            'produto_id' => $produto->id, 'valor' => 25,
        ]);

        $this->deleteJson("/api/produtos/{$produto->id}")->assertNoContent();

        $item->refresh();
        $this->assertNull($item->produto_id);
        $this->assertSame('Pomada', $item->nome);
    }
}
